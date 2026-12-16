// Pemilihan model, urutan fallback, klasifikasi error, dan status batas pemakaian model.
//
// RINGKASAN UNTUK PEMULA: file ini adalah "pengatur lalu lintas" model AI. Ia menentukan model mana
// yang dicoba dulu (buildModelChain), apa yang terjadi bila model gagal (classifyModelError → pindah ke
// model cadangan = "fallback" + istirahatkan model = "cooldown"), batas waktu menunggu jawaban
// (withStreamTimeouts), serta mencatat sisa limit penyedia untuk halaman Penggunaan.
// Tidak ada pemanggilan AI di sini; pemanggilan ada di lib/chat/modelStreams.js.

// Model Gemini "3.6 Flash" bisa diganti lewat env tanpa mengubah kode.
export const PRIMARY_MODEL = process.env.GEMINI_MODEL || "gemini-3.6-flash";

// Pilihan model/mode untuk pengguna (semua memakai API tier gratis).
// - provider "gemini": Google Gemini API (GOOGLE_API_KEY)
// - provider "groq"  : Groq API (GROQ_API_KEY) — batas gratis ±8 rb token/menit, sehingga
//                      konteks dibatasi ke `maxChunks` potongan teratas.
// id mode harus sama dengan components/features/chat/ModeToggle.jsx.
// Arti kolom tiap mode:
//  provider       : penyedia API ("gemini" atau "groq").
//  model          : id model yang dikirim ke API penyedia.
//  thinking       : true = mode "Berpikir" (model menalar dulu & penalarannya ditampilkan), false = "Kilat".
//  reasoningEffort: (Groq) seberapa keras model menalar: "none"/"low"/"medium".
//  maxChunks      : (Groq) jumlah maksimal potongan dokumen yang dimasukkan ke prompt.
//  label          : nama yang tampil ke pengguna.
// Dipakai oleh: lib/chat/streamChat.js, lib/chat/persistence.js, app/api/usage/route.js, dan fungsi di file ini.
export const MODE_CONFIG = {
  fast:          { provider: "gemini", model: PRIMARY_MODEL, thinking: false, label: "Gemini 3.6 Flash · Kilat" },
  deep:          { provider: "gemini", model: PRIMARY_MODEL, thinking: true, label: "Gemini 3.6 Flash · Berpikir" },
  lite:          { provider: "gemini", model: "gemini-3.5-flash-lite", thinking: false, label: "Gemini 3.5 Flash-Lite · Kilat" },
  "lite-think":  { provider: "gemini", model: "gemini-3.5-flash-lite", thinking: true, label: "Gemini 3.5 Flash-Lite · Berpikir" },
  "next-fast":   { provider: "gemini", model: "gemini-3.5-flash", thinking: false, label: "Gemini 3.5 Flash · Kilat" },
  next:          { provider: "gemini", model: "gemini-3.5-flash", thinking: true, label: "Gemini 3.5 Flash · Berpikir" },
  "gptoss-fast": { provider: "groq", model: "openai/gpt-oss-120b", thinking: false, reasoningEffort: "low", maxChunks: 20, label: "GPT-OSS 120B · Kilat" },
  gptoss:        { provider: "groq", model: "openai/gpt-oss-120b", thinking: true, reasoningEffort: "medium", maxChunks: 20, label: "GPT-OSS 120B · Berpikir" },
  qwen:          { provider: "groq", model: "qwen/qwen3.8-27b", thinking: false, reasoningEffort: "none", maxChunks: 20, label: "Qwen 3.8 · Kilat" },
  "qwen-think":  { provider: "groq", model: "qwen/qwen3.8-27b", thinking: true, reasoningEffort: "medium", maxChunks: 20, label: "Qwen 3.8 · Berpikir" },
};
// Daftar semua id mode yang sah (dipakai app/api/chat/route.js untuk memvalidasi input `mode`).
export const CHAT_MODES = Object.keys(MODE_CONFIG);
// Mode cadangan di server bila mode dari browser tidak dikenal (dipakai app/api/chat/route.js & buildModelChain).
// Catatan: default yang dipilih di UI diatur terpisah di components/features/chat/ModeToggle.jsx.
export const DEFAULT_MODE = "deep";

