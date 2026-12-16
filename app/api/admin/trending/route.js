// =====================================================================
// Endpoint: /api/admin/trending   (khusus ADMIN)
// Method  : GET (daftar semua isu terkini), POST (tambah isu terkini baru)
// Ringkasan: mengelola tabel TrendingIssue yang tampil di bagian "isu terkini" Dashboard.
//            Edit & hapus per isu ada di /api/admin/trending/[id].
// =====================================================================
// app/api/admin/trending/route.js
// Menangani pengambilan daftar isu dan pembuatan isu baru.
// Tanggal menggunakan format ISO 8601

import { NextResponse } from "next/server";
import prisma from '@/lib/prisma';
import { requireAdmin, normalizeHttpUrl } from '@/lib/security';

// GET: Ambil semua daftar isu terkini untuk dashboard
/**
 * [GET /api/admin/trending] — mengambil semua isu terkini, urut dari tanggal terbit terbaru.
 * Dipanggil oleh: components/admin/dashboard/AdminActivityList.jsx (fetch('/api/admin/trending')).
 * Input: tidak ada.
 * Alur:
 *  1. requireAdmin() → 401/403.
 *  2. Ambil semua TrendingIssue, urut publishDate menurun.
 * Balasan: 200 [ isu, ... ]; 401 / 403 / 500 { error }.
 * Keamanan: dua lapis — middleware.js menolak request ke /api/admin tanpa token JWT ber-role ADMIN,
 *   lalu requireAdmin() (lib/security.js) mengecek ulang role ADMIN langsung dari database
 *   (401 bila belum login, 403 bila bukan admin).
 */
export async function GET() {
  try {
    const auth = await requireAdmin();
    if (auth.error) return auth.error;

    const issues = await prisma.trendingIssue.findMany({
      orderBy: { publishDate: "desc" },
    });
    return NextResponse.json(issues);
  } catch (error) {
    return NextResponse.json(
      { error: "Gagal mengambil data isu terkini" },
      { status: 500 }
    );
  }
}

// POST: Input Isu Terkini Baru
/**
 * [POST /api/admin/trending] — membuat isu terkini baru.
 * Dipanggil oleh: components/admin/dashboard/AdminActivityList.jsx (fetch('/api/admin/trending', { method: "POST" })).
 * Input (body JSON): { title, description (wajib), publishDate?, newsLink?, location? }
 * Alur:
 *  1. requireAdmin() → 401/403.
 *  2. newsLink (bila diisi) dirapikan oleh normalizeHttpUrl, mis. "kompas.com/x" → "https://kompas.com/x";
 *     bila bukan http/https → 400.
 *  3. title & description wajib → 400.
 *  4. Simpan TrendingIssue baru (publishDate default = sekarang, isActive = true).
 * Balasan: 201 { isu baru }; 400 / 401 / 403 / 500 { error }.
 * Keamanan: dua lapis — middleware.js menolak request ke /api/admin tanpa token JWT ber-role ADMIN,
 *   lalu requireAdmin() (lib/security.js) mengecek ulang role ADMIN langsung dari database
 *   (401 bila belum login, 403 bila bukan admin).
 */
export async function POST(req) {
  try {
    const auth = await requireAdmin();
    if (auth.error) return auth.error;

    const body = await req.json();
    const { title, description, publishDate, newsLink, location } = body;

    // newsLink opsional, tapi jika diisi harus URL http/https (cegah javascript: URL)
    const safeNewsLink = newsLink ? normalizeHttpUrl(newsLink) : null;
    if (newsLink && !safeNewsLink) {
      return NextResponse.json({ error: "Link berita harus berupa URL http/https" }, { status: 400 });
    }

    if (!title || !description) {
      return NextResponse.json(
        { error: "Judul dan Deskripsi wajib diisi" },
        { status: 400 }
      );
    }

    const newIssue = await prisma.trendingIssue.create({
      data: {
        title,
        description,
        publishDate: publishDate ? new Date(publishDate) : new Date(),
        newsLink: safeNewsLink,
        location: location || null,
        isActive: true,
      },
    });

    return NextResponse.json(newIssue, { status: 201 });
  } catch (error) {
    console.error("Error creating trending issue:", error);
    return NextResponse.json(
      { error: "Gagal menginput isu terkini" },
      { status: 500 }
    );
  }
}