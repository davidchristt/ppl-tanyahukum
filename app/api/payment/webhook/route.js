// =====================================================================
// Endpoint: /api/payment/webhook
// Method  : GET (cek apakah webhook aktif), POST (notifikasi pembayaran dari Midtrans)
// Ringkasan: "webhook" = alamat yang dipanggil OTOMATIS oleh server Midtrans (bukan oleh
//            frontend) setiap kali status pembayaran berubah. Bila lunas, user dijadikan PRO.
// =====================================================================
import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import crypto from "crypto";
import { proExpiryAfterPayment } from "@/lib/subscription";

// Health check untuk mengetes apakah webhook bisa dijangkau (lewat ngrok/domain)
// Catatan keamanan: jangan pernah menampilkan potongan server key di sini.
/**
 * [GET /api/payment/webhook] — health check: memastikan alamat webhook bisa dijangkau.
 * Dipanggil oleh: tidak ada pemanggil di frontend; dibuka manual (mis. di browser) saat pengecekan.
 * Input: tidak ada.
 * Alur: kirim status aktif, waktu server, dan info apakah MIDTRANS_SERVER_KEY sudah diisi (true/false saja).
 * Balasan: 200 { status, time, env_check: { has_server_key, is_production }, webhook_url_hint }.
 * Keamanan: tidak menampilkan isi server key sedikit pun.
 */
export async function GET() {
  const serverKey = (process.env.MIDTRANS_SERVER_KEY || "").trim();
  
  return NextResponse.json({ 
    status: "Webhook endpoint is active",
    time: new Date().toISOString(),
    env_check: {
      has_server_key: serverKey.length > 0,
      is_production: process.env.NODE_ENV === "production"
    },
    webhook_url_hint: "Pastikan URL ini terdaftar di Dashboard Midtrans -> Settings -> Configuration -> Payment Notification URL"
  });
}

// Perbandingan constant-time untuk mencegah timing attack pada signature
/**
 * [helper] safeEqualHex — membandingkan dua teks (signature) dengan waktu yang selalu sama.
 * Dipanggil oleh: POST di file ini.
 * Input: a, b (teks hex signature).
 * Alur: ubah ke Buffer; panjang beda → false; selain itu pakai crypto.timingSafeEqual.
 * Balasan: true bila sama persis, false bila tidak.
 * Keamanan: perbandingan biasa (===) berhenti di huruf pertama yang beda, sehingga penyerang bisa
 *   menebak signature dari lamanya respons (timing attack). timingSafeEqual mencegah hal itu.
 */
