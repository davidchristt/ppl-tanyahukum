"use client";
// File ini berisi ProfileCard: kartu kecil berisi foto profil pengguna beserta
// tombol ganti foto (pilih file → potong/crop → unggah) dan tombol hapus foto.

import { useState } from "react";
import { uploadAvatar, updateProfile } from "@/lib/client/profile";
import ImageCropperModal from "@/components/shared/ImageCropperModal";
import ConfirmDeleteModal from "@/components/shared/ConfirmDeleteModal";

/**
 * ProfileCard — menampilkan dan mengelola foto profil (avatar) pengguna.
 * Dipakai oleh: components/features/profile/ProfileModal.jsx (tab profil) dan
 *   app/profile/page.js (dirender tanpa prop `user`, sehingga di sana kartu ini tidak tampil).
 * Props:
 *  - user: objek data pengguna (minimal berisi avatarUrl). Jika kosong, komponen tidak menampilkan apa-apa.
 *  - onChange: fungsi opsional yang dipanggil setelah foto berhasil diubah/dihapus (induk biasanya memuat ulang profil).
 * State:
 *  - uploading: true selama proses unggah/hapus foto (bingkai berkedip, tombol dinonaktifkan).
 *  - previewUrl: alamat gambar pratinjau sementara (di kode saat ini hanya pernah di-reset ke null).
 *  - cropImageUrl: gambar yang baru dipilih (format data URL) untuk dipotong; jika terisi, ImageCropperModal muncul.
 *  - showDeleteModal: true = pop-up konfirmasi hapus foto tampil.
 * Alur:
 *  1. Pengguna klik ikon kamera → memilih file → handleFileSelect memeriksa ukuran & jenis file.
 *  2. File dibaca menjadi data URL lalu ImageCropperModal dibuka.
 *  3. Setelah dipotong, handleCropComplete mengunggah hasilnya ke server.
 *  4. "Hapus Foto" → konfirmasi → handleDeleteAvatar mengosongkan avatarUrl di server.
 *  5. Setiap perubahan disalin ke localStorage dan diumumkan lewat event "auth-change".
 */
