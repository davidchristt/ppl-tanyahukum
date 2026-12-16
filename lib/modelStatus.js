// Status ketersediaan model yang dibagi antar instance server (tabel ModelStatus), dipakai
// halaman Penggunaan, menu pilih model, dan route chat (cooldown bersama). Penulisan dibatasi
// paling sering sekali per THROTTLE_MS per model dan tidak pernah menggagalkan/menunda jawaban chat.
// Istilah: "cooldown" = model sedang diistirahatkan sementara (mis. kena limit), jadi tidak dicoba dulu.
// "instance" = satu salinan server yang berjalan (di Vercel bisa ada banyak sekaligus); memori tiap
// instance terpisah, makanya status perlu disimpan juga di database agar semua instance tahu.
import { markCooldown, msUntilPacificMidnight } from "@/lib/modelRouter";

// Jeda minimal antar penulisan status per model: 30 detik (30_000 = 30000, garis bawah hanya pemisah ribuan).
const THROTTLE_MS = 30_000;
// Batas waktu membaca cooldown dari database: 1,5 detik. Lebih lama dari itu → dilewati.
const SYNC_TIMEOUT_MS = 1500;
const lastWrite = new Map(); // model → waktu tulis terakhir (per instance)

/**
 * saveModelStatus — Menyimpan/memperbarui status satu model AI di tabel ModelStatus.
 * Dipakai oleh: lib/chat/persistence.js (coolDown saat model gagal, persistAvailable saat model berhasil).
 * Parameter:
 *  - prisma: koneksi database.
 *  - model: id model, mis. "gemini-3.5-flash".
 *  - provider: "gemini" atau "groq".
 *  - data: kolom yang disimpan (mis. cooldownUntil, cooldownReason, sisa limit).
 *  - now: waktu sekarang (ms); force: true = abaikan throttle (dipakai untuk cooldown agar langsung tercatat).
 * Alur:
 *  1. Jika belum lewat 30 detik sejak penulisan terakhir model ini (dan tidak force) → lewati.
 *  2. Catat waktu tulis, lalu upsert (update jika baris ada, create jika belum).
 *  3. Error database hanya dicatat di log, tidak dilempar.
 * Mengembalikan: Promise<boolean> — true jika berhasil menulis.
 */
export async function saveModelStatus(prisma, model, provider, data, { now = Date.now(), force = false } = {}) {
  if (!force && now - (lastWrite.get(model) || 0) < THROTTLE_MS) return false;
  lastWrite.set(model, now);
  try {
    await prisma.modelStatus.upsert({
      where: { model },
      create: { model, provider, ...data },
      update: { provider, ...data },
    });
    return true;
  } catch (err) {
    console.error("Gagal menyimpan status model:", err?.message);
    return false;
  }
}

/**
 * rateLimitData — Mengubah snapshot header limit Groq menjadi kolom-kolom tabel ModelStatus.
 * Dipakai oleh: persistAvailable() di lib/chat/persistence.js.
 * Parameter:
 *  - snapshot: hasil rateLimitSnapshot() dari lib/modelRouter.js (boleh null).
 * Mengembalikan: objek kolom { limitRequests, remainingRequests, limitTokens, remainingTokens, resetTokens, observedAt },
 *               atau objek kosong jika snapshot tidak ada (mis. model Gemini).
 */
export function rateLimitData(snapshot) {
  if (!snapshot) return {};
  return {
    limitRequests: snapshot.limitRequests,
    remainingRequests: snapshot.remainingRequests,
    limitTokens: snapshot.limitTokens,
    remainingTokens: snapshot.remainingTokens,
    resetTokens: snapshot.resetTokens,
    observedAt: new Date(snapshot.observedAt),
  };
}

/**
 * loadModelStatuses — Membaca seluruh isi tabel ModelStatus.
 * Dipakai oleh: app/api/usage/route.js (halaman Penggunaan / menu pilih model).
 * Parameter:
 *  - prisma: koneksi database.
 * Mengembalikan: Map dari id model → baris status. Jika database error → Map kosong.
 */
export async function loadModelStatuses(prisma) {
  try {
    const rows = await prisma.modelStatus.findMany();
    return new Map(rows.map((r) => [r.model, r]));
  } catch (err) {
    console.error("Gagal membaca status model:", err?.message);
    return new Map();
  }
}

