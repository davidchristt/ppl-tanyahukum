// =====================================================================
// Endpoint: /api/auth/forgot-password
// Method  : POST (minta link reset password lewat email)
// Ringkasan: membuat token reset acak, menyimpan versi hash-nya di database (berlaku 1 jam),
//            lalu mengirim link /reset-password?token=... ke email user.
// =====================================================================
// app/api/auth/forgot-password/route.js

import { NextResponse } from 'next/server';
import crypto from 'crypto';
import prisma from '@/lib/prisma';
import { sendResetPasswordEmail } from '@/lib/email';

// Penyimpanan hitungan request per IP di memori server (hilang bila server restart)
const rateLimitMap = new Map();

/**
 * [helper] isRateLimited — pembatas jumlah permintaan khusus endpoint ini.
 * Dipanggil oleh: POST di file ini.
 * Input: ip (alamat IP pengirim).
 * Alur: setiap IP boleh 3 permintaan dalam jendela 15 menit; setelah 15 menit hitungan diulang dari 1.
 * Balasan: true = sudah melewati batas (tolak), false = masih boleh.
 */
function isRateLimited(ip) {
  const now = Date.now();
  const windowMs = 15 * 60 * 1000;
  const maxRequests = 3;

  const record = rateLimitMap.get(ip);

  if (!record) {
    rateLimitMap.set(ip, { count: 1, startTime: now });
    return false;
  }

  if (now - record.startTime > windowMs) {
    rateLimitMap.set(ip, { count: 1, startTime: now });
    return false;
  }

  if (record.count >= maxRequests) {
    return true;
  }

  record.count++;
  return false;
}

/**
 * [POST /api/auth/forgot-password] — mengirim email berisi link untuk membuat password baru.
 * Dipanggil oleh: lib/client/auth.js → requestPasswordReset() (dipakai
 *   components/features/auth/ForgotPasswordForm.jsx).
 * Input (body JSON): { email }
 * Alur:
 *  1. Ambil IP pengirim, cek isRateLimited (3x / 15 menit) → 429.
 *  2. Rapikan email (trim + huruf kecil), wajib diisi & format benar → 400.
 *  3. Cari User berdasarkan email. Bila tidak ada, tetap balas pesan sukses yang sama.
 *  4. Buat token acak 32 byte (crypto.randomBytes), lalu simpan HASH SHA-256-nya ke kolom
 *     resetToken + resetTokenExpiry (1 jam dari sekarang).
 *  5. Kirim email berisi link reset (token asli ada di link, bukan di database).
 * Balasan: 200 { message: "Jika email terdaftar, link reset telah dikirim." }
 *   (+ resetUrl hanya saat NODE_ENV = development); 400 / 429 / 500 { error }.
 * Keamanan: pesan selalu sama, jadi orang lain tidak bisa menebak email mana yang terdaftar
 *   (anti user-enumeration); database hanya menyimpan hash token, sehingga bocornya database
 *   tidak langsung membocorkan link reset.
 */
export async function POST(request) {
  try {
    const ip =
      request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
      request.headers.get('x-real-ip') ||
      'unknown';

    if (isRateLimited(ip)) {
      return NextResponse.json(
        { error: 'Terlalu banyak permintaan. Coba lagi dalam 15 menit.' },
        { status: 429 }
      );
    }

    const body = await request.json().catch(() => ({}));
    // Normalisasi sama seperti register/login (email disimpan lowercase)
    const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';

    if (!email) {
      return NextResponse.json(
        { error: 'Email wajib diisi' },
        { status: 400 }
      );
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) {
      return NextResponse.json(
        { error: 'Format email tidak valid' },
        { status: 400 }
      );
    }

    // 🔒 RESPONSE GENERIC (default)
    const genericMessage = 'Jika email terdaftar, link reset telah dikirim.';

    const user = await prisma.user.findUnique({
      where: { email },
    });

    if (!user) {
      return NextResponse.json({ message: genericMessage });
    }

    // Token asli (dikirim ke email) dan hash-nya (disimpan di database)
    const resetToken = crypto.randomBytes(32).toString('hex');
    const hashedToken = crypto
      .createHash('sha256')
      .update(resetToken)
      .digest('hex');

    const resetTokenExpiry = new Date(Date.now() + 60 * 60 * 1000);

    await prisma.user.update({
      where: { id: user.id },
      data: {
        resetToken: hashedToken,
        resetTokenExpiry,
      },
    });

    const baseUrl = process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000';
    const resetUrl = `${baseUrl}/reset-password?token=${resetToken}`;

    const emailResult = await sendResetPasswordEmail({ to: user.email, resetUrl });
    if (emailResult && emailResult.success === false) {
      // Respons tetap generik (anti user-enumeration), tapi kegagalan dicatat di server
      console.error('Forgot Password: gagal mengirim email reset');
    }

    // ✅ DEV LOKAL SAJA: kirim resetUrl (tidak pernah di production/preview/test)
    return NextResponse.json({
      message: genericMessage,
      ...(process.env.NODE_ENV === 'development' && { resetUrl }),
    });

  } catch (error) {
    console.error('Forgot Password Error:', error);

    return NextResponse.json(
      { error: 'Terjadi kesalahan pada server' },
      { status: 500 }
    );
  }
}