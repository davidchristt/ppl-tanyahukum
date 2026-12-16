// =====================================================================
// Endpoint: /api/admin/regulations/[id]   (khusus ADMIN; contoh: /api/admin/regulations/abc-123)
// Method  : DELETE (hapus dokumen), PATCH (edit dokumen)
// Ringkasan: folder [id] = segmen dinamis Next.js; bagian URL setelah /regulations/
//            menjadi params.id, yaitu id baris di tabel Regulation.
// =====================================================================
// app/api/admin/regulations/[id]/route.js

import { NextResponse } from "next/server";
import prisma from '@/lib/prisma';
import { requireAdmin, isSafeHttpUrl } from '@/lib/security';

// DELETE: Hapus dokumen berdasarkan ID
/**
 * [DELETE /api/admin/regulations/[id]] — menghapus satu dokumen hukum dari database.
 * Dipanggil oleh: components/admin/data/AdminDataList.jsx (fetch(`/api/admin/regulations/${id}`, { method: "DELETE" })).
 * Input: params.id dari URL.
 * Alur:
 *  1. requireAdmin() → 401/403.
 *  2. Ambil id dari params (di-await karena params berupa Promise di Next.js versi baru).
 *  3. Hapus baris Regulation (bila id tidak ada, Prisma melempar error → 500).
 *     Catatan: hanya baris database yang dihapus; file PDF di Supabase Storage tidak ikut dihapus di sini.
 * Balasan: 200 { message: "Dokumen berhasil dihapus" }; 401 / 403 / 500 { error }.
 * Keamanan: dua lapis — middleware.js menolak request ke /api/admin tanpa token JWT ber-role ADMIN,
 *   lalu requireAdmin() (lib/security.js) mengecek ulang role ADMIN langsung dari database
 *   (401 bila belum login, 403 bila bukan admin).
 */
export async function DELETE(req, { params }) {
  try {
    const auth = await requireAdmin();
    if (auth.error) return auth.error;

    const { id } = await params;

    await prisma.regulation.delete({
      where: { id },
    });

    return NextResponse.json({ message: "Dokumen berhasil dihapus" });
  } catch (error) {
    console.error("Error deleting regulation:", error);
    return NextResponse.json(
      { error: "Gagal menghapus dokumen" },
      { status: 500 }
    );
  }
}

// PATCH: Update/Edit dokumen berdasarkan ID
/**
 * [PATCH /api/admin/regulations/[id]] — mengubah judul, deskripsi, link file, atau kategori dokumen.
 * Dipanggil oleh: components/admin/data/AdminDataList.jsx (saat mengedit data, method "PATCH").
 * Input: params.id dari URL; body JSON { title?, description?, fileUrl?, category? }.
 * Alur:
 *  1. requireAdmin() → 401/403.
 *  2. fileUrl (bila dikirim) harus http/https → 400.
 *  3. Update Regulation. Kolom yang tidak dikirim (undefined) dibiarkan Prisma apa adanya.
 * Balasan: 200 { regulasi yang sudah diubah }; 400 / 401 / 403 / 500 { error };
 *   404 { error } bila id tidak ditemukan.
 * Keamanan: dua lapis — middleware.js menolak request ke /api/admin tanpa token JWT ber-role ADMIN,
 *   lalu requireAdmin() (lib/security.js) mengecek ulang role ADMIN langsung dari database
 *   (401 bila belum login, 403 bila bukan admin).
 */
export async function PATCH(req, { params }) {
  try {
    const auth = await requireAdmin();
    if (auth.error) return auth.error;

    const { id } = await params; // Wajib await params di Next.js terbaru
    const body = await req.json();
    
    // Ambil data yang dikirim dari Frontend
    const { title, description, fileUrl, category } = body;

    // Cegah URL berbahaya (mis. javascript:) tersimpan dan dibuka user
    if (fileUrl !== undefined && fileUrl !== null && !isSafeHttpUrl(fileUrl)) {
      return NextResponse.json({ error: "Link file harus berupa URL http/https" }, { status: 400 });
    }

    // Update data di database
    const updatedRegulation = await prisma.regulation.update({
      where: { id },
      data: {
        title,
        description,
        fileUrl,
        category
      },
    });

    return NextResponse.json(updatedRegulation, { status: 200 });
  } catch (error) {
    console.error("Error updating regulation:", error);
    
    // Kalau data tidak ditemukan di database
    // P2025 = kode error Prisma "data yang mau di-update tidak ditemukan"
    if (error.code === 'P2025') {
      return NextResponse.json({ error: "Dokumen tidak ditemukan" }, { status: 404 });
    }
    
    return NextResponse.json(
      { error: "Gagal mengupdate dokumen" },
      { status: 500 }
    );
  }
}