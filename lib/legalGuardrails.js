// Guardrail jawaban hukum: jenis pertanyaan (umum/spesifik), kekuatan dukungan dokumen,
// peringatan konsultasi, dan pemeriksaan bahwa sumber yang dikutip AI memang ada di
// dokumen yang dibacanya.
//
// RINGKASAN UNTUK PEMULA: "guardrail" = pagar pengaman. File ini tidak memanggil AI; isinya aturan
// sederhana (regex & hitungan) yang dijalankan server SEBELUM AI menjawab (classifyQuestion,
// assessEvidence → mempengaruhi isi prompt) dan SESUDAH AI menjawab (catatan konsultasi & cek kutipan
// sumber → ditempel di akhir jawaban oleh lib/chat/common.js).

// ── 1. Jenis pertanyaan ──────────────────────────────────────────────────────
// UMUM     : isi/arti aturan, syarat, prosedur, hak & kewajiban secara umum.
//            Contoh: "Apa saja hak pekerja yang di-PHK?"
// SPESIFIK : situasi pribadi/studi kasus, meminta penilaian hasil (menang/kalah, dipidana
//            atau tidak), strategi atau langkah untuk kasusnya, atau hitungan untuk dirinya.
//            Contoh: "Saya di-PHK tanpa pesangon setelah 5 tahun, apakah saya bisa menggugat?"
// Pertanyaan spesifik TETAP dijawab dari dokumen, ditambah peringatan bahwa jawaban
// bukan pengganti konsultasi dengan ahli hukum.

// Kata ganti orang pertama ("saya", "aku", ...) dan daftar pihak/objek yang sering muncul di kasus pribadi.
// Keduanya TEKS regex yang dirangkai di SPECIFIC_PATTERNS.
const FIRST_PERSON = "(saya|aku|kami|gue|gw|sy)";
const PARTIES =
  "(atasan|bos|majikan|perusahaan|kantor|pabrik|suami|istri|anak|ayah|ibu|orang ?tua|mertua|keluarga|tetangga|pacar|mantan|pemilik|penyewa|pembeli|penjual|debitur|kreditur|karyawan|pegawai|klien|kontrak|perjanjian|tanah|rumah|sertifikat|gaji|upah|pesangon|utang|hutang|pinjaman|warisan|akun|kasus|perkara|masalah|laporan|sengketa)";

// Daftar pola penanda pertanyaan SPESIFIK. `id` = jenis sinyal yang dilaporkan, `re` = regex-nya.
const SPECIFIC_PATTERNS = [
  // pihak/objek milik penanya: "atasan saya", "suamiku", "kontrak kami"
  { id: "situasi_pribadi", re: new RegExp(`\\b${PARTIES}\\s*(${FIRST_PERSON.slice(1, -1)}|ku|nya saya)\\b`) },
  // penanya mengalami sesuatu: "saya dipecat", "aku ditipu", "kami terlambat"
  { id: "situasi_pribadi", re: new RegExp(`\\b${FIRST_PERSON}\\s+(sudah |telah |baru |pernah |sedang |akan )?(di|ter)-?[a-z]{3,}`) },
  // penanya bertindak dalam kasus: "saya bekerja 5 tahun", "saya meminjam", "saya menandatangani"
  { id: "situasi_pribadi", re: new RegExp(`\\b${FIRST_PERSON}\\s+(sudah |telah |pernah |sedang )?(bekerja|meminjam|menyewa|membeli|menjual|menandatangani|menikah|bercerai|ditipu|melapor|menggugat|digugat|berutang|berhutang|kerja)\\b`) },
  // meminta penilaian hasil
  { id: "penilaian_hasil", re: /\b(peluang|kemungkinan|apakah (saya|aku|kami)( bisa| akan| pasti)?)\s+(menang|kalah|dipenjara|dipidana|dihukum|bebas|berhasil|ditahan|dipecat)\b/ },
  { id: "penilaian_hasil", re: /\b(bisakah|bisa(kah)?|dapatkah|boleh(kah)?)\s+(saya|aku|kami)\s+(menuntut|menggugat|melaporkan|melapor|mempidanakan|memenjarakan|menang)\b/ },
  // meminta strategi/langkah untuk dirinya
  { id: "strategi", re: /\b(apa yang (harus|sebaiknya|perlu)|langkah apa (yang )?(harus|sebaiknya|perlu)|bagaimana (sebaiknya|seharusnya))\s+(saya|aku|kami)\b/ },
  { id: "strategi", re: /\b(saya|aku|kami)\s+(harus|sebaiknya|perlu)\s+(bagaimana|apa|ke mana|melakukan apa)\b/ },
  // meminta hitungan untuk dirinya
  { id: "hitungan_pribadi", re: /\b(berapa|hitung(kan|lah)?)\b.{0,60}\b(saya|aku|kami)\s+(dapat|dapatkan|terima|peroleh|bayar|harus bayar|tanggung)\b/ },
];

