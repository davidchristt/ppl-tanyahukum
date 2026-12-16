import { Pinecone } from "@pinecone-database/pinecone";
import { VoyageEmbeddings } from "@langchain/community/embeddings/voyage";
import { LRUCache } from "lru-cache";

// Pencarian dokumen untuk chatbot: pertanyaan → vektor (Voyage) → potongan dokumen (Pinecone).
//
// PENJELASAN UNTUK PEMULA — ini bagian "R" (Retrieval) dari RAG:
//  - Embedding: Voyage AI (model "voyage-law-2", khusus teks hukum) mengubah pertanyaan menjadi
//    deretan angka (vektor) yang mewakili MAKNA kalimat.
//  - Pinecone: database vektor yang menyimpan potongan (chunk) dokumen hukum dalam bentuk vektor juga.
//    Pinecone mencari potongan yang vektornya paling mirip dengan vektor pertanyaan, dan memberi skor 0–1.
//  - Hasilnya (matches) lalu dipakai lib/chatPrompt.js untuk menyusun prompt bagi model AI.

// Klien dibuat sekali per instance server → koneksi (TLS) ke Voyage & Pinecone dipakai ulang.
// Pembukaan koneksi pertama ke server AS ±1 detik; panggilan berikutnya ±0,3 detik.
let ragClients = null;
/**
 * getRagClients — Membuat (sekali saja) klien Pinecone & Voyage lalu memakainya ulang.
 * Dipakai oleh: embedQuestion() dan retrieveDocuments() di file ini.
 * Parameter: (tidak ada). Kunci dibaca dari .env: PINECONE_API_KEY, PINECONE_INDEX_V2, VOYAGEAI_API_KEY.
 * Alur: jika `ragClients` masih null → buat klien Pinecone (index) dan Voyage (embeddings); jika sudah ada → pakai yang lama.
 * Mengembalikan: { index, embeddings }.
 * Catatan: inputType "query" memberi tahu Voyage bahwa teks ini pertanyaan (bukan dokumen) agar vektornya lebih tepat.
 */
function getRagClients() {
  if (!ragClients) {
    const pc = new Pinecone({ apiKey: process.env.PINECONE_API_KEY });
    ragClients = {
      index: pc.Index(process.env.PINECONE_INDEX_V2),
      embeddings: new VoyageEmbeddings({
        apiKey: process.env.VOYAGEAI_API_KEY,
        inputType: "query",
        modelName: "voyage-law-2",
      }),
    };
  }
  return ragClients;
}

// Cache embedding pertanyaan (per instance server). Pertanyaan yang sama persis
// (mis. rekomendasi pertanyaan) tidak memanggil Voyage lagi → hemat kuota 3 request/menit.
// max 500 pertanyaan disimpan, masing-masing kedaluwarsa setelah 24 jam.
const embeddingCache = new LRUCache({ max: 500, ttl: 24 * 60 * 60 * 1000 });

/**
 * embedQuestion — Mengubah pertanyaan menjadi vektor (embedding) memakai Voyage, dengan cache.
 * Dipakai oleh: retrieveDocuments() di file ini.
 * Posisi dalam alur RAG: langkah 1 (pertanyaan → embedding Voyage).
 * Parameter:
 *  - message: teks pertanyaan.
 * Alur:
 *  1. Buat kunci cache: huruf kecil + spasi dirapikan (agar "Apa itu PHK?" dan "apa  itu phk?" dianggap sama).
 *  2. Ada di cache → langsung kembalikan (tanpa memanggil Voyage).
 *  3. Tidak ada → panggil Voyage, simpan ke cache, kembalikan.
 * Mengembalikan: Promise berisi array angka (vektor).
 */
async function embedQuestion(message) {
  const key = message.trim().toLowerCase().replace(/\s+/g, " ");
  const cached = embeddingCache.get(key);
  if (cached) return cached;
  const vector = await getRagClients().embeddings.embedQuery(message);
  embeddingCache.set(key, vector);
  return vector;
}

// ── Penyaring chunk sampah ────────────────────────────────────────────────────
// Tetap mengambil 50 chunk (tidak memangkas), hanya membuang yang jelas tidak berguna:
// duplikat persis dan tabel lampiran hasil OCR yang hampir tanpa teks.
// Chunk dengan skor tertinggi (MIN_KEEP teratas) tidak pernah dibuang.
const MIN_KEEP = 5;

/**
 * isNoiseChunk — Menilai apakah sebuah potongan dokumen hanyalah "sampah" (terlalu pendek / tabel kosong hasil OCR).
 * Dipakai oleh: cleanMatches() di file ini.
 * Parameter:
 *  - text: isi teks potongan.
 * Alur:
 *  1. Kurang dari 40 karakter → sampah.
 *  2. Hitung jumlah tanda "|" (pemisah kolom tabel) dan jumlah huruf.
 *  3. Banyak "|" tapi proporsi huruf < 45% → sampah; atau sangat banyak "|" dengan rata-rata < 6 huruf per sel → sampah.
 * Mengembalikan: true jika sampah.
 */