// Nama tampilan untuk id model (yang tidak ada di sini memakai id-nya, kecuali PRIMARY_MODEL).
const MODEL_NAMES = {
  "gemini-3.5-flash-lite": "Gemini 3.5 Flash-Lite",
  "gemini-3.5-flash": "Gemini 3.5 Flash",
  "openai/gpt-oss-120b": "GPT-OSS 120B",
  "qwen/qwen3.8-27b": "Qwen 3.8",
};
/**
 * modelName — Mengubah id model teknis menjadi nama yang enak dibaca, mis. "gemini-3.5-flash" → "Gemini 3.5 Flash".
 * Dipakai oleh: app/api/usage/route.js dan modelDailyWarning() di lib/chat/persistence.js.
 * Parameter:
 *  - model: id model.
 * Mengembalikan: nama tampilan; PRIMARY_MODEL → "Gemini 3.6 Flash"; id tak dikenal → id itu sendiri.
 */
export const modelName = (model) => MODEL_NAMES[model] || (model === PRIMARY_MODEL ? "Gemini 3.6 Flash" : model);

// Urutan prioritas fallback dari evaluasi Ragas v3 lengkap 10 mode (27 Okt 2026): rata-rata 4 metrik
// LLM (Faithfulness, Answer Relevancy, Answer Correctness, Factual Correctness) dibulatkan 2 desimal;
// bila setara, yang lebih cepat didahulukan. Skor (n=10 semua): 3.5 Flash Kilat 0,881 · 3.5 Flash Berpikir 0,881 ·
// 3.6 Flash Kilat 0,883 · Qwen Kilat 0,868 · Flash-Lite Kilat 0,869 · Flash-Lite Berpikir 0,872 ·
// 3.6 Flash Berpikir 0,862 · GPT-OSS Berpikir 0,823 · GPT-OSS Kilat 0,809 · Qwen Berpikir 0,813.
// Sumber: docs/ppl2/EVALUASI_RAGAS_V3.md. Bisa ditimpa lewat env MODEL_PRIORITY.
export const DEFAULT_MODE_PRIORITY = ["next-fast", "next", "fast", "qwen", "lite", "lite-think", "deep", "gptoss", "gptoss-fast", "qwen-think"];

/**
 * modePriority — Menentukan urutan prioritas mode untuk fallback.
 * Dipakai oleh: buildModelChain() di file ini dan app/api/usage/route.js.
 * Parameter:
 *  - env: variabel lingkungan (default process.env). Dibaca MODEL_PRIORITY, mis. "lite,next".
 * Alur:
 *  1. Ambil urutan custom dari MODEL_PRIORITY (dipisah koma), buang id yang tidak ada di MODE_CONFIG.
 *  2. Tempel DEFAULT_MODE_PRIORITY di belakangnya, lalu buang duplikat (Set menyimpan kemunculan pertama).
 * Mengembalikan: array id mode, urutan dari yang paling diutamakan.
 */
export function modePriority(env = process.env) {
  const custom = (env.MODEL_PRIORITY || "").split(",").map((s) => s.trim()).filter((m) => MODE_CONFIG[m]);
  return [...new Set([...custom, ...DEFAULT_MODE_PRIORITY])];
}

// ── Cooldown: model yang baru kena batas dilewati sementara ──────────────────
// Disimpan per instance server (in-memory) dan disalin dari tabel ModelStatus sebelum setiap
// pertanyaan (lib/modelStatus.js → syncCooldowns), sehingga semua instance tahu model mana yang
// habis. Model yang sedang cooldown tidak dibuang, hanya dipindah ke urutan terakhir, sehingga
// tetap dicoba bila semua model lain gagal.
const cooldowns = new Map(); // model → { until, reason }

/**
 * markCooldown — Menandai model sedang "istirahat" selama `ms` milidetik (disimpan di memori server ini).
 * Dipakai oleh: coolDown() di lib/chat/persistence.js dan syncCooldowns() di lib/modelStatus.js.
 * Parameter:
 *  - model: id model.
 *  - ms: lama istirahat (milidetik). 0/negatif → diabaikan.
 *  - reason: alasan, mis. "limit", "limit_daily", "timeout".
 *  - now: waktu sekarang (ms).
 * Alur: hitung waktu selesai; simpan hanya jika belum ada cooldown atau yang baru lebih lama (tidak memperpendek).
 * Mengembalikan: tidak ada.
 */