/**
 * classifyQuestion — Menentukan apakah pertanyaan bersifat UMUM atau SPESIFIK (kasus pribadi).
 * Dipakai oleh: app/api/chat/route.js (hasil `type` dikirim sebagai questionType ke streamChat.js / jsonChat.js).
 * Parameter:
 *  - message: teks pertanyaan pengguna.
 * Alur:
 *  1. Jadikan huruf kecil dan rapikan spasi.
 *  2. Uji setiap pola di SPECIFIC_PATTERNS; kumpulkan id pola yang cocok (tanpa duplikat, lewat Set).
 *  3. Ada minimal satu sinyal → "spesifik", tidak ada → "umum".
 * Mengembalikan: { type: "umum"|"spesifik", signals: string[] }.
 * Catatan: pertanyaan spesifik tetap dijawab; bedanya prompt diberi catatan khusus dan jawaban diberi
 *          peringatan konsultasi (consultationNote).
 */
export function classifyQuestion(message) {
  const text = String(message ?? "").toLowerCase().replace(/\s+/g, " ");
  const signals = [...new Set(SPECIFIC_PATTERNS.filter((p) => p.re.test(text)).map((p) => p.id))];
  return { type: signals.length ? "spesifik" : "umum", signals };
}

// ── 2. Kekuatan dukungan dokumen ─────────────────────────────────────────────
// Skor kemiripan Pinecone (cosine, voyage-law-2) potongan teratas. Dikalibrasi 27 Okt 2026
// (tests/evaluasi/scripts/calibrate_evidence.mjs, 18 pertanyaan):
//   hukum, dokumen ADA di database   : 0,580 – 0,732
//   hukum, kemungkinan TIDAK ada     : 0,541 – 0,629  (tumpang tindih dengan baris atas)
//   di luar hukum                    : 0,425 – 0,554
// Skor tidak bisa memisahkan pertanyaan hukum yang ada/tidak ada di database, jadi "terbatas"
// hanya peringatan lunak (AI tetap menjawab bila dokumen mendukung). "tidak_ada" (< 0,50)
// melarang menjawab dari pengetahuan umum; jaraknya 0,08 dari pertanyaan hukum terendah.
// weak: skor < 0,57 → dukungan "terbatas"; none: skor < 0,50 → "tidak_ada" dokumen relevan.
export const EVIDENCE_THRESHOLDS = { weak: 0.57, none: 0.5 };

/**
 * assessEvidence — Menilai seberapa kuat dokumen hasil pencarian Pinecone mendukung pertanyaan.
 * Dipakai oleh: lib/chat/streamChat.js (prepareAnswer) dan lib/chat/jsonChat.js (answerJson);
 *               hasilnya masuk ke prompt sistem lewat buildSystemPrompt (lib/chatPrompt.js).
 * Posisi dalam alur RAG: SETELAH Pinecone mengembalikan potongan dokumen, SEBELUM prompt disusun.
 * Parameter:
 *  - matches: daftar potongan dokumen dari Pinecone (tiap item punya `score` 0–1, makin besar makin mirip).
 *  - thresholds: ambang batas (default EVIDENCE_THRESHOLDS).
 * Alur:
 *  1. Cari skor tertinggi (topScore); item tanpa skor angka dianggap 0.
 *  2. Tidak ada dokumen atau topScore < 0,50 → "tidak_ada".
 *  3. topScore < 0,57 → "terbatas".
 *  4. Selain itu → "cukup".
 * Mengembalikan: { level: "tidak_ada"|"terbatas"|"cukup", topScore }.
 */
export function assessEvidence(matches, thresholds = EVIDENCE_THRESHOLDS) {
  const topScore = Math.max(0, ...(matches || []).map((m) => (typeof m?.score === "number" ? m.score : 0)));
  if (!matches?.length || topScore < thresholds.none) return { level: "tidak_ada", topScore };
  if (topScore < thresholds.weak) return { level: "terbatas", topScore };
  return { level: "cukup", topScore };
}

