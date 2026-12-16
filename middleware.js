// middleware.js
// "Satpam" yang dijalankan Next.js SEBELUM setiap request sampai ke halaman/API (lihat `config.matcher`).
// Tugasnya: tolak request CSRF lintas situs, batasi halaman /admin untuk ADMIN, wajibkan login untuk
// /dashboard & /pusat-data, jaga endpoint /api/admin, dan matikan cache browser pada respons.
// Ini lapisan pertama saja; route API tetap mengecek sendiri (getSession / requireAdmin).

import { NextResponse } from 'next/server';
import { jwtVerify } from 'jose'; // <-- IMPORT PUSTAKA KEAMANAN

// Method HTTP yang hanya "membaca" data (tidak mengubah), sehingga tidak perlu dicek CSRF.
const SAFE_METHODS = ['GET', 'HEAD', 'OPTIONS'];

// Proteksi CSRF: request yang mengubah data dari browser wajib berasal dari origin sendiri.
// Request server-to-server (mis. webhook Midtrans) tidak membawa header Origin → tetap lolos.
/**
 * isCrossOriginMutation — Mendeteksi request pengubah data (POST/PUT/DELETE...) yang dikirim dari situs lain.
 * Dipakai oleh: middleware() di file ini (khusus path /api).
 * Parameter:
 *  - request: objek NextRequest.
 * Alur:
 *  1. Method aman (GET/HEAD/OPTIONS) atau tidak ada → bukan masalah (false).
 *  2. Tidak ada header Origin → anggap bukan dari browser lintas situs (false).
 *  3. Bandingkan host di Origin dengan host aplikasi; beda → true (harus ditolak).
 * Mengembalikan: true jika request harus ditolak, false jika aman.
 * Catatan: CSRF = situs jahat menyuruh browser korban (yang sedang login) mengirim request ke aplikasi kita.
 */
function isCrossOriginMutation(request) {
  const method = request.method;
  if (!method || SAFE_METHODS.includes(method)) return false;

  // `?.` = optional chaining: jika headers/get tidak ada, hasilnya undefined (tidak error)
  const origin = request.headers?.get?.('origin');
  if (!origin) return false;

  try {
    return new URL(origin).host !== request.nextUrl.host;
  } catch {
    return true; // Origin tidak valid → tolak
  }
}

/**
 * getTokenRole — Membaca role (USER/ADMIN) dari token JWT setelah memastikan token asli.
 * Dipakai oleh: middleware() di file ini (untuk halaman /admin).
 * Parameter:
 *  - token: string JWT dari cookie 'token' (boleh kosong).
 * Alur:
 *  1. Token kosong atau JWT_SECRET belum diset → null.
 *  2. Verifikasi token (HS256). Gagal → null.
 *  3. Ambil payload.role.
 * Mengembalikan: Promise<string|null> berisi role atau null.
 * Catatan: middleware memakai library jose (bukan jsonwebtoken) karena berjalan di Edge Runtime.
 */
async function getTokenRole(token) {
  if (!token || !process.env.JWT_SECRET) return null;
  try {
    const encodedSecret = new TextEncoder().encode(process.env.JWT_SECRET);
    const { payload } = await jwtVerify(token, encodedSecret, { algorithms: ['HS256'] });
    return payload.role ?? null;
  } catch {
    return null;
  }
}

/**
 * hasValidSession — Mengecek apakah token login masih sah (asli dan belum kedaluwarsa).
 * Dipakai oleh: middleware() di file ini (untuk halaman di LOGIN_REQUIRED_PAGES).
 * Parameter:
 *  - token: string JWT dari cookie 'token' (boleh kosong).
 * Alur:
 *  1. Token kosong atau JWT_SECRET belum diset → false.
 *  2. Verifikasi token (HS256); berhasil → true, gagal → false.
 * Mengembalikan: Promise<boolean>.
 */
async function hasValidSession(token) {
  if (!token || !process.env.JWT_SECRET) return false;
  try {
    const encodedSecret = new TextEncoder().encode(process.env.JWT_SECRET);
    await jwtVerify(token, encodedSecret, { algorithms: ['HS256'] });
    return true;
  } catch {
    return false;
  }
}

// Halaman yang wajib login — datanya sudah dilindungi di API (getSession),
// ini menutup celah UI (sidebar, layout, empty state) yang masih ter-render untuk tamu.
const LOGIN_REQUIRED_PAGES = ['/dashboard', '/pusat-data'];