// Salin cooldown dari tabel ke memori instance ini sebelum memilih model, agar model yang
// habis di instance lain tidak dicoba lagi. Lambat (> SYNC_TIMEOUT_MS) atau gagal → dilewati,
// chat tetap jalan dengan cooldown di memori saja.
/**
 * syncCooldowns — Menyalin daftar model yang sedang cooldown dari database ke memori server ini.
 * Dipakai oleh: lib/chat/streamChat.js (runStream, berjalan bersamaan dengan pencarian dokumen)
 *               dan lib/chat/jsonChat.js (invokeGeminiChain).
 * Posisi dalam alur RAG: sebelum memilih model (buildModelChain), supaya model yang habis tidak dicoba duluan.
 * Parameter:
 *  - prisma: koneksi database.
 *  - now: waktu sekarang (ms); timeoutMs: batas waktu tunggu (default 1,5 detik).
 * Alur:
 *  1. "Balapan" (Promise.race) antara query database dan timer timeout — mana yang selesai duluan.
 *  2. Untuk tiap model yang cooldown-nya masih berlaku → markCooldown() dengan sisa waktunya.
 *  3. Error/timeout → dicatat di log, kembalikan 0. Timer selalu dibersihkan di finally.
 * Mengembalikan: Promise<number> — jumlah model yang disalin.
 */
export async function syncCooldowns(prisma, { now = Date.now(), timeoutMs = SYNC_TIMEOUT_MS } = {}) {
  let timer;
  try {
    const rows = await Promise.race([
      prisma.modelStatus.findMany({
        where: { cooldownUntil: { gt: new Date(now) } },
        select: { model: true, cooldownUntil: true, cooldownReason: true },
      }),
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error("timeout")), timeoutMs); }),
    ]);
    for (const r of rows || []) {
      markCooldown(r.model, new Date(r.cooldownUntil).getTime() - now, r.cooldownReason, now);
    }
    return rows?.length || 0;
  } catch (err) {
    console.error("Gagal membaca cooldown model:", err?.message);
    return 0;
  } finally {
    clearTimeout(timer);
  }
}

// Jumlah jawaban per model Gemini sejak kuota hariannya pulih (tengah malam Pasifik), untuk
// SEMUA pengguna. Dasar estimasi pemakaian harian (lihat dailyUsageLevel di lib/modelRouter.js).
/**
 * geminiAnswersToday — Menghitung berapa jawaban yang dibuat tiap model Gemini sejak kuota harian Google pulih.
 * Dipakai oleh: app/api/usage/route.js dan dailyLevelOf() di lib/chat/persistence.js.
 * Parameter:
 *  - prisma: koneksi database.
 *  - models: daftar id model Gemini.
 *  - now: waktu sekarang (ms).
 * Alur:
 *  1. Tentukan "since" = tengah malam Pasifik terakhir (tengah malam berikutnya dikurangi 24 jam).
 *  2. Hitung baris tabel PromptUsage per model sejak waktu itu (groupBy = kelompokkan & hitung).
 * Mengembalikan: Map id model → jumlah jawaban. Error → Map kosong.
 */
export async function geminiAnswersToday(prisma, models, { now = Date.now() } = {}) {
  if (!models.length) return new Map();
  try {
    const since = new Date(now + msUntilPacificMidnight(now) - 24 * 60 * 60 * 1000);
    const rows = await prisma.promptUsage.groupBy({
      by: ["model"],
      where: { model: { in: models }, createdAt: { gte: since } },
      _count: { _all: true },
    });
    return new Map(rows.map((r) => [r.model, r._count._all]));
  } catch (err) {
    console.error("Gagal menghitung pemakaian harian model:", err?.message);
    return new Map();
  }
}

/**
 * resetModelStatusThrottle — Mengosongkan catatan waktu tulis terakhir (throttle) di memori.
 * Dipakai oleh: tests/unit/lib/modelStatus.test.js (agar tiap test mulai dari keadaan bersih).
 * Mengembalikan: tidak ada.
 */
export function resetModelStatusThrottle() {
  lastWrite.clear();
}
