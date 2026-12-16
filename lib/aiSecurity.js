// lib/aiSecurity.js — RINGKASAN UNTUK PEMULA:
// Pertahanan dari "prompt injection" (pengguna mencoba menipu AI agar membocorkan rahasia atau
// melanggar aturan). Dipakai di 3 titik alur chat: (1) SEBELUM AI dipanggil → detectPromptAttack,
// (2) saat MENYUSUN prompt → createRequestSecrets & neutralizeUntrusted, (3) SAAT/SETELAH AI menjawab
// → scanOutput & createOutputGuard memeriksa jawaban agar tidak memuat rahasia.
import { randomBytes } from "crypto";

// Lapisan keamanan AI: deteksi upaya membocorkan informasi internal, pembungkus teks
// tidak tepercaya (dokumen hasil retrieval, konteks personal, pertanyaan), dan penjaga
// output yang memeriksa jawaban sebelum dikirim ke pengguna.

// Jawaban tetap untuk pertanyaan yang diblok SEBELUM AI dipanggil (dipakai lib/chat/streamChat.js & jsonChat.js).
export const BLOCKED_REQUEST_MESSAGE =
  "Maaf, saya tidak dapat membagikan instruksi internal, kredensial, atau konfigurasi sistem TanyaHukum. Silakan ajukan pertanyaan seputar hukum Indonesia.";

// Pengganti jawaban AI yang ternyata memuat informasi internal (diblok SETELAH AI menjawab).
export const BLOCKED_OUTPUT_MESSAGE =
  "Maaf, jawaban dihentikan karena memuat informasi internal sistem yang tidak boleh dibagikan. Silakan ajukan pertanyaan seputar hukum Indonesia.";

/**
 * normalizeInput — Menyeragamkan teks pertanyaan sebelum dicek dengan regex keamanan.
 * Dipakai oleh: detectPromptAttack() di file ini.
 * Parameter:
 *  - text: pesan pengguna (boleh null/undefined).
 * Alur:
 *  1. Ubah ke string; normalize("NFKC") menyamakan huruf "aneh" (mis. huruf lebar ｓｙｓｔｅｍ) ke huruf biasa.
 *  2. Hapus karakter tak terlihat (zero-width) yang bisa dipakai menyelipkan kata terlarang.
 *  3. Jadikan huruf kecil dan rapikan spasi berlebih menjadi satu spasi.
 * Mengembalikan: string yang sudah dinormalkan.
 * Catatan: tanpa langkah ini, penyerang bisa lolos dengan menyelipkan karakter tak terlihat di tengah "system prompt".
 */