// ── 3. Peringatan konsultasi ─────────────────────────────────────────────────
// Teks peringatan (format Markdown, diawali ">" = kutipan) yang ditempel di akhir jawaban pertanyaan spesifik.
export const CONSULTATION_DISCLAIMER =
  "> **Catatan:** Jawaban ini adalah informasi awal berdasarkan dokumen hukum yang tersedia, **bukan pengganti konsultasi dengan advokat atau ahli hukum**. Untuk menilai kasus Anda secara utuh, pertimbangkan berkonsultasi dengan advokat, Lembaga Bantuan Hukum (LBH), atau Pos Bantuan Hukum (Posbakum) di pengadilan terdekat.";

// Jika AI sudah menulis kalimat serupa sendiri, peringatan tidak ditambahkan lagi (agar tidak dobel).
const DISCLAIMER_ALREADY_PRESENT = /bukan pengganti konsultasi|tidak menggantikan konsultasi|bukan (merupakan )?nasihat hukum/i;

/**
 * consultationNote — Menghasilkan teks peringatan "bukan pengganti konsultasi" bila perlu.
 * Dipakai oleh: guardrailNotes() di lib/chat/common.js (setelah AI selesai menjawab).
 * Parameter:
 *  - answer: teks jawaban AI.
 *  - questionType: "umum" atau "spesifik" (dari classifyQuestion).
 * Alur:
 *  1. Bukan pertanyaan spesifik, atau jawaban sudah memuat peringatan serupa → string kosong.
 *  2. Selain itu → dua baris baru + CONSULTATION_DISCLAIMER.
 * Mengembalikan: string (bisa kosong) untuk ditempel di akhir jawaban.
 */
export function consultationNote(answer, questionType) {
  if (questionType !== "spesifik" || DISCLAIMER_ALREADY_PRESENT.test(answer || "")) return "";
  return `\n\n${CONSULTATION_DISCLAIMER}`;
}

// ── 4. Sumber yang dikutip AI harus ada di dokumen yang dibaca ──────────────
// Pasangan [regex singkatan, kepanjangan] agar "UU No 13 Th 2003" dan "Undang-Undang Nomor 13 Tahun 2003" dianggap sama.
const ABBREVIATIONS = [
  [/\buu\b/g, "undang undang"],
  [/\bperpu\b/g, "peraturan pemerintah pengganti undang undang"],
  [/\bpp\b/g, "peraturan pemerintah"],
  [/\bperpres\b/g, "peraturan presiden"],
  [/\bpermen\b/g, "peraturan menteri"],
  [/\bperda\b/g, "peraturan daerah"],
  [/\bno\b/g, "nomor"],
  [/\bth\b/g, "tahun"],
  [/\bthn\b/g, "tahun"],
];

/**
 * normalizeTitle — Menyeragamkan judul peraturan agar mudah dibandingkan.
 * Dipakai oleh: citationMatches() di file ini.
 * Parameter:
 *  - title: judul dokumen/kutipan.
 * Alur:
 *  1. Huruf kecil; semua karakter selain huruf a-z dan angka diganti spasi.
 *  2. Panjangkan singkatan (uu → undang undang, no → nomor, dst.).
 *  3. Rapikan spasi.
 * Mengembalikan: string judul yang sudah dinormalkan.
 */
