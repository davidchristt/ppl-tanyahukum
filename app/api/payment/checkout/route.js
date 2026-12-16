// =====================================================================
// Endpoint: /api/payment/checkout
// Method  : POST (mulai pembayaran langganan PRO lewat Midtrans Snap)
// Ringkasan: mencatat transaksi PENDING di database lalu meminta token/URL pembayaran ke Midtrans.
//            Status lunasnya nanti dikabarkan Midtrans ke /api/payment/webhook.
// =====================================================================
import { NextResponse } from "next/server";
import Midtrans from "midtrans-client";
import prisma from "@/lib/prisma";
import { getSession } from "@/lib/auth";
import { PRO_PRICE, PRO_DURATION_DAYS } from "@/lib/subscription";

// Klien Midtrans Snap (halaman pembayaran siap pakai dari Midtrans), memakai kunci dari .env
const snap = new Midtrans.Snap({
  // Default sandbox (perilaku lama). Set MIDTRANS_IS_PRODUCTION=true saat go-live.
  isProduction: process.env.MIDTRANS_IS_PRODUCTION === "true",
  serverKey: process.env.MIDTRANS_SERVER_KEY,
  clientKey: process.env.MIDTRANS_CLIENT_KEY,
});

/**
 * [POST /api/payment/checkout] — membuat transaksi pembayaran PRO dan mengembalikan link bayarnya.
 * Dipanggil oleh: lib/client/payment.js → createCheckout() (dipakai
 *   components/features/subscription/SubscriptionList.jsx).
 * Input (body JSON, opsional): { userId } — hanya untuk kompatibilitas; harus sama dengan user di token.
 * Alur:
 *  1. Cek sesi login (getSession) → 401.
 *  2. Bila body.userId dikirim tapi beda dengan user di token → 403.
 *  3. Ambil email & paket user → 404 bila tidak ada.
 *  4. User PRO tanpa tanggal berakhir tidak perlu bayar → 400. PRO 30 hari boleh memperpanjang.
 *  5. Buat orderId unik "TRX-<waktu>-<5 huruf awal userId>" dan simpan Transaction berstatus PENDING.
 *  6. Minta transaksi ke Midtrans (snap.createTransaction) → dapat token & redirect_url.
 *  7. Simpan redirect_url ke kolom paymentUrl.
 * Balasan: 200 { token, redirect_url }; 400 / 401 / 403 / 404 { error }; 500 { error: "Gagal membuat transaksi" }.
 * Keamanan: identitas dari cookie JWT (bukan dari body) mencegah IDOR, yaitu membuat transaksi atas nama orang lain.
 */
export async function POST(req) {
  try {
    // Identitas selalu dari JWT cookie, bukan dari body (cegah IDOR)
    const session = await getSession();
    if (!session?.userId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const userId = session.userId;

    // Body userId tetap diterima demi kompatibilitas frontend, tapi harus cocok dengan sesi
    const body = await req.json().catch(() => ({}));
    if (body?.userId && body.userId !== userId) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    // 1. Cari data User di Database untuk mengambil Email dan Tier-nya
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { email: true, tier: true, proExpiresAt: true }
    });

    if (!user) {
      return NextResponse.json({ error: "User tidak ditemukan" }, { status: 404 });
    }

    // PRO tanpa tanggal berakhir (paket lama / diberikan admin) tidak perlu membayar.
    // PRO 30 hari boleh memperpanjang (ditambahkan dari tanggal berakhir).
    if (user.tier === "PRO" && !user.proExpiresAt) {
      return NextResponse.json({ error: "Anda sudah berlangganan PRO tanpa batas waktu." }, { status: 400 });
    }

    // 2. Definisikan Harga & Order ID
    const amount = PRO_PRICE;
    const orderId = `TRX-${Date.now()}-${userId.substring(0, 5)}`;

    // 3. Buat Transaksi di Database kita (Status PENDING)
    await prisma.transaction.create({
      data: {
        orderId: orderId,
        userId: userId,
        amount: amount,
        status: "PENDING",
      },
    });

    // 4. Request Snap Token ke Midtrans (DENGAN DETAIL LENGKAP)
    const parameter = {
      transaction_details: {
        order_id: orderId,
        gross_amount: amount,
      },
      item_details: [{
        id: "PRO-TIER-1",
        price: amount,
        quantity: 1,
        name: `Langganan PRO TanyaHukum ${PRO_DURATION_DAYS} hari`
      }],
      customer_details: {
        email: user.email,
        // Anda bisa tambahkan first_name jika punya data namanya di database
      },
    };

    const transaction = await snap.createTransaction(parameter);

    // 5. UPDATE database kita dengan memasukkan paymentUrl yang didapat dari Midtrans
    await prisma.transaction.update({
      where: { orderId: orderId },
      data: { paymentUrl: transaction.redirect_url }
    });

    // 6. Kirim response ke Frontend
    return NextResponse.json({ 
      token: transaction.token,
      redirect_url: transaction.redirect_url 
    });

  } catch (error) {
    console.error("Midtrans Error:", error);
    return NextResponse.json({ error: "Gagal membuat transaksi" }, { status: 500 });
  }
}