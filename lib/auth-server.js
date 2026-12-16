// lib/auth-server.js
// Versi kedua helper token JWT, memakai library "jsonwebtoken" (lib/auth.js memakai "jose").
// Dipakai route profil yang membaca cookie 'token' sendiri lalu memanggil verifyToken().
// Token buatan lib/auth.js tetap bisa diverifikasi di sini karena secret & algoritmanya sama (HS256).

import jwt from "jsonwebtoken";

// Kunci rahasia untuk menandatangani/memeriksa token, diambil dari file .env
const JWT_SECRET = process.env.JWT_SECRET;

/**
 * verifyToken — Memeriksa apakah token JWT asli dan belum kedaluwarsa, lalu membaca isinya.
 * Dipakai oleh: app/api/profile/route.js dan app/api/profile/upload/route.js
 * Parameter:
 *  - token: string token JWT (biasanya dari cookie 'token').
 * Alur:
 *  1. Verifikasi tanda tangan token dengan JWT_SECRET, hanya menerima algoritma HS256.
 *  2. Jika gagal (palsu/kedaluwarsa/rusak), lempar Error "Invalid token".
 * Mengembalikan: objek payload token, mis. { userId, email, tier, role, iat, exp }.
 * Catatan: Berbeda dengan getSession() di lib/auth.js yang mengembalikan null, fungsi ini
 *          MELEMPAR error, jadi pemanggil wajib membungkusnya dengan try/catch.
 */
export function verifyToken(token) {
  try {
    // Kunci algoritma ke HS256 (sama dengan token yang dibuat lib/auth.js)
    return jwt.verify(token, JWT_SECRET, { algorithms: ["HS256"] });
  } catch {
    throw new Error("Invalid token");
  }
}

/**
 * createToken — Membuat token JWT berlaku 7 hari (versi jsonwebtoken).
 * Dipakai oleh: saat ini tidak ada (hasil grep); login memakai createToken dari lib/auth.js.
 * Parameter:
 *  - payload: objek data yang disimpan di token, mis. { userId, role }.
 * Alur:
 *  1. Tanda tangani payload dengan JWT_SECRET (default algoritma jsonwebtoken = HS256), kedaluwarsa 7 hari.
 * Mengembalikan: string token JWT.
 */
export function createToken(payload) {
  return jwt.sign(payload, JWT_SECRET, { expiresIn: "7d" });
}