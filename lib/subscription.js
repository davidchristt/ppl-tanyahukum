// Paket langganan. PRO berlaku 30 hari sejak pembayaran dikonfirmasi; membeli lagi saat masih
// aktif menambah 30 hari dari tanggal berakhir. Pengguna PRO lama (sebelum aturan 30 hari) dan
// PRO yang diberikan admin tidak punya tanggal berakhir (proExpiresAt kosong) dan tetap aktif.
//
// RINGKASAN FILE: semua aturan paket FREE/PRO ada di sini (harga, durasi, kuota harian,
// kapan PRO berakhir, kapan kuota di-reset). Fungsinya murni hitungan tanggal/angka sehingga
// mudah diuji (lihat tests/unit/lib), kecuali downgradeIfExpired yang menulis ke database.

// Lama satu kali langganan PRO (hari). Dipakai juga oleh app/api/payment/checkout dan app/api/usage.
export const PRO_DURATION_DAYS = 30;
// Harga PRO dalam Rupiah (Rp49.900) yang dikirim ke Midtrans di app/api/payment/checkout/route.js.
export const PRO_PRICE = 49900;
// Batas default pertanyaan per hari untuk pengguna FREE.
export const FREE_PROMPT_LIMIT = 10;
// Jumlah milidetik dalam 1 hari (24 jam × 60 menit × 60 detik × 1000 ms).
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * toDate — Helper kecil: mengubah nilai (string/Date dari database) menjadi objek Date.
 * Dipakai oleh: fungsi-fungsi di file ini saja (proExpiryAfterPayment, effectivePlan).
 * Parameter:
 *  - v: tanggal dalam bentuk apa pun yang diterima new Date(), atau kosong.
 * Mengembalikan: objek Date, atau null jika v kosong (null/undefined/'').
 */
const toDate = (v) => (v ? new Date(v) : null);

/**
 * proExpiryAfterPayment — Menghitung tanggal berakhir PRO yang baru setelah user membayar.
 * Dipakai oleh: app/api/payment/webhook/route.js (saat Midtrans melapor pembayaran sukses)
 *               dan app/api/profile/route.js.
 * Parameter:
 *  - user: data user dari database (butuh tier dan proExpiresAt).
 *  - now: waktu "sekarang" (default jam saat ini; bisa diisi lain saat testing).
 * Alur:
 *  1. Jika user masih PRO aktif (tanggal berakhir masih di masa depan) → mulai hitung dari tanggal berakhir itu.
 *  2. Jika tidak → mulai hitung dari sekarang.
 *  3. Tambahkan 30 hari.
 * Mengembalikan: objek Date tanggal berakhir PRO yang baru.
 * Catatan: dengan cara ini, membeli lagi saat masih aktif tidak "menghanguskan" sisa hari.
 */
export function proExpiryAfterPayment(user, now = new Date()) {
  const current = toDate(user?.proExpiresAt);
  const base = user?.tier === "PRO" && current && current > now ? current : now;
  return new Date(base.getTime() + PRO_DURATION_DAYS * DAY_MS);
}

// Paket yang benar-benar berlaku saat ini (tier di database bisa masih PRO walau sudah lewat).
/**
 * effectivePlan — Menentukan paket yang BENAR-BENAR berlaku sekarang untuk seorang user.
 * Dipakai oleh: dailyLimitFor() dan downgradeIfExpired() di file ini, app/api/chat/route.js, app/api/usage/route.js.
 * Parameter:
 *  - user: data user (tier, proExpiresAt).
 *  - now: waktu sekarang (default jam saat ini).
 * Alur:
 *  1. Tier PRO tanpa tanggal berakhir → PRO aktif selamanya (noExpiry: true).
 *  2. Tier PRO dan tanggal berakhir masih di depan → PRO aktif.
 *  3. Tier PRO tapi tanggal berakhir sudah lewat → dianggap FREE, status "berakhir", expired: true.
 *  4. Selain itu → FREE biasa, status "gratis".
 * Mengembalikan: objek { tier, status, expiresAt, noExpiry, expired }.
 */
export function effectivePlan(user, now = new Date()) {
  const expiresAt = toDate(user?.proExpiresAt);
  if (user?.tier === "PRO") {
    if (!expiresAt) return { tier: "PRO", status: "aktif", expiresAt: null, noExpiry: true, expired: false };
    if (expiresAt > now) return { tier: "PRO", status: "aktif", expiresAt, noExpiry: false, expired: false };
    return { tier: "FREE", status: "berakhir", expiresAt, noExpiry: false, expired: true };
  }
  return { tier: "FREE", status: "gratis", expiresAt, noExpiry: false, expired: false };
}