function isNoiseChunk(text) {
  const t = (text || "").trim();
  if (t.length < 40) return true;
  const pipes = (t.match(/\|/g) || []).length;
  const letters = (t.match(/[A-Za-z]/g) || []).length;
  // Sel tabel kosong: banyak pemisah "|" tapi sedikit huruf
  if (pipes >= 10 && letters / t.length < 0.45) return true;
  // Tabel rapat: isi rata-rata per sel sangat pendek
  if (pipes >= 20 && letters / pipes < 6) return true;
  return false;
}

/**
 * cleanMatches — Membersihkan hasil Pinecone dari duplikat dan potongan sampah.
 * Dipakai oleh: retrieveDocuments() di file ini.
 * Parameter:
 *  - matches: daftar hasil Pinecone, sudah urut dari skor tertinggi.
 * Alur:
 *  1. Teks yang sama persis (setelah dirapikan) dengan potongan sebelumnya → dibuang.
 *  2. Potongan sampah (isNoiseChunk) dibuang, KECUALI 5 teratas (MIN_KEEP) yang selalu dipertahankan.
 * Mengembalikan: { kept: potongan yang dipakai, removed: jumlah yang dibuang }.
 */
function cleanMatches(matches) {
  const seen = new Set();
  const kept = [];
  let removed = 0;
  matches.forEach((m, i) => {
    const text = (m.metadata?.text || "").trim();
    const key = text.replace(/\s+/g, " ").toLowerCase();
    if (key && seen.has(key)) {
      removed++;
      return;
    }
    if (key) seen.add(key);
    if (i >= MIN_KEEP && isNoiseChunk(text)) {
      removed++;
      return;
    }
    kept.push(m);
  });
  return { kept, removed };
}

// Ubah pertanyaan jadi vektor (Voyage) lalu cari potongan dokumen relevan (Pinecone)
/**
 * retrieveDocuments — Fungsi utama pencarian dokumen hukum untuk sebuah pertanyaan.
 * Dipakai oleh: searchDocuments() di lib/chat/streamChat.js dan answerJson() di lib/chat/jsonChat.js.
 * Posisi dalam alur RAG: langkah 1–2 (pertanyaan → embedding Voyage → pencarian Pinecone).
 * Parameter:
 *  - message: teks pertanyaan.
 * Alur:
 *  1. Ubah pertanyaan menjadi vektor (embedQuestion).
 *  2. Minta Pinecone 50 potongan paling mirip (topK: 50), lengkap dengan metadata (judul, halaman, teks).
 *  3. Buang duplikat & sampah (cleanMatches).
 * Mengembalikan: { matches: potongan bersih, retrievedCount: jumlah dari Pinecone, filteredCount: jumlah yang dibuang }.
 */
export async function retrieveDocuments(message) {
  const queryVector = await embedQuestion(message);
  const queryResponse = await getRagClients().index.query({
    vector: queryVector,
    topK: 50,
    includeMetadata: true,
  });

  const retrieved = queryResponse.matches || [];
  const { kept: matches, removed } = cleanMatches(retrieved);

  return { matches, retrievedCount: retrieved.length, filteredCount: removed };
}

// Potongan tanpa judul di database ditulis "Tidak diketahui" di blok dokumen (lib/chatPrompt.js);
// kutipan dengan nama itu tetap berasal dari dokumen yang dibaca, jadi tidak ditandai.
/**
 * docTitlesOf — Mengambil daftar judul dokumen unik dari potongan hasil pencarian.
 * Dipakai oleh: prepareAnswer() di lib/chat/streamChat.js dan answerJson() di lib/chat/jsonChat.js
 *               (untuk dicocokkan dengan kutipan sumber di jawaban AI).
 * Parameter:
 *  - matches: potongan dokumen.
 * Mengembalikan: array judul unik (judul kosong ditulis "Tidak diketahui").
 */
export const docTitlesOf = (matches) => [...new Set(matches.map((m) => m.metadata?.title || "Tidak diketahui"))];

// Maksimal 8 dokumen yang ditampilkan di panel proses (event "sources").
const MAX_SOURCE_DOCS = 8;

// Ringkas daftar dokumen unik (urut relevansi) untuk ditampilkan di panel proses
/**
 * summarizeSources — Meringkas potongan dokumen menjadi daftar dokumen unik untuk ditampilkan ke pengguna.
 * Dipakai oleh: searchDocuments() di lib/chat/streamChat.js (isi event "sources").
 * Parameter:
 *  - matches: potongan dokumen (urut relevansi).
 * Alur: ambil judul pertama kali muncul beserta halamannya (Map menjaga urutan), lewati potongan tanpa judul.
 * Mengembalikan: { uniqueCount: jumlah dokumen unik, docs: maks 8 { title, page } }.
 */
export function summarizeSources(matches) {
  const seen = new Map();
  for (const m of matches) {
    const title = m.metadata?.title;
    if (!title || seen.has(title)) continue;
    seen.set(title, { title, page: m.metadata?.page || null });
  }
  return { uniqueCount: seen.size, docs: [...seen.values()].slice(0, MAX_SOURCE_DOCS) };
}