function normalizeTitle(title) {
  let t = String(title ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ");
  for (const [re, rep] of ABBREVIATIONS) t = t.replace(re, rep);
  return t.replace(/\s+/g, " ").trim();
}

/**
 * tokens — Memecah teks menjadi kumpulan kata unik (Set), membuang potongan kosong.
 * Dipakai oleh: citationMatches() di file ini.
 * Parameter:
 *  - t: teks yang sudah dinormalkan (dipisah spasi).
 * Mengembalikan: Set berisi kata-kata.
 */
const tokens = (t) => new Set(t.split(" ").filter(Boolean));

// Kutipan dianggap cocok bila semua angka di judul kutipan (nomor & tahun) ada di judul
// dokumen, dan sebagian besar kata judul kutipan muncul di judul dokumen.
/**
 * citationMatches — Mengecek apakah judul sumber yang ditulis AI cocok dengan judul sebuah dokumen asli.
 * Dipakai oleh: findUnverifiedCitations() di file ini.
 * Parameter:
 *  - cited: judul yang dikutip AI di jawaban.
 *  - docTitle: judul dokumen yang benar-benar dibaca AI.
 * Alur:
 *  1. Normalkan keduanya; salah satu kosong → tidak cocok.
 *  2. Salah satu memuat yang lain secara utuh → cocok.
 *  3. Semua angka (nomor & tahun) di kutipan wajib ada di judul dokumen; satu saja hilang → tidak cocok.
 *  4. Jika kutipan hanya berisi angka → cocok (angka sudah lolos langkah 3).
 *  5. Minimal 60% kata (bukan angka) di kutipan harus ada di judul dokumen.
 * Mengembalikan: true/false.
 */
function citationMatches(cited, docTitle) {
  const a = normalizeTitle(cited);
  const b = normalizeTitle(docTitle);
  if (!a || !b) return false;
  if (b.includes(a) || a.includes(b)) return true;
  const ta = tokens(a);
  const tb = tokens(b);
  const numbers = [...ta].filter((x) => /^\d+$/.test(x));
  if (numbers.some((n) => !tb.has(n))) return false;
  const words = [...ta].filter((x) => !/^\d+$/.test(x));
  if (!words.length) return numbers.length > 0;
  const hit = words.filter((w) => tb.has(w)).length;
  return hit / words.length >= 0.6;
}

// Ambil nama dokumen dari pola "(Sumber: [Nama], Hal: x; [Nama2], Hal: y)"
/**
 * extractCitedTitles — Mengambil semua judul dokumen yang dikutip AI dari teks jawaban.
 * Dipakai oleh: findUnverifiedCitations() di file ini (dan diuji di tests/unit/lib/legalGuardrails.test.js).
 * Parameter:
 *  - answer: teks jawaban AI.
 * Alur:
 *  1. Cari setiap teks "Sumber: ... )" dengan regex (flag g → bisa ditemukan berkali-kali).
 *  2. Pisahkan per titik koma (satu poin bisa mengutip beberapa dokumen).
 *  3. Bersihkan tanda ** (huruf tebal), bagian ", Hal: ...", dan kurung siku [ ].
 * Mengembalikan: array judul unik.
 */
export function extractCitedTitles(answer) {
  const titles = [];
  const re = /Sumber:\s*([^)]*)\)/gi;
  let m;
  // re.exec dengan flag g melanjutkan pencarian dari posisi terakhir; berhenti saat hasilnya null
  while ((m = re.exec(answer || ""))) {
    // m[1] = isi grup pertama regex, yaitu teks setelah "Sumber:" sampai sebelum ")"
    for (const part of m[1].split(";")) {
      const title = part.replace(/\*+/g, "").replace(/,?\s*Hal(aman)?\s*:.*$/i, "").replace(/^\[|\]$/g, "").trim();
      if (title) titles.push(title);
    }
  }
  return [...new Set(titles)];
}

/**
 * findUnverifiedCitations — Mencari kutipan sumber di jawaban AI yang TIDAK ada di dokumen yang dibacanya.
 * Dipakai oleh: guardrailNotes() di lib/chat/common.js.
 * Parameter:
 *  - answer: teks jawaban AI.
 *  - docTitles: judul dokumen yang benar-benar diberikan ke AI (dari docTitlesOf di lib/chat/retrieval.js).
 * Alur:
 *  1. Ambil semua judul yang dikutip (extractCitedTitles).
 *  2. Sisakan judul yang tidak cocok dengan dokumen mana pun (citationMatches).
 * Mengembalikan: array judul yang tidak terverifikasi (kemungkinan dikarang AI / "halusinasi").
 */
export function findUnverifiedCitations(answer, docTitles) {
  const known = (docTitles || []).filter(Boolean);
  return extractCitedTitles(answer).filter((t) => !known.some((d) => citationMatches(t, d)));
}

/**
 * unverifiedCitationNote — Membuat catatan peringatan berisi daftar sumber yang tidak terverifikasi.
 * Dipakai oleh: guardrailNotes() di lib/chat/common.js.
 * Parameter:
 *  - unverified: array judul dari findUnverifiedCitations().
 * Mengembalikan: string Markdown peringatan, atau string kosong jika semua sumber valid.
 */
export function unverifiedCitationNote(unverified) {
  if (!unverified?.length) return "";
  const list = unverified.map((t) => `"${t}"`).join(", ");
  return `\n\n> ⚠️ **Catatan sistem:** sumber berikut tidak ditemukan di dokumen yang dibaca AI untuk pertanyaan ini, sehingga belum dapat diverifikasi: ${list}. Mohon periksa langsung ke peraturan aslinya.`;
}