/**
 * middleware — Fungsi utama yang otomatis dijalankan Next.js untuk setiap request yang cocok dengan config.matcher.
 * Dipakai oleh: Next.js sendiri (tidak dipanggil manual dari kode lain).
 * Parameter:
 *  - request: objek NextRequest (berisi URL, cookie, header, method).
 * Alur:
 *  1. Ambil token dari cookie dan path URL.
 *  1a. /api/* + request lintas situs yang mengubah data → 403.
 *  1b. /admin* tapi role bukan ADMIN → alihkan ke /chatbot.
 *  1c. /dashboard atau /pusat-data tanpa sesi sah → alihkan ke /chatbot.
 *  2–5. /api/admin/*: tanpa token → 401, JWT_SECRET kosong → 500, token tidak valid → 401, bukan ADMIN → 403.
 *  6. Lolos semua → lanjutkan request dan tambahkan header anti-cache.
 * Mengembalikan: NextResponse (lanjut, redirect, atau JSON error).
 */
export async function middleware(request) {
  // 1. Ambil "ID Card" (token JWT) dari Cookies
  const token = request.cookies.get('token')?.value;
  const pathname = request.nextUrl.pathname;

  // 1a. Tolak request API yang mengubah data dari situs lain (CSRF)
  if (pathname.startsWith('/api') && isCrossOriginMutation(request)) {
    return NextResponse.json({ error: 'Forbidden: cross-origin request' }, { status: 403 });
  }

  // 1b. Halaman panel admin hanya untuk ADMIN (data tetap dilindungi API, ini menyembunyikan UI)
  if (pathname === '/admin' || pathname.startsWith('/admin/')) {
    const role = await getTokenRole(token);
    if (role !== 'ADMIN') {
      return NextResponse.redirect(new URL('/chatbot', request.url));
    }
  }

  // 1c. Halaman Dashboard & Pusat Data wajib login (lihat LOGIN_REQUIRED_PAGES)
  if (LOGIN_REQUIRED_PAGES.some((p) => pathname === p || pathname.startsWith(`${p}/`))) {
    const authorized = await hasValidSession(token);
    if (!authorized) {
      return NextResponse.redirect(new URL('/chatbot', request.url));
    }
  }

  // 2. Proteksi Lorong Endpoint API Admin
  if (request.nextUrl.pathname.startsWith('/api/admin')) {

    // Jika tidak bawa ID Card sama sekali, tolak
    if (!token) {
      return NextResponse.json(
        { error: 'Unauthorized: Harap login terlebih dahulu' },
        { status: 401 }
      );
    }

    try {
      // 3. Ambil "Stempel Rahasia" dari environment (biasanya di file .env)
      // Secara default biasanya process.env.JWT_SECRET
      if (!process.env.JWT_SECRET) {
        console.error('[MIDDLEWARE] JWT_SECRET tidak di-set di environment!');
        return NextResponse.json({ error: 'Server configuration error' }, { status: 500 });
      }
      const secretKey = process.env.JWT_SECRET;

      // jose mewajibkan secret key diubah ke format Uint8Array
      const encodedSecret = new TextEncoder().encode(secretKey);

      // 4. VERIFIKASI HOLOGRAM & BACA ISI (Ini yang bikin AMAN 100%)
      // jwtVerify akan mengecek apakah token ini benar-benar dicetak oleh aplikasi kita,
      // bukan token palsu buatan hacker.
      const { payload } = await jwtVerify(token, encodedSecret, { algorithms: ['HS256'] });

      // 5. Cek Jabatan (Role)
      if (payload.role !== 'ADMIN') {
        return NextResponse.json(
          { error: 'Forbidden: Admin access only' },
          { status: 403 }
        );
      }

    } catch (error) {
      // Jika tokennya palsu, hologramnya salah, atau sudah expired
      console.error('[MIDDLEWARE_ERROR] Token tidak valid:', error.message);
      return NextResponse.json(
        { error: 'Unauthorized: Token tidak valid atau sudah kedaluwarsa' },
        { status: 401 }
      );
    }
  }

  // Jika semua pengecekan aman, silakan lewat!
  // NextResponse.next() = "teruskan request ke halaman/API tujuan".
  // Header di bawah menyuruh browser & proxy TIDAK menyimpan cache, supaya data login/halaman selalu terbaru.
  const response = NextResponse.next();
  response.headers.set('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  response.headers.set('Pragma', 'no-cache');
  response.headers.set('Expires', '0');
  return response;
}

// config.matcher menentukan URL mana yang melewati middleware.
// Regex-nya berarti: semua path KECUALI file statis Next.js (_next/static, _next/image), favicon.ico,
// dan file gambar (.svg/.png/.jpg/.jpeg/.gif/.webp) — supaya gambar tidak ikut dicek & lebih cepat.
export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)',
  ],
}