// Batas pertanyaan harian yang berlaku (null = tanpa batas). PRO menyimpan promptLimit 0,
// jadi saat PRO berakhir dipakai batas default FREE. promptLimit FREE lain (termasuk 0 yang
// diatur admin) tetap dihormati.
/**
 * dailyLimitFor — Menghitung berapa pertanyaan per hari yang boleh diajukan user saat ini.
 * Dipakai oleh: app/api/chat/route.js (cek kuota sebelum menjawab) dan app/api/usage/route.js.
 * Parameter:
 *  - user: data user (tier, proExpiresAt, promptLimit).
 *  - now: waktu sekarang (default jam saat ini).
 * Alur:
 *  1. PRO aktif → null (tidak dibatasi).
 *  2. PRO yang baru berakhir → pakai FREE_PROMPT_LIMIT (10).
 *  3. FREE → pakai promptLimit milik user (bisa diatur admin), atau 10 jika kosong.
 * Mengembalikan: angka batas harian, atau null untuk tanpa batas.
 */
export function dailyLimitFor(user, now = new Date()) {
  const plan = effectivePlan(user, now);
  if (plan.tier === "PRO") return null;
  if (plan.expired) return FREE_PROMPT_LIMIT;
  return user?.promptLimit ?? FREE_PROMPT_LIMIT;
}

// Turunkan PRO yang sudah berakhir ke FREE. Kondisi di WHERE mencegah balapan dengan
// perpanjangan yang terjadi bersamaan (yang sudah diperpanjang tidak ikut turun).
/**
 * downgradeIfExpired — Mengubah user PRO yang masa aktifnya sudah habis menjadi FREE di database.
 * Dipakai oleh: app/api/chat/route.js, app/api/usage/route.js, app/api/profile/route.js.
 * Parameter:
 *  - prisma: objek koneksi database (dikirim dari pemanggil, memudahkan testing dengan database palsu).
 *  - user: data user (id, tier, proExpiresAt).
 *  - now: waktu sekarang (default jam saat ini).
 * Alur:
 *  1. Jika PRO-nya belum berakhir → tidak melakukan apa-apa, kembalikan false.
 *  2. Update user menjadi tier FREE dengan promptLimit 10, TAPI hanya jika di database ia masih
 *     PRO dan proExpiresAt-nya memang sudah lewat (syarat ini mencegah balapan data).
 * Mengembalikan: Promise<boolean> — true jika ada baris yang benar-benar diubah.
 */
export async function downgradeIfExpired(prisma, user, now = new Date()) {
  if (!effectivePlan(user, now).expired) return false;
  const { count } = await prisma.user.updateMany({
    where: { id: user.id, tier: "PRO", proExpiresAt: { lte: now } },
    data: { tier: "FREE", promptLimit: FREE_PROMPT_LIMIT },
  });
  return count > 0;
}

// Batas hari kuota: sama dengan pengecekan di /api/chat (tengah malam waktu server;
// di Vercel = UTC, yaitu 07.00 WIB).
/**
 * startOfQuotaDay — Mengembalikan jam 00:00 (waktu server) pada hari yang sama dengan `now`.
 * Dipakai oleh: nextQuotaReset() di file ini, app/api/chat/route.js, app/api/usage/route.js
 *               (untuk menghitung "berapa pertanyaan sejak awal hari ini").
 * Parameter:
 *  - now: waktu acuan (default jam saat ini).
 * Mengembalikan: objek Date baru di tengah malam awal hari tersebut.
 */
export function startOfQuotaDay(now = new Date()) {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  return d;
}

/**
 * nextQuotaReset — Mengembalikan waktu kuota harian akan di-reset berikutnya (tengah malam besok).
 * Dipakai oleh: quotaStatus() di file ini dan app/api/usage/route.js.
 * Parameter:
 *  - now: waktu acuan (default jam saat ini).
 * Mengembalikan: objek Date = awal hari ini + 24 jam.
 */
export function nextQuotaReset(now = new Date()) {
  return new Date(startOfQuotaDay(now).getTime() + DAY_MS);
}

// Status kuota pertanyaan harian pengguna setelah sebuah pertanyaan (dikirim di event `done`).
// warning = sudah ≥ 70% terpakai → frontend menampilkan peringatan. PRO aktif (limit null) → null.
// 0.7 = 70%. Jika pemakaian sudah ≥ 70% dari batas, frontend memunculkan peringatan.
export const QUOTA_WARNING_RATIO = 0.7;

/**
 * quotaStatus — Menyusun ringkasan kuota harian (terpakai, sisa, perlu peringatan, kapan reset).
 * Dipakai oleh: lib/chat/common.js (hasilnya dikirim ke browser di event `done` setelah AI menjawab).
 * Parameter:
 *  - used: jumlah pertanyaan yang sudah dipakai hari ini.
 *  - limit: batas harian (null/undefined = tanpa batas, yaitu PRO).
 *  - now: waktu acuan (default jam saat ini).
 * Alur:
 *  1. Tanpa batas → null (tidak ada info kuota untuk ditampilkan).
 *  2. Hitung sisa (minimal 0), tanda peringatan (≥ 70%), dan waktu reset dalam format ISO.
 * Mengembalikan: { used, limit, remaining, warning, resetsAt } atau null.
 */
export function quotaStatus(used, limit, now = new Date()) {
  if (limit === null || limit === undefined) return null;
  const remaining = Math.max(0, limit - used);
  return {
    used,
    limit,
    remaining,
    warning: limit > 0 && used / limit >= QUOTA_WARNING_RATIO,
    resetsAt: nextQuotaReset(now).toISOString(),
  };
}