export function markCooldown(model, ms, reason, now = Date.now()) {
  if (!ms || ms <= 0) return;
  const until = now + ms;
  const current = cooldowns.get(model);
  if (!current || current.until < until) cooldowns.set(model, { until, reason });
}

/**
 * cooldownOf — Mengecek apakah model sedang cooldown.
 * Dipakai oleh: buildModelChain() di file ini, skippedReason() di lib/chat/streamChat.js, app/api/usage/route.js.
 * Parameter:
 *  - model: id model.
 *  - now: waktu sekarang (ms).
 * Alur: tidak ada catatan → null; sudah lewat waktunya → hapus catatan & null; masih berlaku → kembalikan catatan.
 * Mengembalikan: { until, reason } atau null.
 */
export function cooldownOf(model, now = Date.now()) {
  const c = cooldowns.get(model);
  if (!c) return null;
  if (c.until <= now) {
    cooldowns.delete(model);
    return null;
  }
  return c;
}

/**
 * clearCooldowns — Menghapus semua catatan cooldown di memori.
 * Dipakai oleh: tests/unit/lib/modelRouter.test.js (reset keadaan antar test).
 */
export function clearCooldowns() {
  cooldowns.clear();
}

// Rantai model untuk satu pertanyaan: mode pilihan pengguna dulu, lalu model lain sesuai
// prioritas Ragas — yang jenis modenya sama (Kilat/Berpikir) didahulukan. Satu model hanya
// muncul sekali (batas kuota berlaku per model, bukan per mode).
/**
 * buildModelChain — Menyusun daftar urut model yang akan dicoba untuk satu pertanyaan ("rantai fallback").
 * Dipakai oleh: runModelChain() di lib/chat/streamChat.js dan invokeGeminiChain() di lib/chat/jsonChat.js.
 * Posisi dalam alur RAG: setelah prompt siap, sebelum model dipanggil.
 * Parameter:
 *  - mode: id mode pilihan pengguna (tidak dikenal → DEFAULT_MODE).
 *  - env: variabel lingkungan (cek GROQ_API_KEY & MODEL_PRIORITY); now: waktu sekarang.
 * Alur:
 *  1. Urutan kasar: mode pilihan → mode berjenis sama (Kilat/Berpikir) sesuai prioritas → sisanya.
 *  2. Lewati mode Groq bila GROQ_API_KEY tidak ada; lewati model yang sudah masuk (satu model sekali saja).
 *  3. Pindahkan model yang sedang cooldown ke paling belakang dan beri tanda coolingDown: true.
 * Mengembalikan: array entri { mode, provider, model, thinking, label, ..., coolingDown? }.
 */
export function buildModelChain(mode, { env = process.env, now = Date.now() } = {}) {
  const selectedId = MODE_CONFIG[mode] ? mode : DEFAULT_MODE;
  const selected = MODE_CONFIG[selectedId];
  const priority = modePriority(env);
  const ordered = [
    selectedId,
    ...priority.filter((id) => MODE_CONFIG[id].thinking === selected.thinking),
    ...priority.filter((id) => MODE_CONFIG[id].thinking !== selected.thinking),
  ];
  const seen = new Set();
  const chain = [];
  for (const id of ordered) {
    const cfg = MODE_CONFIG[id];
    if (cfg.provider === "groq" && !env.GROQ_API_KEY) continue;
    if (seen.has(cfg.model)) continue;
    seen.add(cfg.model);
    chain.push({ mode: id, ...cfg });
  }
  const ready = chain.filter((c) => !cooldownOf(c.model, now));
  const cooling = chain.filter((c) => cooldownOf(c.model, now)).map((c) => ({ ...c, coolingDown: true }));
  return [...ready, ...cooling];
}

