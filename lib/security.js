// lib/security.js
// Helper keamanan bersama untuk route API.
// Isi: daftar kolom user yang aman dikirim ke browser, regex email, validasi input admin,
// pengecekan "apakah yang request benar-benar ADMIN", dan validasi URL agar hanya http/https.

import { NextResponse } from 'next/server';
import { getSession } from '@/lib/auth';
import prisma from '@/lib/prisma';

// Field User yang aman dikirim ke client (tanpa passwordHash / resetToken).
// Dipakai sebagai `select` di prisma.user.find...() oleh app/api/admin/users/route.js dan users/[id]/route.js.
// `true` artinya kolom itu ikut diambil; kolom yang tidak disebut otomatis TIDAK diambil.
export const SAFE_USER_SELECT = {
  id: true,
  name: true,
  email: true,
  avatarUrl: true,
  role: true,
  tier: true,
  promptLimit: true,
  authProvider: true,
  createdAt: true,
  updatedAt: true,
};

// Pola sederhana format email: "teks@teks.teks" tanpa spasi. Hanya cek bentuk, bukan apakah email itu benar ada.
// Dipakai oleh: app/api/admin/users/route.js, admin/users/[id]/route.js, app/api/profile/route.js.
export const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Nilai yang boleh di-assign admin ke user (role 'AI' hanya untuk penulis pesan chat)
export const ASSIGNABLE_ROLES = ['USER', 'ADMIN'];
export const ASSIGNABLE_TIERS = ['FREE', 'PRO'];

// Validasi role/tier/promptLimit dari input admin. Mengembalikan pesan error atau null.
/**
 * validateUserAdminFields — Memeriksa nilai role, tier, dan promptLimit yang dikirim admin sebelum disimpan.
 * Dipakai oleh: app/api/admin/users/route.js dan app/api/admin/users/[id]/route.js
 * Parameter (satu objek):
 *  - role: 'USER' / 'ADMIN' (boleh tidak diisi).
 *  - tier: 'FREE' / 'PRO' (boleh tidak diisi).
 *  - promptLimit: batas pertanyaan harian, bilangan bulat 0–100000 (boleh tidak diisi).
 * Alur:
 *  1. Field yang undefined/null dilewati (artinya tidak diubah).
 *  2. Field yang diisi dicek terhadap daftar nilai yang diizinkan / rentang angka.
 * Mengembalikan: string pesan error pertama yang ditemukan, atau null jika semua valid.
 */
export function validateUserAdminFields({ role, tier, promptLimit }) {
  if (role !== undefined && role !== null && !ASSIGNABLE_ROLES.includes(role)) {
    return 'Role tidak valid';
  }
  if (tier !== undefined && tier !== null && !ASSIGNABLE_TIERS.includes(tier)) {
    return 'Tier tidak valid';
  }
  if (
    promptLimit !== undefined && promptLimit !== null &&
    (!Number.isInteger(promptLimit) || promptLimit < 0 || promptLimit > 100000)
  ) {
    return 'Prompt limit tidak valid';
  }
  return null;
}

// Lapisan kedua di belakang middleware: cek sesi DAN role terbaru dari database,
// sehingga admin yang sudah di-demote/dihapus langsung kehilangan akses.
// Pemakaian: const auth = await requireAdmin(); if (auth.error) return auth.error;
/**
 * requireAdmin — Memastikan request berasal dari user yang login DAN (menurut database) ber-role ADMIN.
 * Dipakai oleh: semua route admin: app/api/admin/search-logs, dashboard/stats, users, users/[id],
 *               trending, trending/[id], regulations, regulations/[id], regulations/upload.
 * Parameter: (tidak ada) — sesi dibaca dari cookie lewat getSession().
 * Alur:
 *  1. Baca sesi. Tidak login → kembalikan { error: respons 401 }.
 *  2. Ambil role TERBARU user dari database (bukan dari token, karena token bisa basi).
 *  3. Bukan ADMIN atau user sudah dihapus → kembalikan { error: respons 403 }.
 * Mengembalikan: { error } jika ditolak, atau { session, user } jika lolos.
 * Catatan: middleware.js juga mengecek role dari token; fungsi ini lapisan kedua yang lebih ketat.
 */
export async function requireAdmin() {
  const session = await getSession();
  if (!session?.userId) {
    return {
      error: NextResponse.json(
        { error: 'Unauthorized: Harap login terlebih dahulu' },
        { status: 401 }
      ),
    };
  }

  const user = await prisma.user.findUnique({
    where: { id: session.userId },
    select: { id: true, role: true },
  });

  if (!user || user.role !== 'ADMIN') {
    return {
      error: NextResponse.json({ error: 'Forbidden: Admin access only' }, { status: 403 }),
    };
  }

  return { session, user };
}

// Untuk link yang diketik manual: "kompas.com/x" → "https://kompas.com/x".
// Mengembalikan URL http(s) yang valid, atau null jika skemanya berbahaya/tidak valid.
/**
 * normalizeHttpUrl — Merapikan link yang diketik admin (menambah "https://" bila lupa) lalu memastikan aman.
 * Dipakai oleh: app/api/admin/trending/route.js dan app/api/admin/trending/[id]/route.js
 * Parameter:
 *  - value: teks link dari input, mis. "kompas.com/x".
 * Alur:
 *  1. Bukan string atau kosong → null.
 *  2. Jika tidak diawali skema (mis. "https:" / "mailto:"), tambahkan "https://".
 *  3. Cek dengan isSafeHttpUrl(); hanya http/https yang diterima.
 * Mengembalikan: string URL yang sudah rapi, atau null.
 */
export function normalizeHttpUrl(value) {
  if (typeof value !== 'string' || !value.trim()) return null;
  let url = value.trim();
  // Regex ini mengecek apakah teks sudah diawali "namaskema:" (huruf, lalu huruf/angka/+/./-, lalu titik dua)
  if (!/^[a-z][a-z0-9+.-]*:/i.test(url)) url = `https://${url}`;
  return isSafeHttpUrl(url) ? url : null;
}

// Hanya izinkan URL http(s) — mencegah `javascript:` / `data:` URL tersimpan di DB.
/**
 * isSafeHttpUrl — Mengecek apakah sebuah teks adalah URL valid dengan protokol http atau https.
 * Dipakai oleh: normalizeHttpUrl() di file ini, app/api/admin/users/[id], admin/regulations,
 *               admin/regulations/[id], app/api/profile, app/api/regulations/resolve (route.js).
 * Parameter:
 *  - value: teks yang akan dicek.
 * Alur:
 *  1. Bukan string / kosong → false.
 *  2. Coba urai dengan new URL(); jika gagal (bukan URL) → false.
 *  3. Hanya protokol 'http:' dan 'https:' yang lolos.
 * Mengembalikan: true atau false.
 * Catatan keamanan: URL "javascript:..." bisa menjalankan kode jahat saat diklik, karena itu ditolak.
 */
export function isSafeHttpUrl(value) {
  if (typeof value !== 'string' || !value.trim()) return false;
  // new URL() melempar error jika teks bukan URL yang sah → ditangkap catch di bawah
  try {
    const { protocol } = new URL(value.trim());
    return protocol === 'https:' || protocol === 'http:';
  } catch {
    return false;
  }
}
