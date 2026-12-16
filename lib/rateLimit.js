// pertahanan serangan brute-force
// Catatan: cache ini in-memory per instance server. Untuk proteksi lintas instance
// (mis. Vercel serverless) gunakan store bersama seperti Redis/Upstash.
//
// RINGKASAN FILE: membatasi berapa kali seseorang (per IP / per userId / per email) boleh
// memanggil sebuah endpoint dalam 1 menit, misalnya maksimal 5 percobaan login per menit.

import { LRUCache } from 'lru-cache';

// Tempat menyimpan hitungan request di memori server.
// max: paling banyak 5000 kunci disimpan (yang paling lama tidak dipakai dibuang lebih dulu).
// ttl: setiap hitungan otomatis hilang (reset) 1 menit setelah dibuat.
const rateLimitCache = new LRUCache({
  max: 5000,
  ttl: 60 * 1000, // 1 menit
});

// `scope` memisahkan bucket per endpoint (mis. 'login' vs 'register'),
// supaya request ke satu endpoint tidak menghabiskan kuota endpoint lain.
/**
 * rateLimit — Mengecek apakah sebuah request masih boleh diproses atau sudah melewati batas per menit.
 * Dipakai oleh: app/api/auth/login, auth/register, auth/google, auth/reset-password, app/api/chat,
 *               app/api/chat/history, app/api/usage, app/api/regulations, regulations/resolve,
 *               regulations/[id] (semua di folder app/api/.../route.js).
 * Parameter:
 *  - ip: identitas pemanggil. Walau namanya "ip", isinya bisa IP, userId, atau email (tergantung route).
 *  - maxRequests: jumlah maksimal request per 1 menit (default 5).
 *  - scope: nama "keranjang" hitungan, mis. 'login' atau 'chat' (default 'default').
 * Alur:
 *  1. Susun kunci unik dari scope + ip.
 *  2. Ambil hitungan saat ini (0 jika belum pernah).
 *  3. Jika sudah mencapai batas → tolak (false).
 *  4. Jika belum → tambah 1 lalu izinkan (true).
 * Mengembalikan: true = boleh lanjut, false = terlalu banyak request (route biasanya membalas HTTP 429).
 */
export function rateLimit(ip, maxRequests = 5, scope = 'default') {
  const key = `rate_limit_${scope}_${ip}`;
  const current = rateLimitCache.get(key) ?? 0;

  if (current >= maxRequests) {
    return false; // Ditolak
  }

  // noUpdateTTL: jendela 1 menit dihitung sejak request pertama. Tanpa ini, setiap request
  // memperpanjang TTL sehingga pengguna aktif tidak pernah di-reset (terblokir setelah N request total).
  rateLimitCache.set(key, current + 1, { noUpdateTTL: true });
  return true; // Diizinkan
}

// Ambil IP client dari header proxy (Vercel mengisi x-forwarded-for).
/**
 * getClientIp — Mencari alamat IP asli pengunjung dari header request.
 * Dipakai oleh: app/api/auth/google, auth/reset-password, app/api/regulations,
 *               regulations/resolve, regulations/[id] (file route.js), biasanya sebagai input rateLimit().
 * Parameter:
 *  - request: objek Request dari Next.js.
 * Alur:
 *  1. Coba header 'x-forwarded-for' (bisa berisi daftar "ipAsli, proxy1, proxy2") → ambil yang pertama.
 *  2. Jika kosong, coba header 'x-real-ip'.
 *  3. Jika tetap kosong, pakai teks 'unknown'.
 * Mengembalikan: string IP, atau 'unknown'.
 * Catatan: Semua pengunjung tanpa IP akan berbagi kunci 'unknown' sehingga berbagi kuota yang sama.
 */
export function getClientIp(request) {
  return (
    request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    request.headers.get('x-real-ip') ||
    'unknown'
  );
}