// ── Klasifikasi error penyedia model ─────────────────────────────────────────
// Lama istirahat model per jenis error: limit 1 menit, limit harian 15 menit (default, bila penyedia
// tidak menyebut waktunya), akses ditolak 10 menit, gangguan sementara 20 detik, timeout 30 detik.
const COOLDOWN_MS = {
  limit: 60_000,
  limitDaily: 15 * 60_000,
  auth: 10 * 60_000,
  transient: 20_000,
  timeout: 30_000,
};

// Singkat: dipakai di kalimat "<model> <alasan>, diganti ke <model lain>."
export const FALLBACK_REASON_TEXT = {
  limit: "kena limit",
  auth: "aksesnya ditolak penyedia",
  transient: "sedang gangguan",
  timeout: "tidak merespons",
  empty: "tidak memberi jawaban",
  bad_request: "menolak permintaan",
  unknown: "sedang gangguan",
  limit_daily: "kena limit harian",
  cooldown: "kena limit",
  cooldown_daily: "kena limit harian",
  unavailable: "tidak aktif di server",
};

// Durasi gaya Groq "2m59.52s" / "1h2m3s" / "7.5s" → milidetik
/**
 * parseDurationMs — Mengubah teks durasi gaya Groq (jam h, menit m, detik s) menjadi milidetik.
 * Dipakai oleh: parseRetryAfterMs() di file ini.
 * Parameter:
 *  - text: mis. "7m12s".
 * Alur: regex memecah bagian jam/menit/detik ((?!s) mencegah "ms" dibaca sebagai menit) → jumlahkan → ×1000 → bulatkan ke atas.
 * Mengembalikan: angka milidetik, atau null jika formatnya tidak dikenali.
 */
function parseDurationMs(text) {
  const m = String(text).match(/^(?:(\d+)h)?(?:(\d+)m(?!s))?(?:([\d.]+)s)?$/);
  if (!m || !(m[1] || m[2] || m[3])) return null;
  return Math.ceil(((+m[1] || 0) * 3600 + (+m[2] || 0) * 60 + (parseFloat(m[3]) || 0)) * 1000);
}

/**
 * parseRetryAfterMs — Mencari "coba lagi dalam X waktu" dari error penyedia AI.
 * Dipakai oleh: classifyLimit() di file ini.
 * Parameter:
 *  - err: objek error dari Gemini/Groq.
 * Alur (yang pertama ketemu dipakai):
 *  1. err.retryAfterMs (diisi groqHttpError di lib/chat/modelStreams.js dari header retry-after).
 *  2. Pesan "retry in 30s" / "retryDelay": "30s" (gaya Gemini) → detik × 1000.
 *  3. Pesan "try again in 500ms".
 *  4. Pesan "try again in 7m12s" (gaya Groq) → parseDurationMs.
 * Mengembalikan: milidetik, atau null jika tidak ada info.
 */
function parseRetryAfterMs(err) {
  if (typeof err?.retryAfterMs === "number") return err.retryAfterMs;
  const msg = String(err?.message || "");
  const m = msg.match(/retry (?:in|after) ([\d.]+)\s*s/i) || msg.match(/"retryDelay"\s*:\s*"([\d.]+)s"/i);
  if (m) return Math.ceil(parseFloat(m[1]) * 1000);
  const ms = msg.match(/try again in ([\d.]+)ms/i);
  if (ms) return Math.ceil(parseFloat(ms[1]));
  const groq = msg.match(/try again in ((?:\d+h)?(?:\d+m)?(?:[\d.]+s)?)/i);
  return groq ? parseDurationMs(groq[1]) : null;
}

// Kuota harian Gemini tier gratis pulih tengah malam waktu Pasifik (America/Los_Angeles).
// Pada hari pergantian jam musim panas selisihnya bisa ±1 jam; cukup untuk perkiraan cooldown.
const DAY_MS = 24 * 60 * 60 * 1000;
/**
 * msUntilPacificMidnight — Menghitung sisa milidetik sampai tengah malam waktu Pasifik (saat kuota harian Gemini pulih).
 * Dipakai oleh: classifyLimit() di file ini dan geminiAnswersToday() di lib/modelStatus.js.
 * Parameter:
 *  - now: waktu sekarang (ms).
 * Alur:
 *  1. Ambil jam/menit/detik saat ini di zona America/Los_Angeles (Intl.DateTimeFormat).
 *  2. Hitung waktu yang sudah berlalu sejak tengah malam di sana.
 *  3. Sisa = 24 jam − waktu berlalu, minimal 1 menit.
 * Mengembalikan: angka milidetik (≥ 60.000).
 */
