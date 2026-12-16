// =====================================================================
// Endpoint: /api/regulations/[id]   (contoh: /api/regulations/123e4567-...)
// Method  : GET (detail satu regulasi), PATCH (tambah jumlah dilihat / viewCount +1)
// Ringkasan: folder [id] adalah "segmen dinamis" Next.js — bagian URL setelah /api/regulations/
//            otomatis masuk ke params.id (yaitu id regulasi di tabel Regulation).
// =====================================================================
import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { rateLimit, getClientIp } from "@/lib/rateLimit";

// Field publik saja (tanpa isi teks lengkap `content` & path internal storage)
const PUBLIC_REGULATION_SELECT = {
  id: true,
  title: true,
  description: true,
  fileUrl: true,
  fileName: true,
  fileSize: true,
  category: true,
  isProcessed: true,
  isActive: true,
  viewCount: true,
  createdAt: true,
  updatedAt: true,
};

// Maks 3 hitungan view per IP per dokumen per menit (cegah view count digelembungkan)
/**
 * [helper] shouldCountView — menentukan apakah kunjungan ini boleh menambah viewCount.
 * Dipanggil oleh: GET dan PATCH di file ini.
 * Input: req (untuk membaca IP pengunjung), id (id regulasi).
 * Alur: memakai rateLimit dengan kunci "<IP>:<id>", maks. 3 kali per menit.
 * Balasan: true = boleh dihitung, false = abaikan (kemungkinan spam).
 */
function shouldCountView(req, id) {
  return rateLimit(`${getClientIp(req)}:${id}`, 3, "regulation-view");
}

// ==========================================
// 1. GET: MURNI UNTUK MENGAMBIL DATA (Aman di-cache oleh Vercel)
// ==========================================
/**
 * [GET /api/regulations/[id]] — mengambil detail satu regulasi aktif.
 * Dipanggil oleh: tidak ditemukan pemanggil di folder components/app/lib (hasil grep);
 *   frontend saat ini hanya memakai PATCH di bawah.
 * Input: params.id dari URL, mis. GET /api/regulations/abc → id = "abc".
 * Alur:
 *  1. Ambil id dari params (di Next.js versi baru params berupa Promise, jadi di-await).
 *  2. Cari Regulation dengan id tsb., hanya kolom publik (PUBLIC_REGULATION_SELECT).
 *  3. Tidak ada atau isActive = false → 404.
 *  4. Tambah viewCount +1 tanpa menunggu selesai (bila lolos shouldCountView).
 * Balasan: 200 { data: regulasi, message }; 400 / 404 / 500 { error }.
 * Keamanan: endpoint publik; kolom internal (content, filePath) tidak dikirim; dokumen nonaktif disembunyikan.
 */
export async function GET(req, { params }) {
  try {
    const { id } = await params;

    if (!id) {
      return NextResponse.json(
        { error: "ID Regulasi wajib disertakan." },
        { status: 400 }
      );
    }

    const regulation = await prisma.regulation.findUnique({
      where: { id: id },
      select: PUBLIC_REGULATION_SELECT,
    });

    // Dokumen yang dinonaktifkan admin tidak boleh diakses publik
    if (!regulation || regulation.isActive === false) {
      return NextResponse.json(
        { error: "Data hukum tidak ditemukan." },
        { status: 404 }
      );
    }

    // Increment viewCount setiap kali detail dokumen dibuka (fire-and-forget)
    if (shouldCountView(req, id)) {
      prisma.regulation.update({
        where: { id: id },
        data: { viewCount: { increment: 1 } },
      }).catch(err => console.error("viewCount update error:", err));
    }

    return NextResponse.json({
      data: regulation,
      message: "Berhasil mengambil detail regulasi.",
    });

  } catch (error) {
    console.error("API Regulations GET [id] Error:", error);
    return NextResponse.json(
      { error: "Terjadi kesalahan sistem saat memproses detail regulasi." },
      { status: 500 }
    );
  }
}

// ==========================================
// 2. PATCH: KHUSUS UNTUK MENAMBAH VIEW COUNT (+1)
// ==========================================
/**
 * [PATCH /api/regulations/[id]] — menambah jumlah dilihat (viewCount) sebuah regulasi sebanyak 1.
 * Dipanggil oleh: components/features/data/DataList.jsx dan
 *   components/features/dashboard/PopularDocs.jsx (fetch(`/api/regulations/${docId}`, { method: 'PATCH' })).
 * Input: params.id dari URL (id regulasi). Tidak ada body.
 * Alur:
 *  1. Ambil id dari params → 400 bila kosong.
 *  2. Bila lolos shouldCountView (maks. 3x/menit per IP per dokumen) → viewCount + 1 di database.
 *     Bila tidak lolos, tetap dibalas sukses agar tampilan frontend tidak terganggu.
 * Balasan: 200 { message }; 400 { error }; 500 { error } (mis. id tidak ada di database).
 * Keamanan: rate limit per IP mencegah angka viewCount dipermainkan.
 */
export async function PATCH(req, { params }) {
  try {
    const { id } = await params;

    if (!id) {
      return NextResponse.json(
        { error: "ID Regulasi wajib disertakan." },
        { status: 400 }
      );
    }

    // Spam dari IP yang sama tidak dihitung, tapi respons tetap sukses (flow frontend tidak berubah)
    if (shouldCountView(req, id)) {
      await prisma.regulation.update({
        where: { id: id },
        data: {
          viewCount: {
            increment: 1, // Otomatis nambah +1 di database
          },
        },
      });
    }

    return NextResponse.json({
      message: "View count berhasil ditambahkan.",
    });

  } catch (error) {
    console.error("API Regulations PATCH [id] Error:", error);
    return NextResponse.json(
      { error: "Gagal memperbarui view count." },
      { status: 500 }
    );
  }
}