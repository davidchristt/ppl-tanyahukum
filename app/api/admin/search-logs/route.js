// =====================================================================
// Endpoint: /api/admin/search-logs   (khusus ADMIN)
// Method  : GET (100 riwayat pencarian terbaru), POST (catat satu pencarian secara manual)
// Ringkasan: membaca/menulis tabel SearchLog untuk analisis apa yang dicari pengguna.
// =====================================================================
// app/api/admin/search-ogs/route.js
// analisis perilaku user
// tren

import { NextResponse } from "next/server";
import prisma from '@/lib/prisma';
import { requireAdmin } from '@/lib/security';

// GET: Ambil daftar riwayat pencarian user (untuk Dashboard Admin)
/**
 * [GET /api/admin/search-logs] — mengambil 100 log pencarian terbaru beserta nama & email pencarinya.
 * Dipanggil oleh: tidak ditemukan pemanggil di frontend (hasil grep "search-logs").
 * Input: tidak ada.
 * Alur:
 *  1. requireAdmin() → berhenti dengan 401/403 bila bukan admin.
 *  2. Ambil SearchLog urut terbaru (maks. 100), sertakan (include) data user: name & email.
 * Balasan: 200 [ { id, query, userId, createdAt, user: { name, email } | null }, ... ]; 401 / 403 / 500 { error }.
 * Keamanan: dua lapis — middleware.js menolak request ke /api/admin tanpa token JWT ber-role ADMIN,
 *   lalu requireAdmin() (lib/security.js) mengecek ulang role ADMIN langsung dari database
 *   (401 bila belum login, 403 bila bukan admin).
 */
export async function GET() {
  try {
    const auth = await requireAdmin();
    if (auth.error) return auth.error;

    const logs = await prisma.searchLog.findMany({
      include: {
        user: {
          select: { name: true, email: true } // Agar admin tahu siapa yang cari
        }
      },
      orderBy: { createdAt: "desc" },
      take: 100, // Ambil 100 pencarian terakhir saja agar tidak berat
    });
    return NextResponse.json(logs);
  } catch (error) {
    return NextResponse.json(
      { error: "Gagal mengambil log pencarian" },
      { status: 500 }
    );
  }
}

// POST: Mencatat pencarian baru (biasanya dipanggil API Pencarian Utama)
/**
 * [POST /api/admin/search-logs] — menyimpan satu catatan pencarian baru ke SearchLog.
 * Dipanggil oleh: tidak ditemukan pemanggil di frontend. (Pencatatan pencarian sehari-hari
 *   sebenarnya dilakukan langsung di app/api/regulations/route.js.)
 * Input (body JSON): { query (wajib), userId (opsional) }
 * Alur:
 *  1. requireAdmin() → 401/403.
 *  2. query wajib ada → 400.
 *  3. userId kosong/hanya spasi dianggap null (pencarian tanpa user).
 *  4. Buat baris SearchLog baru.
 * Balasan: 201 { log yang dibuat }; 400 { error } (query kosong / userId tidak terdaftar); 401 / 403 / 500 { error }.
 * Keamanan: dua lapis — middleware.js menolak request ke /api/admin tanpa token JWT ber-role ADMIN,
 *   lalu requireAdmin() (lib/security.js) mengecek ulang role ADMIN langsung dari database
 *   (401 bila belum login, 403 bila bukan admin).
 */
export async function POST(req) {
  try {
    const auth = await requireAdmin();
    if (auth.error) return auth.error;

    const body = await req.json();
    const { query, userId } = body;

    if (!query) {
      return NextResponse.json({ error: "Query wajib ada" }, { status: 400 });
    }

    // LOGIKA PERBAIKAN:
    // Jika userId tidak ada, string kosong, atau bukan UUID yang valid, paksa jadi null
    const validUserId = (userId && userId.trim() !== "") ? userId : null;

    const newLog = await prisma.searchLog.create({
        data: {
          query: query,
          userId: validUserId, 
        },
    });

    return NextResponse.json(newLog, { status: 201 });
  } catch (error) {
    console.error("Error SearchLog:", error);
    
    // Jika error tetap foreign key (P2003), berarti ID yang dikirim salah/tidak terdaftar
    // P2003 = kode error Prisma "foreign key": userId merujuk ke User yang tidak ada
    if (error.code === 'P2003') {
      return NextResponse.json({ error: "User ID tidak terdaftar di database" }, { status: 400 });
    }

    return NextResponse.json({ error: "Gagal mencatat log pencarian" }, { status: 500 });
  }
}