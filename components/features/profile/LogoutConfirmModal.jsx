"use client";
// File ini berisi LogoutConfirmModal: kotak konfirmasi "Keluar Akun?" yang muncul
// sebelum pengguna benar-benar logout. Komponen ini hanya tampilan; proses logout
// yang sebenarnya dikerjakan oleh fungsi onConfirm dari komponen induk.

import { useEffect } from "react";

/**
 * LogoutConfirmModal — pop-up konfirmasi sebelum keluar dari akun.
 * Dipakai oleh: components/features/profile/ProfileModal.jsx dan
 *   components/admin/profile/AdminProfileModal.jsx.
 * Props:
 *  - isOpen: true = pop-up tampil.
 *  - onClose: menutup pop-up tanpa logout (tombol "Batal", klik area luar, atau tombol Escape).
 *  - onConfirm: dijalankan saat tombol "Ya, Keluar" diklik (induk yang melakukan logout).
 * State: tidak ada.
 * Alur:
 *  1. Selama terbuka, pasang pendengar tombol Escape untuk menutup.
 *  2. Jika isOpen false, tidak menampilkan apa-apa.
 *  3. Tampilkan kotak dengan tombol "Ya, Keluar" dan "Batal".
 */
export default function LogoutConfirmModal({ isOpen, onClose, onConfirm }) {
  // Handle ESC key
  useEffect(() => {
    /**
     * handleEsc — menutup pop-up saat tombol Escape ditekan.
     * Dipakai oleh: event "keydown" pada window (dipasang di useEffect ini).
     * Alur:
     *  1. Jika tombol yang ditekan "Escape", panggil onClose.
     */
    const handleEsc = (e) => {
      if (e.key === "Escape") onClose();
    };
    if (isOpen) window.addEventListener("keydown", handleEsc);
    // Cleanup: lepas pendengar saat pop-up ditutup / komponen hilang supaya tidak dobel.
    return () => window.removeEventListener("keydown", handleEsc);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[12000] flex items-center justify-center bg-slate-900/20 backdrop-blur-md animate-in fade-in duration-300"
      onClick={onClose}
    >
      <div
        className="w-full max-w-sm mx-4 bg-white dark:bg-slate-900 rounded-[2.5rem] shadow-[0_32px_64px_-12px_rgba(0,0,0,0.3)] p-8 text-center transform transition-all animate-in zoom-in-95 duration-300 border border-transparent dark:border-slate-800"
        onClick={(e) => e.stopPropagation()}
      >
        {/* onClick={(e) => e.stopPropagation()} pada kotak ini mencegah klik di dalam kotak "merambat" ke latar luar, sehingga pop-up tidak ikut tertutup. */}
        {/* ICON */}
        <div className="w-16 h-16 bg-red-50 dark:bg-red-900/30 text-red-500 rounded-full flex items-center justify-center mx-auto mb-6">
          <svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"></path><polyline points="16 17 21 12 16 7"></polyline><line x1="21" y1="12" x2="9" y2="12"></line></svg>
        </div>

        <h3 className="text-2xl font-black text-gray-900 dark:text-white mb-2 tracking-tight">Keluar Akun?</h3>
        <p className="text-gray-500 dark:text-gray-400 text-sm leading-relaxed mb-8 font-medium">
          Anda akan mengakhiri sesi saat ini. Anda perlu masuk kembali untuk mengakses akun Anda.
        </p>

        <div className="flex flex-col gap-3">
          <button
            onClick={onConfirm}
            className="w-full py-4 bg-red-600 hover:bg-red-700 text-white font-bold rounded-2xl shadow-xl shadow-red-200 transition-all active:scale-[0.98] flex items-center justify-center gap-2"
          >
            <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"></path><polyline points="16 17 21 12 16 7"></polyline><line x1="21" y1="12" x2="9" y2="12"></line></svg>
            Ya, Keluar
          </button>
          <button
            onClick={onClose}
            className="w-full py-4 bg-gray-50 dark:bg-slate-800 hover:bg-gray-100 dark:hover:bg-slate-700 text-gray-500 dark:text-gray-400 font-bold rounded-2xl transition-all active:scale-[0.98]"
          >
            Batal
          </button>
        </div>
      </div>
    </div>
  );
}
