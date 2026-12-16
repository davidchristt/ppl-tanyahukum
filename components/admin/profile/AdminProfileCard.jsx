"use client";
// AdminProfileCard.jsx — kartu "Foto Profil" admin di tab Profile popup pengaturan.
// Admin bisa memilih foto → memotong (crop) → mengunggah, atau menghapus foto profil.

import { useState } from "react";
import { uploadAvatar } from "@/lib/client/profile";
import ImageCropperModal from "@/components/shared/ImageCropperModal";
import ConfirmDeleteModal from "@/components/shared/ConfirmDeleteModal";

/**
 * [AdminProfileCard] — Menampilkan foto profil admin + tombol ganti (ikon kamera) dan "Hapus Foto".
 * Dipakai oleh: AdminProfileModal.jsx (tab "profile").
 * Props:
 *  - userData: data admin { id, avatarUrl, ... }.
 *  - updateLocalUser: fungsi dari AppShell untuk memperbarui data user di state + localStorage.
 * State:
 *  - uploading: true selama proses unggah/hapus foto (bingkai foto berkedip, tombol nonaktif).
 *  - cropImageUrl: gambar yang dipilih (format data URL) untuk dipotong; null = popup crop tertutup.
 *  - showDeleteModal: true = popup konfirmasi hapus foto tampil.
 * Alur:
 *  1. Pilih file → handleFileSelect (cek ukuran & format) → popup ImageCropperModal.
 *  2. Selesai crop → handleCropComplete → unggah ke server → perbarui avatarUrl lokal.
 *  3. "Hapus Foto" → ConfirmDeleteModal → handleDeleteAvatar.
 */
export default function AdminProfileCard({ userData, updateLocalUser }) {
  const [uploading, setUploading] = useState(false);
  const [cropImageUrl, setCropImageUrl] = useState(null);
  const [showDeleteModal, setShowDeleteModal] = useState(false);

  /**
   * [handleFileSelect] — Memeriksa file gambar yang dipilih lalu membuka popup crop.
   * Dipakai oleh: <input type="file"> (onChange) di kartu ini.
   * Alur:
   *  1. Ambil file pertama; jika batal memilih → berhenti.
   *  2. Tolak jika > 2 MB atau bukan JPG/PNG/WebP (pakai alert).
   *  3. FileReader membaca file menjadi data URL (teks base64) → simpan ke cropImageUrl.
   *  4. Kosongkan nilai input agar file yang sama bisa dipilih lagi nanti.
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

    // FileReader bekerja asinkron: onloadend dipanggil nanti setelah file selesai dibaca.
    const reader = new FileReader();
    reader.onloadend = () => { setCropImageUrl(reader.result); };
    reader.readAsDataURL(file);
    e.target.value = "";
  };

  /**
   * [handleCropComplete] — Mengunggah hasil crop sebagai foto profil baru.
   * Dipakai oleh: ImageCropperModal (prop onCropComplete).
   * Alur:
   *  1. Tutup popup crop, nyalakan uploading.
   *  2. Bungkus Blob hasil crop menjadi File "avatar.jpg".
   *  3. uploadAvatar(file) (lib/client/profile.js) → POST /api/profile/upload dengan body FormData
   *     berisi field "file". Balasan: { message, url, user: { id, name, email, avatarUrl, tier } }.
   *  4. Jika ada res.user → updateLocalUser({ avatarUrl }) supaya foto baru langsung tampil.
   *  5. finally: matikan uploading.
   */
  const handleCropComplete = async (croppedBlob) => {
    setCropImageUrl(null);
    setUploading(true);
    try {
      const file = new File([croppedBlob], "avatar.jpg", { type: "image/jpeg" });
      const res = await uploadAvatar(file);

      if (res && res.user) {
        updateLocalUser({ avatarUrl: res.user.avatarUrl });
      } else {
        alert("Gagal mengunggah foto ke Supabase.");
      }
    } catch (error) {
      console.error(error);
      alert(error.message || "Terjadi kesalahan sistem saat upload.");
    } finally {
      setUploading(false);
    }
  };

  /**
   * [handleDeleteAvatar] — Menghapus foto profil admin (diganti avatar bawaan).
   * Dipakai oleh: ConfirmDeleteModal (prop onConfirm) di kartu ini.
   * Alur:
   *  1. PATCH /api/admin/users/{userData.id} dengan body { avatarUrl: null }.
   *  2. Balasan sukses (200): objek user yang sudah diperbarui.
   *  3. Jika ok → updateLocalUser({ avatarUrl: null }); jika tidak → alert gagal.
   *  4. finally: matikan uploading dan tutup popup konfirmasi.
   */
  const handleDeleteAvatar = async () => {
    setUploading(true);
    try {
      const response = await fetch(`/api/admin/users/${userData.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", "Authorization": `Bearer ${userData.id}` },
        body: JSON.stringify({ avatarUrl: null }),
      });
      if (response.ok) {
        updateLocalUser({ avatarUrl: null });
      } else {
        alert("Gagal menghapus foto profil.");
      }
    } catch (error) {
      console.error(error);
      alert("Terjadi kesalahan sistem.");
    } finally {
      setUploading(false);
      setShowDeleteModal(false);
    }
  };

  return (
    <div className="flex items-center gap-6 p-6 bg-gray-50 dark:bg-slate-800/50 rounded-3xl border border-gray-100 dark:border-slate-700 transition-colors">
      <div className="relative group">
        <div className={`w-20 h-20 rounded-full border-4 transition-all duration-500 overflow-hidden flex items-center justify-center bg-white dark:bg-slate-800 shadow-inner transition-colors
          ${uploading ? "border-blue-400 animate-pulse" : "border-blue-100 dark:border-slate-700"}`}>

          {userData?.avatarUrl ? (
            <img src={userData.avatarUrl} className="w-full h-full object-cover" alt="Profile" />
          ) : (
            // PERUBAHAN: Pakai SVG lokal bos
            <img src="/icons/profile.svg" className="w-10 h-10 object-contain opacity-60 transition-all" alt="Default Profile" />
          )}
        </div>

        <label
          htmlFor="upload-avatar-admin-settings"
          className="absolute -bottom-1 -right-1 w-8 h-8 bg-white dark:bg-slate-900 shadow-md rounded-full flex items-center justify-center cursor-pointer border border-gray-100 dark:border-slate-700 hover:scale-110 transition-all text-blue-500"
        >
          <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"></path><circle cx="12" cy="13" r="4"></circle></svg>
        </label>

        <input type="file" accept="image/*" id="upload-avatar-admin-settings" className="hidden" onChange={handleFileSelect} disabled={uploading} />
      </div>

      <div>
        <h4 className="text-sm font-black text-gray-900 dark:text-white transition-colors">Foto Profil</h4>
        <div className="flex items-center gap-3 mt-1.5">
          <p className="text-[10px] text-gray-400 uppercase tracking-widest font-bold">Maksimal 2MB</p>
          {userData?.avatarUrl && (
            <button onClick={() => setShowDeleteModal(true)} disabled={uploading} className="text-[10px] text-red-500 uppercase tracking-widest font-bold hover:underline">
              Hapus Foto
            </button>
          )}
        </div>
      </div>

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