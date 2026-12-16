// =====================================================================
// Endpoint: /api/admin/users   (khusus ADMIN)
// Method  : GET (daftar semua user), POST (buat user baru dari panel admin)
// Ringkasan: dipakai halaman Admin › Kelola User. Edit & hapus per user ada di
//            /api/admin/users/[id].
// =====================================================================
// app/api/admin/users/route.js
// Baca semua user yang ada
// Dan create user

import prisma from '@/lib/prisma';
import bcrypt from 'bcryptjs';
import { NextResponse } from 'next/server';
import { requireAdmin, SAFE_USER_SELECT, EMAIL_REGEX, validateUserAdminFields } from '@/lib/security';
import { FREE_PROMPT_LIMIT } from '@/lib/subscription';

/**
 * [GET /api/admin/users] — mengambil semua user beserta sisa kuota hari ini & waktu aktif terakhir.
 * Dipanggil oleh: components/admin/users/AdminUserList.jsx (fetch('/api/admin/users')).
 * Input: tidak ada.
 * Alur:
 *  1. requireAdmin() → 401/403.
 *  2. Hitung awal hari ini (jam 00:00 menurut zona waktu server).
 *  3. Ambil semua User (kolom aman saja) + _count PromptUsage sejak awal hari + 1 pesan
 *     ChatHistory terbaru (untuk tahu kapan terakhir aktif). Urut dari user terbaru.
 *  4. Hitung remainingQuota = promptLimit − pemakaian hari ini (minimal 0) dan lastActive,
 *     lalu buang field bantu _count & messages dari hasil.
 * Balasan: 200 [ { id, name, email, role, tier, promptLimit, createdAt, remainingQuota, lastActive }, ... ];
 *   401 / 403 / 500 { error }.
 * Keamanan: dua lapis — middleware.js menolak request ke /api/admin tanpa token JWT ber-role ADMIN,
 *   lalu requireAdmin() (lib/security.js) mengecek ulang role ADMIN langsung dari database
 *   (401 bila belum login, 403 bila bukan admin).
 */
export async function GET() {
  try {
    const auth = await requireAdmin();
    if (auth.error) return auth.error;

    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const users = await prisma.user.findMany({
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        tier: true,
        promptLimit: true,
        createdAt: true,
        // Pemakaian kuota hari ini dihitung dari PromptUsage (sama dengan /api/chat),
        // bukan dari riwayat chat yang bisa dihapus pengguna.
        // _count: minta Prisma menghitung jumlah relasi (di sini PromptUsage hari ini) tanpa mengambil datanya
        _count: {
          select: {
            promptUsages: {
              where: { createdAt: { gte: today } }
            }
          }
        },
        messages: {
          select: { createdAt: true },
          orderBy: { createdAt: 'desc' },
          take: 1
        }
      },
      orderBy: {
        createdAt: 'desc',
      },
    });

    const formattedUsers = users.map(user => ({
      ...user,
      remainingQuota: Math.max(0, user.promptLimit - (user._count?.promptUsages || 0)),
      lastActive: user.messages?.[0]?.createdAt || null,
      _count: undefined,
      messages: undefined
    }));

    return NextResponse.json(formattedUsers, { status: 200 });
  } catch (error) {
    console.error("GET USERS ERROR:", error);
    return NextResponse.json({ error: "Gagal mengambil data" }, { status: 500 });
  }
}

/**
 * [POST /api/admin/users] — admin membuat akun user baru (email + password).
 * Dipanggil oleh: components/admin/users/AdminUserList.jsx (saat menambah user, method "POST").
 * Input (body JSON): { email, password (wajib), name?, role? ('USER'/'ADMIN'), tier? ('FREE'/'PRO'), promptLimit? }
 * Alur:
 *  1. requireAdmin() → 401/403.
 *  2. email & password wajib; email dirapikan (trim + huruf kecil) & dicek formatnya;
 *     password minimal 8 karakter → 400.
 *  3. validateUserAdminFields memastikan role/tier/promptLimit bernilai yang diizinkan → 400.
 *  4. Hash password dengan bcrypt (10 putaran) lalu buat User (default role USER, tier FREE,
 *     promptLimit = FREE_PROMPT_LIMIT).
 * Balasan: 201 { user baru (SAFE_USER_SELECT, tanpa passwordHash) }; 400 / 401 / 403 / 500 { error };
 *   409 { error: "Email sudah digunakan" }.
 * Keamanan: dua lapis — middleware.js menolak request ke /api/admin tanpa token JWT ber-role ADMIN,
 *   lalu requireAdmin() (lib/security.js) mengecek ulang role ADMIN langsung dari database
 *   (401 bila belum login, 403 bila bukan admin).
 */
export async function POST(request) {
  try {
    const auth = await requireAdmin();
    if (auth.error) return auth.error;

    const body = await request.json();
    // PERBAIKAN: Tambahkan 'name' ke dalam destructuring
    const { email, password, role, tier, promptLimit, name } = body; 

    if (!email || !password) {
      return NextResponse.json({ error: "Email dan Password wajib diisi" }, { status: 400 });
    }

    // Normalisasi sama seperti register/login agar user bisa login
    const normalizedEmail = String(email).trim().toLowerCase();
    if (!EMAIL_REGEX.test(normalizedEmail)) {
      return NextResponse.json({ error: "Format email tidak valid" }, { status: 400 });
    }
    if (String(password).length < 8) {
      return NextResponse.json({ error: "Password minimal 8 karakter" }, { status: 400 });
    }

    const fieldError = validateUserAdminFields({ role, tier, promptLimit });
    if (fieldError) {
      return NextResponse.json({ error: fieldError }, { status: 400 });
    }

    const hashedPassword = await bcrypt.hash(password, 10);

    const newUser = await prisma.user.create({
      // Jangan kirim passwordHash/resetToken ke client
      select: SAFE_USER_SELECT,
      data: {
        email: normalizedEmail,
        name, // PERBAIKAN: Masukkan nama ke database
        passwordHash: hashedPassword, 
        role: role || 'USER',
        tier: tier || 'FREE',
        promptLimit: promptLimit || FREE_PROMPT_LIMIT,
      },
    });

    return NextResponse.json(newUser, { status: 201 });
  } catch (error) {
    console.error("CREATE USER ERROR:", error?.message);
    if (error?.code === 'P2002') {
      return NextResponse.json({ error: "Email sudah digunakan" }, { status: 409 });
    }
    // Jangan ekspos detail error internal ke client
    return NextResponse.json({ error: "Gagal membuat user" }, { status: 500 });
  }
}