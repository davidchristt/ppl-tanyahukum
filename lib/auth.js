// lib/auth.js  ← file baru (pindahkan dari login/route.js)
// Token digital disimpan di browser user agar  tetap bisa mengakses fitur aplikasi tanpa harus login terus-menerus selama 7 hari.
//
// RINGKASAN FILE (untuk pemula):
// File ini berisi 2 fungsi login utama: membuat "tiket masuk" (token JWT) saat user
// berhasil login, dan membaca kembali tiket itu dari cookie bernama 'token' di setiap
// request API. JWT = teks tersandi yang ditandatangani dengan rahasia JWT_SECRET (dari .env),
// sehingga server bisa tahu token itu asli buatan aplikasi ini dan belum diubah orang lain.

import { SignJWT, jwtVerify } from 'jose';
import { cookies } from 'next/headers';

/**
 * createToken — Membuat token JWT (tiket login) yang berlaku 7 hari.
 * Dipakai oleh: app/api/auth/login/route.js dan app/api/auth/google/route.js
 *               (setelah login berhasil; hasilnya disimpan ke cookie 'token').
 * Parameter:
 *  - payload: objek data yang mau "ditempel" di token, mis. { userId, email, tier, role }.
 * Alur:
 *  1. Ubah JWT_SECRET (teks) menjadi bentuk byte (Uint8Array), karena library jose memintanya begitu.
 *  2. Buat token dengan algoritma HS256, catat waktu dibuat, dan set kedaluwarsa 7 hari.
 *  3. Tanda tangani token dengan secret.
 * Mengembalikan: Promise berisi string token JWT.
 * Catatan: Isi payload BISA dibaca siapa saja (hanya disandi, bukan dienkripsi),
 *          jadi jangan pernah menaruh password/data rahasia di dalamnya.
 */
export async function createToken(payload) {
  const secret = new TextEncoder().encode(process.env.JWT_SECRET);

  return await new SignJWT(payload)
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime('7d')
    .sign(secret);
}

/**
 * getSession — Membaca dan memeriksa token login dari cookie untuk tahu "siapa user yang sedang request".
 * Dipakai oleh: app/api/chat/route.js, app/api/chat/history/route.js, app/api/payment/checkout/route.js,
 *               app/api/dashboard/route.js, app/api/usage/route.js, app/api/regulations/route.js,
 *               dan requireAdmin() di lib/security.js.
 * Parameter: (tidak ada) — cookie diambil otomatis dari request yang sedang berjalan lewat next/headers.
 * Alur:
 *  1. Ambil cookie bernama 'token'. Jika tidak ada → user belum login → kembalikan null.
 *  2. Verifikasi tanda tangan token dengan JWT_SECRET (hanya menerima algoritma HS256).
 *  3. Jika valid, kembalikan isi token (payload).
 * Mengembalikan: objek payload { userId, email, tier, role, iat, exp } atau null bila
 *                tidak login / token palsu / token kedaluwarsa.
 * Catatan: Data di token bisa "basi" (mis. role/tier sudah diubah admin). Untuk keputusan
 *          penting, route sebaiknya membaca ulang data user dari database (lihat requireAdmin).
 */
export async function getSession() {
  // Samakan nama cookie-nya: 'token' (sesuai login/route.js)
  const cookieStore = await cookies();
  const token = cookieStore.get('token')?.value; 
  
  if (!token) return null;

  try {
    const secret = new TextEncoder().encode(process.env.JWT_SECRET);
    // Kunci algoritma ke HS256 (tolak token dengan algoritma lain)
    const { payload } = await jwtVerify(token, secret, { algorithms: ['HS256'] });
    
    // Payload ini sekarang otomatis berisi { userId, email, tier, role } 
    // karena sudah dikirim dari login/route.js
    return payload;
  } catch (err) {
    // jwtVerify melempar error bila token rusak, palsu, atau sudah lewat 7 hari → anggap belum login
    return null;
  }
}
