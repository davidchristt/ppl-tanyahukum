"use client";
// AdminProfileForm.jsx — form di popup pengaturan admin. Satu komponen, dua tampilan:
//  - activeTab "profile"  → form nama & email.
//  - activeTab "keamanan" → form ganti kata sandi (+ popup konfirmasi).
// Keduanya mengirim PATCH ke /api/admin/users/{id}.

import { useState, useEffect } from "react";

/**
 * [AdminProfileForm] — Form ubah profil atau kata sandi admin, tergantung activeTab.
 * Dipakai oleh: AdminProfileModal.jsx (tab "profile" dan tab "keamanan").
 * Props:
 *  - activeTab: "profile" atau "keamanan" — menentukan form mana yang ditampilkan.
 *  - userData: data admin { id, nama/name, email, role, ... }.
 *  - updateLocalUser: fungsi dari AppShell untuk memperbarui data user di state + localStorage.
 * State:
 *  - formData: isi form profil { nama, email }.
 *  - securityForm: isi form sandi { currentPassword, newPassword, confirmPassword }.
 *  - showCurrent / showNew / showConfirm: true = sandi di kolom itu ditampilkan sebagai teks biasa.
 *  - errors: pesan error validasi ({ nama, email } untuk profil, { security } untuk sandi).
 *  - isSaving: true selama request ke server berjalan (tombol nonaktif + spinner).
 *  - toast: notifikasi kecil { message, type: "success"|"error" } atau null.
 *  - showConfirmModal: true = popup "Konfirmasi Ubah Password" tampil.
 * Alur:
 *  1. Setiap userData/activeTab berubah → isi ulang form profil, kosongkan form sandi & error.
 *  2. Tab profil: handleSaveProfile (validasi → PATCH → updateLocalUser → toast).
 *  3. Tab keamanan: handleInitialSecuritySubmit (validasi) → popup konfirmasi → handleConfirmedSecuritySave.
 */