function safeEqualHex(a, b) {
  if (typeof a !== "string" || typeof b !== "string") return false;
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * [POST /api/payment/webhook] — menerima notifikasi status pembayaran dari Midtrans.
 * Dipanggil oleh: server Midtrans (diatur di Dashboard Midtrans → Payment Notification URL),
 *   bukan oleh file frontend.
 * Input (body JSON dari Midtrans): { order_id, transaction_status, fraud_status, status_code,
 *   gross_amount, signature_key, ... }
 * Alur:
 *  1. Hitung signature sendiri: SHA512(order_id + status_code + gross_amount + serverKey).
 *  2. Production: signature harus sama dengan signature_key dari Midtrans → 403 bila beda.
 *     Non-production (dev lokal): beda signature hanya diberi peringatan di log, tetap diproses.
 *  3. Terjemahkan status Midtrans: capture/settlement → SUCCESS (kecuali fraud "challenge" → PENDING),
 *     cancel/deny/expire → FAILED, lainnya → PENDING.
 *  4. Cari Transaction berdasarkan orderId → 404 bila tidak ada; sudah SUCCESS → balas "Already processed".
 *  5. Bila SUCCESS, nominal gross_amount harus sama dengan amount di database → 400 bila beda.
 *  6. SUCCESS → dalam satu prisma.$transaction: status transaksi = SUCCESS dan user jadi PRO
 *     (promptLimit 0, proExpiresAt dihitung proExpiryAfterPayment). Selain itu → hanya update status.
 * Balasan: 200 { message: "OK" } atau { message: "Already processed" }; 400 / 403 / 404 / 500 { error }.
 * Keamanan: verifikasi signature (hanya Midtrans yang tahu server key), perbandingan constant-time,
 *   cek nominal, dan tidak memproses ulang transaksi yang sudah SUCCESS.
 */
export async function POST(req) {
  try {
    const body = await req.json();
    const { 
      order_id, 
      transaction_status, 
      fraud_status, 
      status_code, 
      gross_amount, 
      signature_key 
    } = body;
    console.log("[WEBHOOK] Received for order_id:", order_id, "status:", transaction_status);

    // 1. Verifikasi Signature Key
    const serverKey = (process.env.MIDTRANS_SERVER_KEY || "").trim();
    const isProduction = process.env.NODE_ENV === "production";

    // Fail-closed: tanpa server key, signature bisa dihitung siapa saja
    if (!serverKey && isProduction) {
      console.error("[MIDTRANS-WEBHOOK] ERROR: MIDTRANS_SERVER_KEY is empty or missing!");
      return NextResponse.json({ error: "Server configuration error" }, { status: 500 });
    }

    // Signature Midtrans: SHA512(order_id + status_code + gross_amount + serverKey)
    // JANGAN log string gabungan ini — isinya mengandung server key.
    const localSignature = crypto
      .createHash("sha512")
      .update(`${order_id}${status_code}${gross_amount}${serverKey}`)
      .digest("hex");

    // Sandbox Bypass (hanya non-production, perilaku lama dipertahankan untuk dev lokal/ngrok).
    // Di Vercel (production & preview) NODE_ENV selalu "production" sehingga signature wajib valid.
    // Cocokkan signature hitungan kita dengan signature_key kiriman Midtrans
    if (!isProduction) {
      if (!safeEqualHex(localSignature, signature_key)) {
        console.warn("[MIDTRANS-WEBHOOK] SANDBOX BYPASS: signature tidak cocok, tetap diproses (non-production).");
      }
    } else if (!safeEqualHex(localSignature, signature_key)) {
      console.error(`[MIDTRANS-WEBHOOK] Signature mismatch for Order: ${order_id}`);
      return NextResponse.json({ error: "Invalid Signature" }, { status: 403 });
    }

    let finalStatus = "PENDING";

    // 2. Mapping Status
    // Midtrans status: capture (credit card), settlement (non-card/success), pending, deny, cancel, expire
    if (transaction_status === "capture" || transaction_status === "settlement") {
      if (fraud_status === "challenge") {
        finalStatus = "PENDING";
      } else {
        finalStatus = "SUCCESS";
      }
    } else if (["cancel", "deny", "expire"].includes(transaction_status)) {
      finalStatus = "FAILED";
    }

    // 3. Update Database
    const transaction = await prisma.transaction.findUnique({
      where: { orderId: order_id },
    });

    if (!transaction) {
      console.error(`[MIDTRANS-WEBHOOK] Transaction ${order_id} not found in DB`);
      return NextResponse.json({ error: "Transaction not found" }, { status: 404 });
    }

    if (transaction.status === "SUCCESS") {
      return NextResponse.json({ message: "Already processed" }, { status: 200 });
    }

    // Pastikan nominal yang dibayar sama dengan nominal transaksi di DB
    if (
      finalStatus === "SUCCESS" &&
      transaction.amount != null &&
      Number.parseFloat(gross_amount) !== Number(transaction.amount)
    ) {
      console.error(`[MIDTRANS-WEBHOOK] Amount mismatch for Order: ${order_id}`);
      return NextResponse.json({ error: "Amount mismatch" }, { status: 400 });
    }

    if (finalStatus === "SUCCESS") {
      // PRO berlaku 30 hari; bila masih aktif, ditambahkan dari tanggal berakhir saat ini
      const buyer = await prisma.user.findUnique({
        where: { id: transaction.userId },
        select: { tier: true, proExpiresAt: true },
      });
      // prisma.$transaction: kedua update dijalankan sebagai satu paket (berhasil semua atau batal semua)
      await prisma.$transaction([
        prisma.transaction.update({
          where: { orderId: order_id },
          data: { status: "SUCCESS" },
        }),
        prisma.user.update({
          where: { id: transaction.userId },
          data: {
            tier: "PRO",
            promptLimit: 0,
            proExpiresAt: proExpiryAfterPayment(buyer),
          },
        }),
      ]);
      console.log(`[MIDTRANS-WEBHOOK] Order ${order_id} SUCCESS, user upgraded to PRO.`);
    } else {
      await prisma.transaction.update({
        where: { orderId: order_id },
        data: { status: finalStatus },
      });
      console.log(`[MIDTRANS-WEBHOOK] Transaction ${order_id} updated to ${finalStatus}.`);
    }

    return NextResponse.json({ message: "OK" }, { status: 200 });

  } catch (error) {
    console.error("[MIDTRANS-WEBHOOK] FATAL ERROR:", error?.message);
    return NextResponse.json({ error: "Internal Error" }, { status: 500 });
  }
}
