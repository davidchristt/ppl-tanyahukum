// =====================================================================
// Endpoint: /api/profile/upload
// Method  : POST (unggah foto profil / avatar)
// Ringkasan: menerima file gambar, memeriksanya, menyimpannya ke Supabase Storage
//            (bucket "avatars"), lalu menyimpan URL-nya ke kolom avatarUrl milik user.
// =====================================================================
import { createAdminClient } from "@/lib/supabase/server";
import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { verifyToken } from "@/lib/auth-server";

// Cek signature biner JPEG / PNG / WEBP
/**
 * [helper] isAllowedImageBuffer — memastikan isi file benar-benar gambar JPEG/PNG/WEBP.
 * Dipanggil oleh: POST di file ini.
 * Input: buf (isi file dalam bentuk Buffer / deretan byte).
 * Alur: setiap format gambar punya "tanda tangan" (magic bytes) di byte-byte awal file,
 *   mis. JPEG diawali FF D8 FF dan PNG diawali 89 50 4E 47 ... Fungsi ini mencocokkannya.
 * Balasan: true bila cocok dengan salah satu format, false bila tidak.
 * Keamanan: nama file & tipe MIME bisa dipalsukan pengirim, tapi isi byte lebih sulit dipalsukan.
 */
function isAllowedImageBuffer(buf) {
  if (!buf || buf.length < 12) return false;
  const isJpeg = buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  const isPng = buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  const isWebp = buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP';
  return isJpeg || isPng || isWebp;
}

// Pengaturan Next.js: route ini selalu dijalankan ulang di setiap request (tidak di-cache)
export const dynamic = 'force-dynamic';
export const revalidate = 0; // Tambahkan ini!

/**
 * [POST /api/profile/upload] — mengunggah foto profil user yang login.
 * Dipanggil oleh: lib/client/profile.js → uploadAvatar() (dipakai
 *   components/features/profile/ProfileCard.jsx dan components/admin/profile/AdminProfileCard.jsx).
 * Input: multipart/form-data dengan field "file" (gambar jpg/jpeg/png/webp, maks. 2MB).
 * Alur:
 *  1. Ambil cookie "token" → 401 bila tidak ada; verifyToken memeriksa keasliannya.
 *  2. Buat Supabase admin client (pakai kunci admin agar boleh menulis ke Storage).
 *  3. Validasi file: ada, ukuran ≤ 2MB, ekstensi diizinkan, tipe MIME diizinkan → 400 bila gagal.
 *  4. Ubah file jadi Buffer lalu cek magic bytes (isAllowedImageBuffer) → 400 bila bukan gambar asli.
 *  5. Upload ke bucket "avatars" dengan nama file = <userId>.<ekstensi> (upsert: timpa foto lama).
 *  6. Ambil URL publik foto, tambah "?t=<waktu>" agar browser tidak menampilkan foto lama dari cache.
 *  7. Simpan URL tersebut ke kolom avatarUrl di tabel User.
 * Balasan: 200 { message: "Upload berhasil", url, user: { id, name, email, avatarUrl, tier } };
 *   400 { error } file tidak valid; 401 { error } sesi habis / token tidak valid;
 *   500 { error } gagal upload atau error server lain.
 * Keamanan: wajib login; nama file dibuat dari userId (user tidak bisa menimpa foto orang lain);
 *   validasi ukuran, ekstensi, MIME, dan magic bytes.
 */
export async function POST(request) {
  try {
    const token = request.cookies.get("token")?.value;

    if (!token) {
      return NextResponse.json(
        { error: "Sesi Anda telah berakhir, silakan masuk kembali." },
        { status: 401 }
      );
    }

    const payload = await verifyToken(token);

    if (!payload?.userId) {
      return NextResponse.json({ error: "Token tidak valid." }, { status: 401 });
    }

    // Gunakan admin client untuk bypass RLS di storage
    const supabase = await createAdminClient();

    const formData = await request.formData();
    const file = formData.get("file");

    if (!file) {
      return NextResponse.json({ error: "File tidak ditemukan." }, { status: 400 });
    }

    // VALIDASI UKURAN (2MB)
    const MAX_SIZE = 2 * 1024 * 1024;
    if (file.size > MAX_SIZE) {
      return NextResponse.json({ error: "Ukuran file maksimal 2MB." }, { status: 400 });
    }

    // 1. Deklarasi dulu
    // Ambil ekstensi dari nama file, mis. "foto.PNG" → "png"
    const fileExt = file.name.split(".").pop()?.toLowerCase();

    // 2. Baru validasi
    const ALLOWED_EXTENSIONS = ["jpg", "jpeg", "png", "webp"];
    if (!fileExt || !ALLOWED_EXTENSIONS.includes(fileExt)) {
      return NextResponse.json({ error: "Ekstensi file tidak valid." }, { status: 400 });
    }

    // Validasi MIME type juga (double check)
    const ALLOWED_TYPES = ["image/jpeg", "image/png", "image/webp"];
    if (!ALLOWED_TYPES.includes(file.type)) {
      return NextResponse.json({ error: "Format file tidak didukung." }, { status: 400 });
    }

    // 3. Baru buat fileName & filePath
    const fileName = `${payload.userId}.${fileExt}`;
    const filePath = fileName;

    // ======================
    // UPLOAD (Convert to Buffer for stability)
    // ======================
    const arrayBuffer = await file.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);

    // Validasi isi file (magic bytes) — MIME type dari client bisa dipalsukan
    if (!isAllowedImageBuffer(buffer)) {
      return NextResponse.json({ error: "Format file tidak didukung." }, { status: 400 });
    }

    // Upload ke Supabase Storage, bucket "avatars". upsert: true = timpa bila file dengan nama sama sudah ada
    const { error: uploadError } = await supabase.storage
      .from("avatars")
      .upload(filePath, buffer, {
        contentType: file.type,
        upsert: true,
      });

    if (uploadError) {
      console.error("Supabase Storage Error:", uploadError);
      return NextResponse.json({ error: "Gagal mengunggah file, coba lagi." }, { status: 500 });
    }

    // ======================
    // AMBIL PUBLIC URL
    // ======================
    const { data: urlData } = supabase.storage
      .from("avatars")
      .getPublicUrl(filePath);

    const publicUrl = `${urlData.publicUrl}?t=${Date.now()}`;

    // ======================
    // UPDATE DB
    // ======================
    const updatedUser = await prisma.user.update({
      where: { id: payload.userId },
      data: { avatarUrl: publicUrl },
      select: {
        id: true,
        name: true,
        email: true,
        avatarUrl: true,
        tier: true,
      },
    });

    return NextResponse.json({
      message: "Upload berhasil",
      url: publicUrl,
      user: updatedUser,
    }, {
      headers: {
        'Cache-Control': 'no-store, max-age=0',
      }
    });

  } catch (err) {
    console.error("Upload Route Error:", err);

    // Distinguish between auth errors and other server errors
    // verifyToken melempar Error("Invalid token") bila token palsu/kedaluwarsa → balas 401, bukan 500
    if (err.message === "Invalid token" || err.message === "Unauthorized") {
      return NextResponse.json(
        { error: "Sesi Anda telah berakhir, silakan masuk kembali." },
        { status: 401 }
      );
    }

    return NextResponse.json({ error: "Terjadi kesalahan pada server." }, { status: 500 });
  }
}