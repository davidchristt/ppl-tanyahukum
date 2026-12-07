import { Pinecone } from "@pinecone-database/pinecone";
import { VoyageEmbeddings } from "@langchain/community/embeddings/voyage";
import { LRUCache } from "lru-cache";

// Pencarian dokumen untuk chatbot: pertanyaan → vektor (Voyage) → potongan dokumen (Pinecone).

// Klien dibuat sekali per instance server → koneksi (TLS) ke Voyage & Pinecone dipakai ulang.
// Pembukaan koneksi pertama ke server AS ±1 detik; panggilan berikutnya ±0,3 detik.
let ragClients = null;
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
const embeddingCache = new LRUCache({ max: 500, ttl: 24 * 60 * 60 * 1000 });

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
export const docTitlesOf = (matches) => [...new Set(matches.map((m) => m.metadata?.title || "Tidak diketahui"))];

const MAX_SOURCE_DOCS = 8;

// Ringkas daftar dokumen unik (urut relevansi) untuk ditampilkan di panel proses
export function summarizeSources(matches) {
  const seen = new Map();
  for (const m of matches) {
    const title = m.metadata?.title;
    if (!title || seen.has(title)) continue;
    seen.set(title, { title, page: m.metadata?.page || null });
  }
  return { uniqueCount: seen.size, docs: [...seen.values()].slice(0, MAX_SOURCE_DOCS) };
}
