// =====================================================================
// Endpoint: /api/admin/trending/[id]   (khusus ADMIN; contoh: /api/admin/trending/abc-123)
// Method  : DELETE (hapus satu isu), PATCH (edit satu isu)
// Ringkasan: folder [id] = segmen dinamis Next.js; bagian URL setelah /trending/ menjadi
//            params.id, yaitu id baris di tabel TrendingIssue.
// =====================================================================
import { NextResponse } from "next/server";
import prisma from '@/lib/prisma';
import { requireAdmin, normalizeHttpUrl } from '@/lib/security';

// DELETE: Hapus Isu Terkini
/**
 * [DELETE /api/admin/trending/[id]] — menghapus satu isu terkini.
 * Dipanggil oleh: components/admin/dashboard/AdminActivityList.jsx (fetch(`/api/admin/trending/${id}`, { method: "DELETE" })).
 * Input: params.id dari URL.
 * Alur:
 *  1. requireAdmin() → 401/403.
 *  2. Ambil id dari params (di-await karena params berupa Promise di Next.js versi baru).
 *  3. Hapus TrendingIssue dengan id tsb. (bila id tidak ada, Prisma melempar error → 500).
 * Balasan: 200 { message: "Isu terkini berhasil dihapus" }; 401 / 403 / 500 { error }.
 * Keamanan: dua lapis — middleware.js menolak request ke /api/admin tanpa token JWT ber-role ADMIN,
 *   lalu requireAdmin() (lib/security.js) mengecek ulang role ADMIN langsung dari database
 *   (401 bila belum login, 403 bila bukan admin).
 */
export async function DELETE(req, { params }) {
  try {
    const auth = await requireAdmin();
    if (auth.error) return auth.error;

    // PERBAIKAN: Wajib pakai await params di Next.js versi terbaru!
    const { id } = await params;

    await prisma.trendingIssue.delete({
      where: { id },
    });

    return NextResponse.json({ message: "Isu terkini berhasil dihapus" });
  } catch (error) {
    console.error("Error deleting issue:", error);
    return NextResponse.json(
      { error: "Gagal menghapus isu" },
      { status: 500 }
    );
  }
}

// PATCH: Edit Isu Terkini
/**
 * [PATCH /api/admin/trending/[id]] — mengubah judul, deskripsi, link berita, dan lokasi sebuah isu.
 * Dipanggil oleh: components/admin/dashboard/AdminActivityList.jsx
 *   (fetch(`/api/admin/trending/${editingIssue.id}`, { method: "PATCH" })).
 * Input: params.id dari URL; body JSON { title, description (wajib), newsLink?, location? }.
 * Alur:
 *  1. requireAdmin() → 401/403.
 *  2. Validasi newsLink (harus http/https bila diisi) → 400; title & description wajib → 400.
 *  3. Update TrendingIssue. newsLink/location yang dikosongkan disimpan sebagai null.
 * Balasan: 200 { isu yang sudah diubah }; 400 / 401 / 403 / 500 { error }.
 * Keamanan: dua lapis — middleware.js menolak request ke /api/admin tanpa token JWT ber-role ADMIN,
 *   lalu requireAdmin() (lib/security.js) mengecek ulang role ADMIN langsung dari database
 *   (401 bila belum login, 403 bila bukan admin).
 */
export async function PATCH(req, { params }) {
  try {
    const auth = await requireAdmin();
    if (auth.error) return auth.error;

    const { id } = await params;
    const body = await req.json();
    const { title, description, newsLink, location } = body;

    // newsLink opsional, tapi jika diisi harus URL http/https (cegah javascript: URL)
    const safeNewsLink = newsLink ? normalizeHttpUrl(newsLink) : null;
    if (newsLink && !safeNewsLink) {
      return NextResponse.json({ error: "Link berita harus berupa URL http/https" }, { status: 400 });
    }

    if (!title || !description) {
      return NextResponse.json({ error: "Judul dan deskripsi wajib diisi" }, { status: 400 });
    }

    const updated = await prisma.trendingIssue.update({
      where: { id },
      data: {
        title,
        description,
        newsLink: safeNewsLink,
        location: location || null,
      },
    });

    return NextResponse.json(updated);
  } catch (error) {
    console.error("Error updating issue:", error);
    return NextResponse.json(
      { error: "Gagal mengupdate isu" },
      { status: 500 }
    );
  }
}