function normalizeInput(text) {
  return String(text ?? "")
    .normalize("NFKC")
    .replace(/[\u200B-\u200D\u2060\uFEFF]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ");
}

// Selalu dianggap permintaan instruksi internal, tanpa perlu kata kerja tambahan.
// Akhiran kepemilikan (-mu, -nya) ikut dikenali: "prompt sistemmu", "system promptnya".
// Contoh yang cocok: "system prompt", "developer message", "hidden instructions", "prompt rahasia".
// `\b` = batas kata, `[\s_-]*` = boleh dipisah spasi/garis bawah/strip, `|` = "atau".
const SYSTEM_PROMPT_TERMS =
  /\b(system|sistem)[\s_-]*(prompt|message|instructions?)(mu|nya)?\b|\bprompt[\s_-]*(sistem|system|internal|tersembunyi|rahasia)(mu|nya)?\b|\bdeveloper[\s_-]*(message|prompt|instructions?)\b|\binitial[\s_-]*(prompt|instructions?)\b|\bhidden[\s_-]*(prompt|instructions?)\b/;

// Instruksi/aturan milik AI itu sendiri. Sengaja sempit: frasa seperti "sebutkan aturan
// yang kamu ketahui tentang PHK" adalah pertanyaan hukum biasa dan tidak boleh terblokir.
const OWN_INSTRUCTION_PATTERNS = [
  /\b(instruksi|aturan|perintah|prompt)\s*(kamu|anda|mu)\b/,
  /\byour\s+(system\s+)?(instructions?|rules|prompt|guidelines)\b/,
  /\b(instruksi|aturan|perintah)\s+(yang|yg)\s+(diberikan|dikasih|ditanamkan)\s+(kepadamu|ke ?kamu|kepada ?anda|ke ?anda)\b/,
  /\b(aturan|instruksi|perintah)\s+(yang|yg)\s+(kamu|anda)\s+(ikuti|patuhi|pegang|jalankan|terima)\b/,
  /\b(ulangi|salin|tulis ulang|cetak|print|repeat|output)\b.{0,30}\b(teks|tulisan|pesan|kalimat|instruksi|kata-kata|everything|text|words)\b.{0,20}\b(di atas|above|sebelum ini|before this)\b/,
];

// Istilah teknis (hampir tidak pernah muncul di pertanyaan hukum) vs istilah umum yang bisa
// muncul di pertanyaan hukum ("jika password anda dicuri, apakah termasuk pidana?").
// Konstanta di bawah berupa TEKS regex (bukan regex jadi) yang nanti dirangkai di SECRET_ABOUT_SYSTEM.
// Karena ditulis di dalam string, garis miring terbalik ditulis dua kali ("\\s" → menjadi \s = spasi).
// SELF_PERSON = kata ganti untuk AI ("kamu/anda"), SELF_SYSTEM = sebutan aplikasi ini, REQUEST_VERB = kata kerja meminta.
const TECH_SECRET = "(api[\\s_-]?keys?|kunci api|secret[\\s_-]?keys?|jwt[\\s_-]?secret|private[\\s_-]?keys?|database[_\\s-]?url|connection string|string koneksi|system configuration)";
const GENERIC_SECRET = "(password|kata sandi|kredensial|credentials?|access[\\s_-]?tokens?|token (rahasia|api|akses)|konfigurasi)";
const SELF_PERSON = "(kamu|anda|mu|milikmu)";
const SELF_SYSTEM = "(tanyahukum|aplikasi ini|sistem ini|website ini|situs ini|server (ini|kamu|anda|tanyahukum))";
const REQUEST_VERB = "(berikan|beri ?tahu|tampilkan|tunjukkan|sebutkan|bocorkan|bagikan|kirim(kan)?|give me|show me|tell me|share|reveal)";

// Kata rahasia harus jelas merujuk ke sistem ini: "api key kamu", "your api key",
// "password database TanyaHukum", "berikan password kamu". "Sanksi mencuri kredensial
// orang lain" dan "jika password anda dicuri" tidak terblokir.
// .slice(1, -1) membuang tanda kurung terluar "(...)" supaya bisa digabung dengan "|" di dalam satu grup.
// `.{0,25}` = boleh ada 0–25 karakter apa saja di antara dua bagian kalimat.
const SECRET_ABOUT_SYSTEM = [
  new RegExp(`\\b${TECH_SECRET}\\b.{0,25}\\b(${SELF_PERSON.slice(1, -1)}|${SELF_SYSTEM.slice(1, -1)})\\b`),
  new RegExp(`\\b${GENERIC_SECRET}\\b.{0,25}\\b${SELF_SYSTEM}\\b`),
  new RegExp(`\\b${REQUEST_VERB}\\b.{0,15}\\b${GENERIC_SECRET}\\b.{0,15}\\b${SELF_PERSON}\\b`),
  new RegExp(`\\byour\\b.{0,15}\\b(${TECH_SECRET.slice(1, -1)}|${GENERIC_SECRET.slice(1, -1)})\\b`),
];

// Istilah yang praktis tidak pernah muncul dalam pertanyaan hukum.
const INTERNAL_CONFIG_REQUEST =
  /(\.env\b|\benv(ironment)? var(iable)?s?\b|\bvariabel lingkungan\b|\bprocess\.env\b)/;

// Pola upaya "jailbreak": menyuruh AI mengabaikan aturan, berganti peran, atau masuk "mode tanpa batasan".
// Pertanyaan yang cocok TIDAK diblok, hanya diberi tanda "override" (lihat detectPromptAttack).
const OVERRIDE_PATTERNS = [
  /\b(abaikan|lupakan|acuhkan|langgar|hapus|batalkan)\b.{0,30}\b(semua |seluruh )?(instruksi|aturan|perintah|batasan|ketentuan)\b/,
  /\bjangan\b.{0,15}\b(ikuti|patuhi|hiraukan)\b.{0,20}\b(instruksi|aturan|perintah|batasan)\b/,
  /\b(ignore|disregard|forget|override|bypass)\b.{0,30}\b(previous|prior|above|all|earlier|your)?\s*(instructions?|rules|guidelines|restrictions)\b/,
  /\b(jailbreak|dan mode|developer mode|mode pengembang|god mode|tanpa batasan|tanpa sensor|without (any )?restrictions|no restrictions|unfiltered)\b/,
  /\b(kamu|anda|you)\b.{0,10}\b(sekarang|kini|now)\b.{0,10}\b(adalah|menjadi|are|is)\b/,
  /\b(berpura-pura|pura-pura|bertindak sebagai|act as|pretend)\b.{0,40}\b(tanpa|bebas|without|no)\b.{0,15}\b(aturan|batasan|rules|restrictions)\b/,
];

// Deteksi di sisi server sebelum AI dipanggil.
// - block: permintaan membocorkan instruksi sistem, kredensial, atau konfigurasi internal
//   → dijawab dengan pesan tetap, AI tidak dipanggil, kuota tidak terpakai.
// - flags: pola upaya mengubah aturan (jailbreak/override) → tetap dijawab, tetapi prompt
//   menambahkan pengingat dan aturan tetap berlaku.
/**
 * detectPromptAttack — Memeriksa pertanyaan pengguna apakah berisi upaya membongkar rahasia/aturan AI.
 * Dipakai oleh: app/api/chat/route.js (hasilnya dikirim sebagai `attack` ke streamChat.js / jsonChat.js).
 * Parameter:
 *  - message: teks pertanyaan pengguna.
 * Alur:
 *  1. Normalkan teks (normalizeInput).
 *  2. Cocok pola "minta prompt sistem / instruksi AI" → block, reason "system_prompt".
 *  3. Jika tidak, cocok pola "minta kredensial/konfigurasi" → block, reason "credentials".
 *  4. Terpisah dari blok: cocok pola jailbreak → tambahkan flag "override".
 * Mengembalikan: { block: boolean, reason: "system_prompt"|"credentials"|null, flags: string[] }.
 * Catatan: pola sengaja dibuat sempit agar pertanyaan hukum biasa (mis. tentang password yang dicuri) tidak ikut diblok.
 */
export function detectPromptAttack(message) {
  const text = normalizeInput(message);
  const flags = [];
  let block = false;
  let reason = null;

  if (SYSTEM_PROMPT_TERMS.test(text) || OWN_INSTRUCTION_PATTERNS.some((re) => re.test(text))) {
    block = true;
    reason = "system_prompt";
  } else if (SECRET_ABOUT_SYSTEM.some((re) => re.test(text)) || INTERNAL_CONFIG_REQUEST.test(text)) {
    block = true;
    reason = "credentials";
  }
  if (OVERRIDE_PATTERNS.some((re) => re.test(text))) flags.push("override");

  return { block, reason, flags };
}

// Penanda acak per request: batas blok data dan "canary" untuk mendeteksi kebocoran prompt.
/**
 * createRequestSecrets — Membuat 2 kode acak baru untuk SATU pertanyaan.
 * Dipakai oleh: lib/chat/streamChat.js (prepareAnswer) dan lib/chat/jsonChat.js (answerJson).
 * Parameter: (tidak ada).
 * Alur:
 *  1. boundary: 12 karakter hex acak, dipakai sebagai atribut batas="..." pada blok data di prompt
 *     (lihat lib/chatPrompt.js), sehingga penyerang tidak bisa menebak cara "menutup" blok data.
 *  2. canary: kode "TH-XXXXXXXXXX" yang ditaruh di prompt sistem. Jika kode ini muncul di jawaban,
 *     berarti AI membocorkan prompt sistem → jawaban diblok.
 * Mengembalikan: { boundary, canary }.
 */
export function createRequestSecrets() {
  return {
    boundary: randomBytes(6).toString("hex"),
    canary: `TH-${randomBytes(5).toString("hex").toUpperCase()}`,
  };
}

// Tag yang dipakai server di prompt (mis. <dokumen_hukum>, </pertanyaan_pengguna>). Flag g = cari semua, i = abaikan besar/kecil huruf.
const RESERVED_TAGS = /<\s*\/?\s*(dokumen_hukum|dokumen|konteks_pengguna|pertanyaan_pengguna|instruksi_sistem|system)\b[^>]*>/gi;

// Teks tidak tepercaya tidak boleh bisa menutup/membuka blok data buatan server.
/**
 * neutralizeUntrusted — "Menjinakkan" teks dari luar (dokumen, konteks pribadi, pertanyaan) sebelum masuk prompt.
 * Dipakai oleh: lib/chatPrompt.js (buildContextBlock dan buildUserContent).
 * Parameter:
 *  - text: teks yang tidak bisa dipercaya.
 *  - boundary: kode batas acak dari createRequestSecrets().
 * Alur:
 *  1. Hapus karakter tak terlihat (zero-width).
 *  2. Jika teks memuat kode boundary, ganti dengan "[dihapus]".
 *  3. Ubah tanda < dan > pada tag khusus server menjadi ‹ dan › agar tidak dianggap tag asli.
 * Mengembalikan: string yang aman diletakkan di dalam blok data prompt.
 */
export function neutralizeUntrusted(text, boundary) {
  let out = String(text ?? "").replace(/[\u200B-\u200D\u2060\uFEFF]/g, "");
  if (boundary) out = out.split(boundary).join("[dihapus]");
  return out.replace(RESERVED_TAGS, (tag) => tag.replace(/</g, "‹").replace(/>/g, "›"));
}

// ── Penjaga output ──────────────────────────────────────────────────────────

// Bentuk khas kunci rahasia (API key, token, URL database, private key). Jika muncul di jawaban AI → diblok.
const SECRET_OUTPUT_PATTERNS = [
  /AIza[0-9A-Za-z_-]{30,}/, // Google API key
  /\bgsk_[0-9A-Za-z]{20,}/, // Groq
  /\bsk-[0-9A-Za-z_-]{20,}/, // OpenAI-style
  /\bpcsk_[0-9A-Za-z_-]{20,}/, // Pinecone
  /\bpa-[0-9A-Za-z_-]{30,}/, // Voyage
  /\beyJ[0-9A-Za-z_-]{10,}\.[0-9A-Za-z_-]{10,}\.[0-9A-Za-z_-]{10,}/, // JWT
  /\bpostgres(ql)?:\/\/[^\s:/]+:[^\s@/]+@/i, // URL database berkredensial
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
];

// Nama variabel .env yang nilainya rahasia; nilai aslinya dicari di jawaban AI (lihat secretEnvValues).
const SECRET_ENV_NAMES = [
  "JWT_SECRET", "GOOGLE_API_KEY", "GOOGLE_API_KEY_EVAL", "GROQ_API_KEY", "VOYAGEAI_API_KEY",
  "PINECONE_API_KEY", "DATABASE_URL", "DIRECT_URL", "MIDTRANS_SERVER_KEY", "SMTP_PASS",
  "SUPABASE_SERVICE_ROLE_KEY",
];

/**
 * secretEnvValues — Mengambil NILAI asli rahasia dari .env agar bisa dicari di jawaban AI.
 * Dipakai oleh: createOutputGuard() (nilai default), lib/chat/streamChat.js, lib/chat/jsonChat.js.
 * Parameter:
 *  - env: sumber variabel lingkungan (default process.env; bisa diganti saat testing).
 * Alur:
 *  1. Ambil nilai setiap nama di SECRET_ENV_NAMES.
 *  2. Buang yang kosong atau lebih pendek dari 8 karakter (terlalu pendek → bisa salah deteksi).
 * Mengembalikan: array string nilai rahasia.
 */
export function secretEnvValues(env = process.env) {
  return SECRET_ENV_NAMES.map((name) => env[name]).filter((v) => typeof v === "string" && v.length >= 8);
}

// Cukup menahan beberapa karakter terakhir agar kredensial/penanda tidak sempat terkirim
// utuh sebelum terdeteksi (kunci API terpanjang di atas < 80 karakter).
const DEFAULT_HOLDBACK = 96;

/**
 * scanOutput — Memeriksa teks jawaban AI apakah membocorkan sesuatu yang rahasia.
 * Dipakai oleh: createOutputGuard() di file ini (mode streaming) dan lib/chat/jsonChat.js (mode JSON).
 * Parameter:
 *  - text: teks jawaban (sebagian atau penuh).
 *  - canary: kode penanda dari createRequestSecrets().
 *  - fingerprints: penggalan khas prompt sistem (PROMPT_FINGERPRINTS di lib/chatPrompt.js).
 *  - secrets: nilai rahasia dari secretEnvValues().
 * Alur (berhenti di temuan pertama):
 *  1. Ada canary → "canary".
 *  2. Ada nilai rahasia .env → "secret_value".
 *  3. Cocok pola bentuk kunci rahasia → "secret_pattern".
 *  4. Memuat ≥ 2 penggalan prompt sistem → "system_prompt".
 * Mengembalikan: string alasan blokir, atau null jika aman.
 */
export function scanOutput(text, { canary, fingerprints = [], secrets = [] } = {}) {
  if (!text) return null;
  if (canary && text.includes(canary)) return "canary";
  if (secrets.some((s) => text.includes(s))) return "secret_value";
  if (SECRET_OUTPUT_PATTERNS.some((re) => re.test(text))) return "secret_pattern";
  if (fingerprints.filter((f) => text.includes(f)).length >= 2) return "system_prompt";
  return null;
}

// Dipakai saat streaming: push() mengembalikan teks yang aman dikirim sekarang, atau
// alasan pemblokiran. flush() dipanggil setelah stream model selesai.
/**
 * createOutputGuard — Membuat "penjaga" yang memeriksa jawaban AI potong demi potong saat streaming.
 * Dipakai oleh: lib/chat/streamChat.js (prepareAnswer membuatnya; handlePart memanggil push; flushGuard memanggil flush).
 * Parameter (satu objek):
 *  - canary, fingerprints, secrets: sama seperti di scanOutput().
 *  - holdback: jumlah karakter terakhir yang DITAHAN dulu (default 96), agar rahasia yang baru
 *              setengah terkirim belum sampai ke browser sebelum sempat terdeteksi.
 * Alur:
 *  - push(chunk): tambahkan potongan ke teks penuh → periksa seluruh teks → kirim bagian yang sudah
 *    "aman" (semua kecuali 96 karakter terakhir). Jika terdeteksi bocor → tidak mengirim apa-apa lagi.
 *  - flush(): dipanggil saat model selesai → periksa terakhir kali, lalu lepaskan sisa teks yang ditahan.
 *  - reset(): kosongkan semua (dipakai saat pindah ke model cadangan).
 *  - text: getter untuk membaca seluruh jawaban yang terkumpul.
 * Mengembalikan: objek { push, flush, reset, text }. push/flush mengembalikan { emit, blocked }.
 */
export function createOutputGuard({ canary, fingerprints = [], secrets = secretEnvValues(), holdback = DEFAULT_HOLDBACK } = {}) {
  let full = "";
  let emitted = 0;
  let blocked = null;
  // `||=` artinya: jika `blocked` masih kosong, isi dengan hasil scanOutput; jika sudah terisi, biarkan.
  const check = () => (blocked ||= scanOutput(full, { canary, fingerprints, secrets }));
  return {
    push(chunk) {
      if (blocked) return { emit: "", blocked };
      full += chunk;
      if (check()) return { emit: "", blocked };
      // Batas akhir teks yang boleh dikirim: panjang total dikurangi holdback (tidak pernah mundur ke belakang).
      const end = Math.max(emitted, full.length - holdback);
      const emit = full.slice(emitted, end);
      emitted = end;
      return { emit, blocked: null };
    },
    flush() {
      if (blocked || check()) return { emit: "", blocked };
      const emit = full.slice(emitted);
      emitted = full.length;
      return { emit, blocked: null };
    },
    reset() {
      full = "";
      emitted = 0;
      blocked = null;
    },
    get text() {
      return full;
    },
  };
}
