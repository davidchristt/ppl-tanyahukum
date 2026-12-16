// =====================================================================
// Endpoint: /api/chat/history
// Method  : DELETE (hapus semua riwayat chat milik user yang login)
// Ringkasan: dipakai tombol "hapus semua riwayat" di menu Profil > Akun.
// =====================================================================
import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { getSession } from "@/lib/auth";
import { rateLimit } from "@/lib/rateLimit";

// DELETE /api/chat/history — hapus SEMUA riwayat chat milik user yang sedang login.
// Wajib login, hanya data milik sendiri, dan body harus berisi { confirm: "HAPUS" }
// (konfirmasi kedua di UI) agar tidak terpicu tanpa sengaja.
// Pesan ikut terhapus otomatis lewat relasi onDelete: Cascade (Chat → ChatHistory).
/**
 * [DELETE /api/chat/history] — menghapus SEMUA chat (dan pesannya) milik user yang login.
 * Dipanggil oleh: lib/client/chat.js → deleteAllChats() (dipakai
 *   components/features/profile/ProfileModal.jsx).
 * Input (body JSON): { confirm: "HAPUS" }
 * Alur:
 *  1. Cek sesi login → 401.
 *  2. Rate limit: maks. 3 kali per menit per user → 429.
 *  3. Body harus berisi confirm === "HAPUS" → 400 bila tidak.
 *  4. Hapus semua baris Chat milik user (deleteMany); pesan ikut terhapus (Cascade).
 * Balasan: 200 { success: true, deletedChats: <jumlah chat terhapus> };
 *   400 / 401 / 429 / 500 { error }.
 * Keamanan: hanya menghapus data milik user di token; butuh kata konfirmasi agar tidak terpicu tak sengaja.
 */
export async function DELETE(req) {
  try {
    const session = await getSession();
    if (!session?.userId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    if (!rateLimit(session.userId, 3, "chat-delete-all")) {
      return NextResponse.json({ error: "Terlalu banyak permintaan. Coba lagi sebentar." }, { status: 429 });
    }

    // .catch(() => ({})): bila body kosong / bukan JSON, pakai objek kosong (jangan sampai error 500)
    const body = await req.json().catch(() => ({}));
    if (body?.confirm !== "HAPUS") {
      return NextResponse.json({ error: "Konfirmasi tidak valid." }, { status: 400 });
    }

    const { count } = await prisma.chat.deleteMany({ where: { userId: session.userId } });

    return NextResponse.json({ success: true, deletedChats: count });
  } catch (error) {
    console.error("API Delete All Chats Error:", error?.message);
    return NextResponse.json({ error: "Gagal menghapus riwayat chat." }, { status: 500 });
  }
}