export function msUntilPacificMidnight(now = Date.now()) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone: "America/Los_Angeles", hourCycle: "h23", hour: "numeric", minute: "numeric", second: "numeric" })
      .formatToParts(new Date(now))
      .map((p) => [p.type, p.value])
  );
  const elapsed = ((+parts.hour * 60 + +parts.minute) * 60 + +parts.second) * 1000 + (now % 1000);
  return Math.max(60_000, DAY_MS - elapsed);
}

// Regex untuk mengenali jenis error dari TEKS pesan error (karena tidak semua error punya kode status):
// ABORT = dibatalkan, LIMIT = kuota/limit/konteks terlalu panjang, DAILY_LIMIT = limit harian,
// AUTH = API key salah/ditolak, TRANSIENT = gangguan sementara (server 5xx, jaringan).
const ABORT_PATTERN = /aborted|abortError/i;
const LIMIT_PATTERN = /\b(429|413)\b|quota|rate.?limit|resource.?exhausted|too many requests|request too large|tokens per (minute|day)|context.?length|maximum context/i;
const DAILY_LIMIT_PATTERN = /per ?day|daily|PerDay|RPD|TPD/i;
const AUTH_PATTERN = /api key not valid|invalid api key|permission|unauthori[sz]ed|forbidden/i;
const TRANSIENT_PATTERN = /\b50[0234]\b|overloaded|unavailable|high demand|failed to parse stream|fetch failed|econnreset|etimedout|socket hang up|network/i;
// Google bisa menyebut kuota model lain (mis. permintaan ke 3.5 Flash → "model: gemini-3.6-flash"):
// kuota model itu juga habis.
const QUOTA_MODEL_PATTERN = /"model"\s*:\s*"([\w.\-/]+)"|\bmodel:\s*([\w.\-/]+?)[,\s]/i;

/**
 * failover / statusIn / messageMatches / anyOf — Helper kecil untuk menulis ERROR_RULES dengan ringkas.
 * Dipakai oleh: ERROR_RULES dan classifyLimit() di file ini.
 *  - failover(kind, cooldownMs): membuat hasil klasifikasi "boleh pindah ke model lain" ({ kind, fallback: true, cooldownMs }).
 *  - statusIn(...codes): membuat fungsi pengecek "apakah kode status HTTP error termasuk salah satu codes".
 *  - messageMatches(pattern): membuat fungsi pengecek "apakah pesan error cocok dengan regex".
 *  - anyOf(...checks): membuat fungsi pengecek yang bernilai true bila SALAH SATU pengecek cocok.
 */
const failover = (kind, cooldownMs) => ({ kind, fallback: true, cooldownMs });
const statusIn = (...codes) => (e) => codes.includes(e.status);
const messageMatches = (pattern) => (e) => pattern.test(e.msg);
const anyOf = (...checks) => (e) => checks.some((check) => check(e));

/**
 * classifyLimit — Menentukan lama cooldown untuk error "kena limit" (per menit atau harian).
 * Dipakai oleh: ERROR_RULES (lewat classifyModelError) di file ini.
 * Parameter (objek `e` dari classifyModelError):
 *  - err: error asli; msg: pesan error; provider: "gemini"/"groq"; now: waktu sekarang.
 * Alur:
 *  1. Bukan limit harian → kind "limit", cooldown = saran retry dari penyedia atau 1 menit.
 *  2. Limit harian Gemini → istirahat sampai tengah malam Pasifik (atau saran retry bila lebih lama).
 *  3. Limit harian Groq → saran retry dari Groq atau 15 menit.
 *  4. Jika pesan menyebut model lain yang kuotanya habis → ikut dilaporkan di `quotaModel`.
 * Mengembalikan: { kind: "limit", daily?, fallback: true, cooldownMs, quotaModel? }.
 */
