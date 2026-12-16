// =====================================================================
// Endpoint: /api/admin/regulations   (khusus ADMIN)
// Method  : GET (daftar dokumen hukum, termasuk yang nonaktif), POST (tambah dokumen baru)
// Ringkasan: dipakai halaman Admin › Data. Edit & hapus per dokumen ada di
//            /api/admin/regulations/[id]; upload file PDF-nya di /api/admin/regulations/upload.
// =====================================================================
import { NextResponse } from "next/server";
import prisma from '@/lib/prisma';
import { requireAdmin, isSafeHttpUrl } from '@/lib/security';

// GET: Ambil daftar dokumen hukum dengan Pagination & Search (Khusus Admin)
/**
 * [GET /api/admin/regulations] — mengambil daftar dokumen hukum untuk tabel admin, per halaman.
 * Dipanggil oleh: components/admin/data/AdminDataList.jsx (fetch(`/api/admin/regulations?...`)).
 * Input (query string): page (default 1), limit (default 10), search (cari di judul), category.
 * Alur:
 *  1. requireAdmin() → 401/403.
 *  2. Susun filter judul (tidak peka huruf besar/kecil) & kategori; TIDAK memfilter isActive,
 *     jadi dokumen nonaktif ikut tampil.
 *  3. Ambil data halaman ini (urut createdAt terbaru) dan total data secara bersamaan.
 * Balasan: 200 { data: [regulasi lengkap...], meta: { totalData, currentPage, dataPerPage, totalPages } };
 *   401 / 403 / 500 { error }.
 * Keamanan: dua lapis — middleware.js menolak request ke /api/admin tanpa token JWT ber-role ADMIN,
 *   lalu requireAdmin() (lib/security.js) mengecek ulang role ADMIN langsung dari database
 *   (401 bila belum login, 403 bila bukan admin).
 */
export async function GET(req) {
  try {
    const auth = await requireAdmin();
    if (auth.error) return auth.error;

    const { searchParams } = new URL(req.url);

    const page = parseInt(searchParams.get("page") || "1");
    const limit = parseInt(searchParams.get("limit") || "10");
    const search = searchParams.get("search") || "";
    const category = searchParams.get("category") || "";

    const skip = (page - 1) * limit;

    const whereClause = {
      // Di admin, kita mungkin ingin menampilkan semua data (termasuk yg isActive: false jika ada)
      ...(search && { title: { contains: search, mode: "insensitive" } }),
      ...(category && { category: category }),
    };

    const [regulations, totalCount] = await Promise.all([
      prisma.regulation.findMany({
        where: whereClause,
        skip: skip,
        take: limit,
        // Admin biasanya lebih butuh melihat data yang baru saja ditambahkan
        orderBy: { createdAt: "desc" },
      }),
      prisma.regulation.count({ where: whereClause })
    ]);

    const totalPages = Math.ceil(totalCount / limit);

    return NextResponse.json({
      data: regulations,
      meta: {
        totalData: totalCount,
        currentPage: page,
        dataPerPage: limit,
        totalPages: totalPages
      }
    });

  } catch (error) {
    console.error("Admin API Regulations GET Error:", error);
    return NextResponse.json(
      { error: "Gagal mengambil data dokumen" },
      { status: 500 }
    );
  }
}

// POST: Input dokumen hukum baru (TETAP DIPERTAHANKAN UNTUK ADMIN)
/**
 * [POST /api/admin/regulations] — menyimpan data dokumen hukum baru ke tabel Regulation.
 * Dipanggil oleh: components/admin/data/AdminDataList.jsx (saat menambah data baru, method "POST").
 *   Biasanya file PDF diunggah dulu lewat /api/admin/regulations/upload (AdminDataModal.jsx),
 *   lalu fileUrl hasilnya dikirim ke sini.
 * Input (body JSON): { title, fileUrl (wajib), description?, category?, fileSize?, fileName? }
 * Alur:
 *  1. requireAdmin() → 401/403.
 *  2. title & fileUrl wajib → 400; fileUrl harus http/https → 400.
 *  3. Buat Regulation baru (isActive = true; fileSize diubah ke angka).
 * Balasan: 201 { regulasi baru }; 400 / 401 / 403 / 500 { error }.
 * Keamanan: dua lapis — middleware.js menolak request ke /api/admin tanpa token JWT ber-role ADMIN,
 *   lalu requireAdmin() (lib/security.js) mengecek ulang role ADMIN langsung dari database
 *   (401 bila belum login, 403 bila bukan admin).
 */
export async function POST(req) {
  try {
    const auth = await requireAdmin();
    if (auth.error) return auth.error;

    const body = await req.json();
    const { title, description, fileUrl, category, fileSize, fileName } = body;

    if (!title || !fileUrl) {
      return NextResponse.json(
        { error: "Judul dan link file wajib diisi" },
        { status: 400 }
      );
    }

    // Cegah URL berbahaya (mis. javascript:) tersimpan dan dibuka user
    if (!isSafeHttpUrl(fileUrl)) {
      return NextResponse.json({ error: "Link file harus berupa URL http/https" }, { status: 400 });
    }

    const newRegulation = await prisma.regulation.create({
      data: {
        title,
        description,
        fileUrl,
        category,
        fileName: fileName || null,
        fileSize: fileSize ? parseInt(fileSize) : null,
        isActive: true,
      },
    });

    return NextResponse.json(newRegulation, { status: 201 });
  } catch (error) {
    console.error("Error creating regulation:", error);
    return NextResponse.json(
      { error: "Gagal menginput dokumen hukum" },
      { status: 500 }
    );
  }
}