export default function ProfileCard({ user, onChange }) {
  const [uploading, setUploading] = useState(false);
  const [previewUrl, setPreviewUrl] = useState(null);
  const [cropImageUrl, setCropImageUrl] = useState(null);
  const [showDeleteModal, setShowDeleteModal] = useState(false);

  // Tanpa data user tidak ada yang bisa ditampilkan. (Semua useState harus dipanggil sebelum return ini.)
  if (!user) return null;

  /**
   * handleFileSelect — memeriksa file gambar yang dipilih lalu membuka alat potong (crop).
   * Dipakai oleh: <input type="file" id="upload-avatar-settings"> (onChange).
   * Alur:
   *  1. Ambil file pertama yang dipilih; jika tidak ada, berhenti.
   *  2. Tolak file lebih dari 2MB atau yang bukan JPG/PNG/WebP (tampilkan alert).
   *  3. Baca file dengan FileReader menjadi data URL, lalu simpan ke cropImageUrl (membuka ImageCropperModal).
   *  4. Kosongkan nilai input agar memilih file yang sama lagi tetap memicu onChange.
   */
  const handleFileSelect = async (e) => {
    const file = e.target.files[0];
    if (!file) return;

    // VALIDASI CLIENT SIDE
    const MAX_SIZE = 2 * 1024 * 1024;
    if (file.size > MAX_SIZE) {
      alert("Ukuran file terlalu besar. Maksimal 2MB.");
      return;
    }

    const ALLOWED_TYPES = ["image/jpeg", "image/png", "image/webp"];
    if (!ALLOWED_TYPES.includes(file.type)) {
      alert("Format file tidak didukung. Gunakan JPG, PNG, atau WebP.");
      return;
    }

    // FileReader membaca isi file di browser. Saat selesai (onloadend), hasilnya
    // (reader.result) berupa teks "data:image/...;base64,..." yang bisa dipakai sebagai src gambar.
    const reader = new FileReader();
    reader.onloadend = () => { setCropImageUrl(reader.result); };
    reader.readAsDataURL(file);
    e.target.value = ""; // Reset input
  };

  /**
   * handleCropComplete — mengunggah foto yang sudah dipotong ke server.
   * Dipakai oleh: ImageCropperModal (prop onCropComplete) setelah pengguna selesai memotong gambar.
   * API: uploadAvatar → POST /api/profile/upload, body FormData { file },
   *   balasan { message: "Upload berhasil", url, user } (user berisi avatarUrl baru).
   * Alur:
   *  1. Tutup alat potong dan nyalakan uploading.
   *  2. Ubah potongan gambar (Blob) menjadi File bernama "avatar.jpg".
   *  3. Unggah ke server.
   *  4. Jika balasan berisi user, perbarui avatarUrl di localStorage, kirim event "auth-change", panggil onChange.
   *  5. Jika gagal, tampilkan alert. uploading dimatikan di finally.
   */
  const handleCropComplete = async (croppedBlob) => {
    setCropImageUrl(null);
    setUploading(true);

    try {
      const file = new File([croppedBlob], "avatar.jpg", { type: "image/jpeg" });
      const res = await uploadAvatar(file);
      if (res && res.user) {
        // Ambil data user lama dari localStorage (atau objek kosong bila belum ada),
        // lalu salin semuanya (...stored) dan timpa avatarUrl saja.
        const stored = JSON.parse(localStorage.getItem("user") || "{}");
        const updatedUser = { ...stored, avatarUrl: res.user.avatarUrl };
        localStorage.setItem("user", JSON.stringify(updatedUser));
        window.dispatchEvent(new Event("auth-change"));
        setPreviewUrl(null); 
        if (onChange) onChange();
      }
    } catch (err) {
      console.error(err);
      alert(err.message || "Gagal upload");
    } finally {
      setUploading(false);
    }
  };

  /**
   * handleDeleteAvatar — menghapus foto profil (kembali ke ikon default).
   * Dipakai oleh: ConfirmDeleteModal (prop onConfirm) setelah pengguna menyetujui penghapusan.
   * API: updateProfile → PATCH /api/profile, body { avatarUrl: null },
   *   balasan { message: "Profil berhasil diperbarui", user }.
   * Alur:
   *  1. Nyalakan uploading.
   *  2. Minta server mengosongkan avatarUrl.
   *  3. Set avatarUrl = null di localStorage, kirim event "auth-change", panggil onChange.
   *  4. Jika gagal, tampilkan alert. Di finally: matikan uploading dan tutup pop-up konfirmasi.
   */
  const handleDeleteAvatar = async () => {
    setUploading(true);
    try {
      await updateProfile({ avatarUrl: null });
      const stored = JSON.parse(localStorage.getItem("user") || "{}");
      const updatedUser = { ...stored, avatarUrl: null };
      localStorage.setItem("user", JSON.stringify(updatedUser));
      window.dispatchEvent(new Event("auth-change"));
      setPreviewUrl(null);
      if (onChange) onChange();
    } catch (err) {
      console.error(err);
      alert("Gagal menghapus foto profil");
    } finally {
      setUploading(false);
      setShowDeleteModal(false);
    }
  };

  // Gambar yang ditampilkan: pratinjau (jika ada) atau foto tersimpan milik user. Jika keduanya kosong → ikon default.
  const displayAvatar = previewUrl || user.avatarUrl;

  return (
    <div className="flex items-center gap-6 p-6 bg-gray-50 dark:bg-slate-800/50 rounded-3xl border border-gray-100 dark:border-slate-700 transition-colors">
      <div className="relative group">
        <div className={`w-20 h-20 rounded-full border-4 transition-all duration-500 overflow-hidden flex items-center justify-center bg-white dark:bg-slate-800 shadow-inner
          ${uploading ? "border-blue-400 animate-pulse" : "border-blue-100 dark:border-slate-700"}`}>
          
          {displayAvatar ? (
            <img src={displayAvatar} className="w-full h-full object-cover" alt="Profile" />
          ) : (
            <div className="text-blue-200">
              <svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path><circle cx="12" cy="7" r="4"></circle></svg>
            </div>
          )}
        </div>

        <label
          htmlFor="upload-avatar-settings"
          className="absolute -bottom-1 -right-1 w-8 h-8 bg-white dark:bg-slate-700 shadow-md rounded-full flex items-center justify-center cursor-pointer border border-gray-100 dark:border-slate-600 hover:scale-110 transition-all text-blue-500 dark:text-blue-400"
        >
          <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"></path><circle cx="12" cy="13" r="4"></circle></svg>
        </label>

        {/* Input file disembunyikan (className="hidden"); <label htmlFor="upload-avatar-settings"> di atas yang membukanya saat diklik. */}
        <input type="file" accept="image/*" id="upload-avatar-settings" className="hidden" onChange={handleFileSelect} disabled={uploading} />
      </div>

      <div>
        <h4 className="text-sm font-black text-gray-900 dark:text-white transition-colors">Foto Profil</h4>
        <div className="flex items-center gap-3 mt-1.5">
          <p className="text-[10px] text-gray-400 dark:text-gray-500 uppercase tracking-widest font-bold">Maksimal 2MB</p>
          {displayAvatar && (
            <button onClick={() => setShowDeleteModal(true)} disabled={uploading} className="text-[10px] text-red-500 dark:text-red-400 uppercase tracking-widest font-bold hover:underline">
              Hapus Foto
            </button>
          )}
        </div>
      </div>

      {/* Alat potong gambar hanya muncul jika ada gambar yang baru dipilih. */}
      {cropImageUrl && (
        <ImageCropperModal
          imageUrl={cropImageUrl}
          onClose={() => setCropImageUrl(null)}
          onCropComplete={handleCropComplete}
        />
      )}

      <ConfirmDeleteModal
        isOpen={showDeleteModal}
        onClose={() => setShowDeleteModal(false)}
        onConfirm={handleDeleteAvatar}
        isProcessing={uploading}
        title="Hapus Foto Profil?"
        message="Anda yakin ingin menghapus foto profil? Foto akan diganti dengan avatar default."
      />
    </div>
  );
}