function classifyLimit({ err, msg, provider, now }) {
  const retryMs = parseRetryAfterMs(err);
  if (!DAILY_LIMIT_PATTERN.test(msg)) return failover("limit", retryMs ?? COOLDOWN_MS.limit);
  // Kuota harian: Gemini sering menyarankan "retry in 30s" walau kuota baru pulih tengah malam
  // Pasifik → dijeda sampai saat itu. Groq menyebut sisa waktunya sendiri ("try again in 7m12s").
  const cooldownMs = provider === "gemini"
    ? Math.max(retryMs ?? 0, msUntilPacificMidnight(now))
    : retryMs ?? COOLDOWN_MS.limitDaily;
  const quotaModel = msg.match(QUOTA_MODEL_PATTERN);
  const other = quotaModel && (quotaModel[1] || quotaModel[2]);
  return { kind: "limit", daily: true, fallback: true, cooldownMs, ...(other ? { quotaModel: other } : {}) };
}

// Dicek berurutan; aturan pertama yang cocok menentukan hasilnya.
// Setiap aturan = [fungsi pengecek, fungsi pembuat hasil]. Hasil berisi kind (jenis error), fallback
// (boleh pindah ke model lain?) dan cooldownMs (lama model diistirahatkan; 0 = tidak diistirahatkan).
const ERROR_RULES = [
  [(e) => e.err?.timeout, () => failover("timeout", COOLDOWN_MS.timeout)],
  // Model selesai tanpa teks jawaban (mis. Gemini mode berpikir sesekali hanya mengirim penalaran)
  [(e) => e.err?.emptyResponse, () => failover("empty", 0)],
  [anyOf((e) => e.err?.name === "AbortError", messageMatches(ABORT_PATTERN)), () => ({ kind: "aborted", fallback: false, cooldownMs: 0 })],
  [anyOf(statusIn(429, 413), messageMatches(LIMIT_PATTERN)), classifyLimit],
  [anyOf(statusIn(401, 403), messageMatches(AUTH_PATTERN)), () => failover("auth", COOLDOWN_MS.auth)],
  [anyOf(statusIn(500, 502, 503, 504), messageMatches(TRANSIENT_PATTERN)), () => failover("transient", COOLDOWN_MS.transient)],
  [statusIn(400, 404), () => failover("bad_request", 0)],
];

/**
 * classifyModelError — Menggolongkan error dari model AI dan memutuskan apakah perlu pindah ke model cadangan.
 * Dipakai oleh: attemptModel() di lib/chat/streamChat.js dan invokeGeminiChain() di lib/chat/jsonChat.js.
 * Parameter:
 *  - err: error yang dilempar saat memanggil model.
 *  - provider: "gemini"/"groq"; now: waktu sekarang.
 * Alur:
 *  1. Kumpulkan info error: status HTTP (dari err.status atau err.response.status) dan teks pesan.
 *  2. Cari aturan pertama di ERROR_RULES yang cocok, jalankan pembuat hasilnya.
 *  3. Tidak ada yang cocok → kind "unknown", tetap fallback, tanpa cooldown.
 * Mengembalikan: { kind, fallback, cooldownMs, daily?, quotaModel? }.
 *   kind "aborted" (dibatalkan pengguna) adalah satu-satunya dengan fallback: false.
 */
export function classifyModelError(err, { provider, now = Date.now() } = {}) {
  const e = { err, status: err?.status ?? err?.response?.status, msg: String(err?.message || ""), provider, now };
  const rule = ERROR_RULES.find(([matches]) => matches(e));
  return rule ? rule[1](e) : failover("unknown", 0);
}

// ── Batas waktu streaming ────────────────────────────────────────────────────
// Jika model tidak mengirim apa pun (pikiran/teks) dalam firstChunkMs, atau berhenti di tengah
// lebih dari stallMs, percobaan dihentikan dan dianggap gagal (lalu pindah ke model berikutnya).
export const STREAM_TIMEOUTS = { firstChunkMs: 45_000, stallMs: 30_000 };

