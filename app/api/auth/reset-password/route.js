// =====================================================================
// Endpoint: /api/auth/reset-password
// Method  : POST (simpan password baru memakai token dari email)
// Ringkasan: langkah kedua setelah /api/auth/forgot-password — memeriksa token dari link
//            email, lalu mengganti password user dan menghapus token agar tidak bisa dipakai lagi.
// =====================================================================
// Logika reset password

// src/app/api/auth/reset-password/route.js

import { NextResponse } from 'next/server';
import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import prisma from '@/lib/prisma';
import { rateLimit, getClientIp } from '@/lib/rateLimit';

/**
 * [POST /api/auth/reset-password] — mengganti password dengan token reset yang valid.
 * Dipanggil oleh: lib/client/auth.js → resetPassword() (dipakai
 *   components/features/auth/ResetPasswordForm.jsx).
 * Input (body JSON): { token, newPassword } — token diambil dari URL /reset-password?token=...
 * Alur:
 *  1. Rate limit: maks. 10 percobaan per menit per IP → 429.
 *  2. Validasi: keduanya wajib, berupa teks, password minimal 8 karakter → 400.
 *  3. Hash token dengan SHA-256 (database menyimpan versi hash, bukan token asli).
 *  4. Cari User yang resetToken-nya cocok DAN resetTokenExpiry masih di masa depan → 400 bila tidak ada.
 *  5. Hash password baru dengan bcrypt (12 putaran), simpan, dan kosongkan resetToken & resetTokenExpiry.
 * Balasan: 200 { message: "Password berhasil diubah. Silakan login kembali." }; 400 / 429 / 500 { error }.
 * Keamanan: token hanya berlaku 1 jam dan hanya bisa dipakai sekali; password disimpan sebagai hash bcrypt.
 */
export async function POST(request) {
  try {
    // Batasi percobaan reset per IP
    if (!rateLimit(getClientIp(request), 10, 'reset-password')) {
      return NextResponse.json(
        { error: 'Terlalu banyak percobaan. Coba lagi dalam 1 menit.' },
        { status: 429 }
      );
    }

    const { token, newPassword } = await request.json();

    // 1. Validasi input
    if (!token || !newPassword) {
      return NextResponse.json(
        { error: 'Token dan password baru wajib diisi' },
        { status: 400 }
      );
    }

    if (typeof token !== 'string' || typeof newPassword !== 'string') {
      return NextResponse.json(
        { error: 'Input tidak valid' },
        { status: 400 }
      );
    }

    if (newPassword.length < 8) {
      return NextResponse.json(
        { error: 'Password minimal 8 karakter' },
        { status: 400 }
      );
    }

    // 2. Hash token dari URL, lalu cocokkan dengan yang tersimpan di DB
    const hashedToken = crypto
      .createHash('sha256')
      .update(token)
      .digest('hex');

    // 3. Cari user — filter expiry langsung di query, bukan di aplikasi
    const user = await prisma.user.findFirst({
      where: {
        resetToken: hashedToken,
        resetTokenExpiry: { gt: new Date() },
      },
    });

    if (!user) {
      return NextResponse.json(
        { error: 'Token tidak valid atau sudah kedaluwarsa' },
        { status: 400 }
      );
    }

    // 4. Hash password baru (salt rounds 12)
    const hashedPassword = await bcrypt.hash(newPassword, 12);

    // 5. Update password & hapus token (one-time use)
    await prisma.user.update({
      where: { id: user.id },
      data: {
        passwordHash: hashedPassword,
        resetToken: null,
        resetTokenExpiry: null,
      },
    });

    return NextResponse.json(
      { message: 'Password berhasil diubah. Silakan login kembali.' },
      { status: 200 }
    );

  } catch (error) {
    console.error('Reset Password Error:', error);

    return NextResponse.json(
      { error: 'Terjadi kesalahan pada server' },
      { status: 500 }
    );
  }
}