export default function AdminProfileForm({ activeTab, userData, updateLocalUser }) {
  const [formData, setFormData] = useState({ nama: "", email: "" });

  const [securityForm, setSecurityForm] = useState({
    currentPassword: "",
    newPassword: "",
    confirmPassword: "",
  });

  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);

  const [errors, setErrors] = useState({});
  const [isSaving, setIsSaving] = useState(false);
  const [toast, setToast] = useState(null);
  const [showConfirmModal, setShowConfirmModal] = useState(false);

  // Sinkronkan isi form dengan data terbaru. Dijalankan ulang bila userData atau activeTab berubah
  // (lihat array dependensi), misalnya setelah profil disimpan atau admin pindah tab.
  useEffect(() => {
    setFormData({
      nama: userData.nama || userData.name || "",
      email: userData.email || "",
    });
    setSecurityForm({ currentPassword: "", newPassword: "", confirmPassword: "" });
    setErrors({});
  }, [userData, activeTab]);

  /**
   * [showToast] — Menampilkan notifikasi kecil di atas form selama 3 detik.
   * Dipakai oleh: handleSaveProfile dan handleConfirmedSecuritySave (file ini).
   * Alur:
   *  1. Simpan { message, type } ke state toast (hijau = success, merah = error).
   *  2. Setelah 3000 ms, toast dikosongkan lagi (null).
   */
  const showToast = (message, type = "success") => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 3000);
  };

  /**
   * [handleSaveProfile] — Memvalidasi lalu menyimpan nama & email admin ke server.
   * Dipakai oleh: tombol "Simpan Perubahan" di tab profil.
   * Alur:
   *  1. Validasi: nama tidak kosong, email tidak kosong dan formatnya cocok dengan pola regex.
   *  2. PATCH /api/admin/users/{userData.id} dengan body { name, email, role }.
   *     (role ikut dikirim agar tidak berubah; server menolak admin menurunkan role-nya sendiri.)
   *  3. Balasan sukses (200): objek user terbaru. Error: { error } dengan status 400/404/409.
   *  4. Jika ok → updateLocalUser (nama & email) + toast sukses; jika gagal → toast error.
   */
  const handleSaveProfile = async () => {
    const newErrors = {};

    if (!formData.nama.trim()) newErrors.nama = "Nama tidak boleh kosong!";
    // Regex sederhana: "teks@teks.teks" tanpa spasi.
    const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!formData.email.trim()) newErrors.email = "Email tidak boleh kosong!";
    else if (!emailPattern.test(formData.email)) newErrors.email = "Format email tidak valid!";

    if (Object.keys(newErrors).length > 0) {
      setErrors(newErrors);
      return;
    }

    setErrors({});
    setIsSaving(true);

    try {
      const payload = {
        name: formData.nama,
        email: formData.email,
        role: userData.role
      };

      const response = await fetch(`/api/admin/users/${userData.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", "Authorization": `Bearer ${userData.id}` },
        body: JSON.stringify(payload),
      });

      if (response.ok) {
        updateLocalUser({ nama: formData.nama, name: formData.nama, email: formData.email });
        showToast("Informasi profil berhasil disimpan!");
      } else {
        showToast("Gagal! Email mungkin sudah dipakai.", "error");
      }
    } catch (error) {
      showToast("Terjadi kesalahan pada server.", "error");
    } finally {
      setIsSaving(false);
    }
  };

  /**
   * [handleInitialSecuritySubmit] — Langkah 1 ganti sandi: validasi isian lalu buka popup konfirmasi.
   * Dipakai oleh: tombol "Ubah Kata Sandi" di tab keamanan.
   * Alur:
   *  1. Semua kolom wajib diisi.
   *  2. Sandi baru minimal 8 karakter.
   *  3. Sandi baru harus sama dengan konfirmasi.
   *  4. Jika lolos → showConfirmModal = true (belum mengirim apa pun ke server).
   */
  const handleInitialSecuritySubmit = () => {
    setErrors({});
    if (!securityForm.currentPassword || !securityForm.newPassword || !securityForm.confirmPassword) {
      setErrors({ security: "Semua field sandi wajib diisi!" });
      return;
    }
    if (securityForm.newPassword.length < 8) {
      setErrors({ security: "Sandi baru minimal 8 karakter!" });
      return;
    }
    if (securityForm.newPassword !== securityForm.confirmPassword) {
      setErrors({ security: "Konfirmasi sandi tidak cocok!" });
      return;
    }
    setShowConfirmModal(true);
  };

  /**
   * [handleConfirmedSecuritySave] — Langkah 2 ganti sandi: kirim ke server setelah admin klik "Ya, Ubah".
   * Dipakai oleh: tombol "Ya, Ubah" di popup konfirmasi (file ini).
   * Alur:
   *  1. Tutup popup konfirmasi, nyalakan isSaving.
   *  2. PATCH /api/admin/users/{userData.id} dengan body { role, currentPassword, password }.
   *  3. Jika ok → toast sukses + kosongkan form; jika gagal → tampilkan pesan "error" dari server.
   * Catatan PENTING: route PATCH /api/admin/users/[id] saat ini hanya menyimpan field
   *  role, tier, promptLimit, email, name, dan avatarUrl. Field currentPassword dan password
   *  TIDAK dibaca di sana, sehingga server membalas 200 (toast "berhasil") padahal kata sandi
   *  kemungkinan besar tidak berubah. Perlu dicek/diperbaiki di sisi API.
   */
  const handleConfirmedSecuritySave = async () => {
    setShowConfirmModal(false);
    setIsSaving(true);

    try {
      const payload = {
        role: userData.role,
        currentPassword: securityForm.currentPassword,
        password: securityForm.newPassword
      };

      const response = await fetch(`/api/admin/users/${userData.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", "Authorization": `Bearer ${userData.id}` },
        body: JSON.stringify(payload),
      });

      if (response.ok) {
        showToast("Kata sandi berhasil diubah!");
        setSecurityForm({ currentPassword: "", newPassword: "", confirmPassword: "" });
      } else {
        const errorData = await response.json();
        showToast(errorData.error || "Gagal! Pastikan sandi lama benar.", "error");
      }
    } catch (error) {
      showToast("Terjadi kesalahan pada server.", "error");
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <>
      <div className="space-y-6 relative">
        {toast && (
          <div className="absolute -top-12 left-0 z-10 px-4 py-2 rounded-lg shadow-lg text-sm font-bold text-white transition-all animate-in fade-in" style={{ backgroundColor: toast.type === 'error' ? '#ef4444' : '#22c55e' }}>
            {toast.message}
          </div>
        )}

        {/* ======================= TAB PROFILE ======================= */}
        {/* Saat mengetik, error untuk kolom itu dihapus agar pesan merah hilang. */}
        {activeTab === "profile" && (
          <>
            <div className="space-y-2">
              <label className="text-xs font-black text-gray-400 dark:text-gray-500 uppercase tracking-widest transition-colors">Nama Lengkap</label>
              <input 
                type="text" 
                value={formData.nama} 
                onChange={(e) => { setFormData({ ...formData, nama: e.target.value }); if (errors.nama) setErrors({ ...errors, nama: null }); }} 
                className="w-full px-5 py-4 bg-gray-50 dark:bg-slate-800 border border-gray-100 dark:border-slate-700 rounded-2xl outline-none focus:ring-4 focus:ring-blue-500/10 focus:border-blue-500 transition-all font-medium text-gray-900 dark:text-white" 
              />
              {errors.nama && <p className="text-xs font-bold text-red-500 animate-shake">{errors.nama}</p>}
            </div>

            <div className="space-y-2">
              <label className="text-xs font-black text-gray-400 dark:text-gray-500 uppercase tracking-widest transition-colors">Alamat Email</label>
              <input 
                type="email" 
                value={formData.email} 
                onChange={(e) => { setFormData({ ...formData, email: e.target.value }); if (errors.email) setErrors({ ...errors, email: null }); }} 
                className="w-full px-5 py-4 bg-gray-50 dark:bg-slate-800 border border-gray-100 dark:border-slate-700 rounded-2xl outline-none focus:ring-4 focus:ring-blue-500/10 focus:border-blue-500 transition-all font-medium text-gray-900 dark:text-white" 
              />
              {errors.email && <p className="text-xs font-bold text-red-500 animate-shake">{errors.email}</p>}
            </div>

            <button 
              onClick={handleSaveProfile} 
              disabled={isSaving} 
              className="px-8 py-4 bg-black dark:bg-white text-white dark:text-slate-900 rounded-2xl font-bold hover:opacity-80 transition-all active:scale-[0.98] disabled:opacity-30 flex items-center justify-center min-w-[200px]"
            >
              {isSaving ? <div className="w-5 h-5 border-2 border-white/30 dark:border-slate-900/30 border-t-white dark:border-t-slate-900 rounded-full animate-spin"></div> : "Simpan Perubahan"}
            </button>
          </>
        )}

        {/* ======================= TAB KEAMANAN ======================= */}
        {/* Tombol ikon mata membalik showCurrent/showNew/showConfirm → type input berganti "text"/"password". */}
        {activeTab === "keamanan" && (
          <>
            <div className="space-y-2">
              <label className="text-xs font-black text-gray-400 dark:text-gray-500 uppercase tracking-widest transition-colors">Kata Sandi Saat Ini</label>
              <div className="relative">
                <input 
                  type={showCurrent ? "text" : "password"} 
                  value={securityForm.currentPassword} 
                  onChange={(e) => { setSecurityForm({ ...securityForm, currentPassword: e.target.value }); setErrors({}); }} 
                  className="w-full px-5 py-4 bg-gray-50 dark:bg-slate-800 border border-gray-100 dark:border-slate-700 rounded-2xl outline-none focus:ring-4 focus:ring-black/5 dark:focus:ring-white/5 focus:border-black dark:focus:border-white transition-all font-medium pr-12 text-gray-900 dark:text-white" 
                  placeholder="••••••••" 
                />
                <button type="button" onClick={() => setShowCurrent(!showCurrent)} className="absolute right-4 top-1/2 -translate-y-1/2">
                  <img src={showCurrent ? "/icons/mataPW.svg" : "/icons/mataKetutup.svg"} alt="toggle" className="w-5 h-5 opacity-50 hover:opacity-100 transition-all" />
                </button>
              </div>
            </div>

            <div className="space-y-2">
              <label className="text-xs font-black text-gray-400 dark:text-gray-500 uppercase tracking-widest transition-colors">Kata Sandi Baru</label>
              <div className="relative">
                <input 
                  type={showNew ? "text" : "password"} 
                  value={securityForm.newPassword} 
                  onChange={(e) => { setSecurityForm({ ...securityForm, newPassword: e.target.value }); setErrors({}); }} 
                  className="w-full px-5 py-4 bg-gray-50 dark:bg-slate-800 border border-gray-100 dark:border-slate-700 rounded-2xl outline-none focus:ring-4 focus:ring-black/5 dark:focus:ring-white/5 focus:border-black dark:focus:border-white transition-all font-medium pr-12 text-gray-900 dark:text-white" 
                  placeholder="••••••••" 
                />
                <button type="button" onClick={() => setShowNew(!showNew)} className="absolute right-4 top-1/2 -translate-y-1/2">
                  <img src={showNew ? "/icons/mataPW.svg" : "/icons/mataKetutup.svg"} alt="toggle" className="w-5 h-5 opacity-50 hover:opacity-100 transition-all" />
                </button>
              </div>
            </div>

            <div className="space-y-2">
              <label className="text-xs font-black text-gray-400 dark:text-gray-500 uppercase tracking-widest transition-colors">Konfirmasi Kata Sandi Baru</label>
              <div className="relative">
                <input 
                  type={showConfirm ? "text" : "password"} 
                  value={securityForm.confirmPassword} 
                  onChange={(e) => { setSecurityForm({ ...securityForm, confirmPassword: e.target.value }); setErrors({}); }} 
                  className="w-full px-5 py-4 bg-gray-50 dark:bg-slate-800 border border-gray-100 dark:border-slate-700 rounded-2xl outline-none focus:ring-4 focus:ring-black/5 dark:focus:ring-white/5 focus:border-black dark:focus:border-white transition-all font-medium pr-12 text-gray-900 dark:text-white" 
                  placeholder="••••••••" 
                />
                <button type="button" onClick={() => setShowConfirm(!showConfirm)} className="absolute right-4 top-1/2 -translate-y-1/2">
                  <img src={showConfirm ? "/icons/mataPW.svg" : "/icons/mataKetutup.svg"} alt="toggle" className="w-5 h-5 opacity-50 hover:opacity-100 transition-all" />
                </button>
              </div>
            </div>

            {errors.security && <p className="text-xs font-bold text-red-500 animate-shake">{errors.security}</p>}

            <button 
              onClick={handleInitialSecuritySubmit} 
              disabled={isSaving} 
              className="px-8 py-4 bg-black dark:bg-white text-white dark:text-slate-900 rounded-2xl font-bold hover:opacity-80 transition-all active:scale-[0.98] shadow-lg shadow-black/5 dark:shadow-white/5 disabled:opacity-30 flex items-center justify-center min-w-[200px]"
            >
              {isSaving ? <div className="w-5 h-5 border-2 border-white/30 dark:border-slate-900/30 border-t-white dark:border-t-slate-900 rounded-full animate-spin"></div> : "Ubah Kata Sandi"}
            </button>
          </>
        )}
      </div>

      {/* ======================= MODAL KONFIRMASI ======================= */}
      {showConfirmModal && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/40 backdrop-blur-sm animate-in fade-in duration-300" onClick={() => setShowConfirmModal(false)} />
          <div className="relative bg-white dark:bg-slate-900 rounded-[2rem] p-8 max-w-sm w-full shadow-2xl animate-in zoom-in-95 duration-300 transition-colors">
            <h3 className="text-xl font-black text-gray-900 dark:text-white mb-2 transition-colors">Konfirmasi Ubah Password</h3>
            <p className="text-gray-500 dark:text-gray-400 text-sm leading-relaxed mb-8 transition-colors">
              Apakah Anda yakin ingin mengubah kata sandi? Anda perlu masuk kembali jika sesi berakhir.
            </p>
            <div className="flex gap-3">
              <button onClick={() => setShowConfirmModal(false)} className="flex-1 px-4 py-3 bg-gray-100 dark:bg-slate-800 text-gray-500 dark:text-gray-400 rounded-xl font-bold hover:bg-gray-200 dark:hover:bg-slate-700 transition-all">Batal</button>
              <button onClick={handleConfirmedSecuritySave} className="flex-1 px-4 py-3 bg-black dark:bg-white text-white dark:text-slate-900 rounded-xl font-bold hover:opacity-80 transition-all shadow-lg shadow-black/10">Ya, Ubah</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}