/**
 * withStreamTimeouts — Membungkus stream jawaban model agar berhenti bila model terlalu lama diam.
 * Dipakai oleh: consumeModelStream() di lib/chat/streamChat.js.
 * Parameter:
 *  - iterable: stream potongan dari openModelStream() (lib/chat/modelStreams.js).
 *  - firstChunkMs: batas tunggu potongan PERTAMA (default 45 detik).
 *  - stallMs: batas tunggu antar potongan berikutnya (default 30 detik).
 *  - onTimeout: fungsi yang dipanggil saat waktu habis (dipakai untuk membatalkan request ke penyedia).
 * Alur (diulang untuk setiap potongan):
 *  1. Minta potongan berikutnya, dan pasang timer.
 *  2. Promise.race: mana lebih cepat, potongan datang atau timer habis.
 *  3. Timer habis → lempar Error dengan tanda e.timeout = true (classifyModelError → kind "timeout").
 *  4. Potongan datang → teruskan (yield) ke pemanggil; stream selesai → berhenti.
 * Mengembalikan: async generator (dibaca dengan `for await`) yang menghasilkan potongan yang sama.
 * Catatan: `async function*` = fungsi yang bisa "mengeluarkan" nilai satu per satu secara bertahap (yield).
 */
export async function* withStreamTimeouts(iterable, { firstChunkMs, stallMs, onTimeout } = STREAM_TIMEOUTS) {
  const it = iterable[Symbol.asyncIterator]();
  let first = true;
  while (true) {
    const ms = first ? firstChunkMs : stallMs;
    const next = it.next();
    next.catch(() => {}); // bila kalah balapan dengan timeout, penolakannya diabaikan
    let timer;
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => {
        const e = new Error(`Model tidak merespons dalam ${Math.round(ms / 1000)} detik`);
        e.timeout = true;
        onTimeout?.();
        reject(e);
      }, ms);
    });
    let res;
    try {
      res = await Promise.race([next, timeout]);
    } finally {
      clearTimeout(timer);
    }
    if (res.done) return;
    first = false;
    yield res.value;
  }
}

// ── Status batas penyedia (untuk halaman Penggunaan) ────────────────────────
// Groq mengirim sisa batas di header setiap respons. Nilainya untuk SELURUH aplikasi (satu API
// key), dicatat per instance server → ditampilkan sebagai estimasi. Gemini tidak menyediakan
// informasi sisa kuota.
const providerStatus = new Map(); // model → snapshot

/**
 * recordRateLimitHeaders — Mencatat sisa limit Groq dari header respons HTTP ke memori.
 * Dipakai oleh: streamGroq() di lib/chat/modelStreams.js (setiap kali memanggil Groq).
 * Parameter:
 *  - model: id model; headers: header respons fetch; now: waktu sekarang.
 * Alur:
 *  1. Baca header x-ratelimit-* (batas & sisa request/token, waktu reset); bukan angka → null.
 *  2. Jika tidak ada info sisa sama sekali (mis. bukan respons Groq) → tidak disimpan.
 *  3. Simpan snapshot ke providerStatus.
 * Mengembalikan: tidak ada.
 */
export function recordRateLimitHeaders(model, headers, now = Date.now()) {
  const get = (name) => headers?.get?.(name);
  const num = (name) => {
    const v = Number(get(name));
    return Number.isFinite(v) ? v : null;
  };
  const snapshot = {
    limitRequests: num("x-ratelimit-limit-requests"),
    remainingRequests: num("x-ratelimit-remaining-requests"),
    limitTokens: num("x-ratelimit-limit-tokens"),
    remainingTokens: num("x-ratelimit-remaining-tokens"),
    resetRequests: get("x-ratelimit-reset-requests") || null,
    resetTokens: get("x-ratelimit-reset-tokens") || null,
    observedAt: now,
  };
  if (snapshot.remainingRequests === null && snapshot.remainingTokens === null) return;
  providerStatus.set(model, snapshot);
}

/**
 * rateLimitSnapshot — Mengambil snapshot limit terakhir yang tercatat untuk sebuah model.
 * Dipakai oleh: app/api/usage/route.js, persistAvailable() & dailyLevelOf() di lib/chat/persistence.js.
 * Parameter:
 *  - model: id model.
 * Mengembalikan: snapshot { limitRequests, remainingRequests, ..., observedAt } atau null.
 */
