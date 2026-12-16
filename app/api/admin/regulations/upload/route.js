// =====================================================================
// Endpoint: /api/admin/regulations/upload   (khusus ADMIN)
// Method  : POST (unggah file PDF dokumen hukum ke Supabase Storage)
// Ringkasan: hanya menyimpan FILE-nya dan mengembalikan URL publik; data dokumen di database
//            disimpan terpisah lewat POST/PATCH /api/admin/regulations.
// =====================================================================
import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/server";
import { requireAdmin } from '@/lib/security';

/**
 * [POST /api/admin/regulations/upload] — mengunggah file PDF ke bucket "legal-documents".
 * Dipanggil oleh: components/admin/data/AdminDataModal.jsx (fetch("/api/admin/regulations/upload", { method: "POST" })).
 * Input: multipart/form-data dengan field "file" (PDF, maks. 50MB).
 * Alur:
 *  1. requireAdmin() → 401/403.
 *  2. File wajib ada, tipe application/pdf, ukuran ≤ 50MB → 400.
 *  3. Buat Supabase admin client; bila bucket "legal-documents" belum ada → buat (public).
 *  4. Cek isi file: 1024 byte pertama harus memuat tanda "%PDF-" → 400 bila tidak.
 *  5. Bersihkan nama file dan beri awalan waktu (Date.now()) agar unik, lalu upload
 *     (upsert: false = jangan menimpa file yang sudah ada).
 *  6. Ambil URL publik file tersebut.
 * Balasan: 200 { fileUrl, fileName, fileSize }; 400 / 401 / 403 / 500 { error }.
 * Keamanan: dua lapis — middleware.js menolak request ke /api/admin tanpa token JWT ber-role ADMIN,
 *   lalu requireAdmin() (lib/security.js) mengecek ulang role ADMIN langsung dari database
 *   (401 bila belum login, 403 bila bukan admin).
 */
export async function POST(req) {
  try {
    const auth = await requireAdmin();
    if (auth.error) return auth.error;

    const formData = await req.formData();
    const file = formData.get("file");

    if (!file) {
      return NextResponse.json({ error: "File dokumen wajib diunggah" }, { status: 400 });
    }

    if (file.type !== "application/pdf") {
      return NextResponse.json({ error: "File harus PDF" }, { status: 400 });
    }

    // Batas ukuran upload dokumen (cegah file raksasa menghabiskan memori/storage)
    const MAX_PDF_SIZE = 50 * 1024 * 1024; // 50 MB
    if (file.size > MAX_PDF_SIZE) {
      return NextResponse.json({ error: "Ukuran file maksimal 50MB" }, { status: 400 });
    }

    const supabase = await createAdminClient();
    const bucketName = "legal-documents";

    // Pastikan bucket ada
    // listBuckets = ambil daftar "folder utama" (bucket) di Supabase Storage
    const { data: buckets } = await supabase.storage.listBuckets();
    const bucketExists = buckets?.find((b) => b.name === bucketName);

    if (!bucketExists) {
      await supabase.storage.createBucket(bucketName, { public: true });
    }

    const buffer = Buffer.from(await file.arrayBuffer());

    // Validasi isi file benar-benar PDF (MIME type dari client bisa dipalsukan)
    // (spesifikasi PDF mengizinkan header "%PDF-" berada di 1024 byte pertama)
    if (!buffer.subarray(0, 1024).toString("latin1").includes("%PDF-")) {
      return NextResponse.json({ error: "File harus PDF" }, { status: 400 });
    }
    const safeFileName = file.name.replace(/[^a-zA-Z0-9.-]/g, "_");
    const uniqueFileName = `${Date.now()}_${safeFileName}`;

    const { data: uploadData, error: uploadError } = await supabase.storage
      .from(bucketName)
      .upload(uniqueFileName, buffer, {
        contentType: "application/pdf",
        upsert: false,
      });

    if (uploadError) {
      console.error("Supabase Upload Error:", uploadError);
      return NextResponse.json({ error: "Gagal upload dokumen" }, { status: 500 });
    }

    const { data: publicUrlData } = supabase.storage
      .from(bucketName)
      .getPublicUrl(uniqueFileName);

    return NextResponse.json(
      {
        fileUrl: publicUrlData.publicUrl,
        fileName: file.name,
        fileSize: file.size,
      },
      { status: 200 }
    );
  } catch (error) {
    console.error("Upload API Error:", error);
    return NextResponse.json({ error: "Gagal upload dokumen" }, { status: 500 });
  }
}