export function rateLimitSnapshot(model) {
  return providerStatus.get(model) || null;
}

// ── Pemakaian harian model (peringatan ≥ 70%) ───────────────────────────────
// Berlaku untuk seluruh aplikasi (satu API key per penyedia), bukan per pengguna.
// - Groq : header x-ratelimit-*-requests = batas & sisa request per HARI → "aktual".
// - Gemini: tidak ada info sisa kuota. Bila batas harian diisi di env GEMINI_DAILY_LIMITS
//           ("gemini-3.6-flash=20,gemini-3.5-flash=20"), pemakaian diperkirakan dari jumlah
//           jawaban yang tercatat hari ini → "estimasi". Tanpa env, tidak ada persentase.
// 0.7 = peringatan muncul bila pemakaian harian model sudah ≥ 70%.
export const DAILY_WARNING_RATIO = 0.7;

/**
 * geminiDailyLimits — Membaca batas harian model Gemini dari env GEMINI_DAILY_LIMITS.
 * Dipakai oleh: app/api/usage/route.js dan dailyLevelOf() di lib/chat/persistence.js.
 * Parameter:
 *  - env: variabel lingkungan; formatnya "model=angka,model=angka".
 * Alur: pecah per koma, lalu per "=", simpan hanya pasangan dengan angka > 0.
 * Mengembalikan: Map id model → batas harian (kosong bila env tidak diisi).
 */
export function geminiDailyLimits(env = process.env) {
  const limits = new Map();
  for (const pair of String(env.GEMINI_DAILY_LIMITS || "").split(",")) {
    const [model, n] = pair.split("=").map((s) => s?.trim());
    const limit = Number(n);
    if (model && Number.isFinite(limit) && limit > 0) limits.set(model, limit);
  }
  return limits;
}

// Kuota harian Groq terisi kembali sedikit demi sedikit, jadi data header yang lebih tua dari
// ini tidak dipakai (bisa memberi peringatan palsu).
const GROQ_SNAPSHOT_MAX_AGE_MS = 60 * 60 * 1000;

/**
 * dailyUsageLevel — Menghitung persentase pemakaian harian sebuah model (untuk SELURUH aplikasi).
 * Dipakai oleh: app/api/usage/route.js dan dailyLevelOf() di lib/chat/persistence.js.
 * Parameter (satu objek):
 *  - provider: "groq"/"gemini".
 *  - snapshot: data header Groq (dari rateLimitSnapshot).
 *  - used, limit: jumlah jawaban & batas harian (untuk Gemini).
 *  - now: waktu sekarang.
 * Alur:
 *  1. Groq + snapshot masih segar (≤ 1 jam) → pakai angka asli dari header (source "aktual").
 *  2. Gemini + batas diketahui → pakai hitungan dari database (source "estimasi").
 *  3. Selain itu → null (tidak bisa dihitung).
 *  4. Hitung rasio (maks 100%), persen, dan tanda warning (≥ 70%).
 * Mengembalikan: { used, limit, source, percent, warning } atau null.
 */
export function dailyUsageLevel({ provider, snapshot, used, limit, now = Date.now() }) {
  let level = null;
  const fresh = snapshot && now - new Date(snapshot.observedAt).getTime() <= GROQ_SNAPSHOT_MAX_AGE_MS;
  if (provider === "groq" && fresh && snapshot.limitRequests > 0 && snapshot.remainingRequests !== null && snapshot.remainingRequests !== undefined) {
    level = { used: Math.max(0, snapshot.limitRequests - snapshot.remainingRequests), limit: snapshot.limitRequests, source: "aktual" };
  } else if (provider === "gemini" && limit > 0 && Number.isFinite(used)) {
    level = { used, limit, source: "estimasi" };
  }
  if (!level) return null;
  const ratio = Math.min(1, level.used / level.limit);
  return { ...level, percent: Math.round(ratio * 100), warning: ratio >= DAILY_WARNING_RATIO };
}

/**
 * clearRateLimitSnapshots — Menghapus semua snapshot limit di memori.
 * Dipakai oleh: tests/unit/lib/modelRouter.test.js (reset keadaan antar test).
 */
export function clearRateLimitSnapshots() {
  providerStatus.clear();
}
