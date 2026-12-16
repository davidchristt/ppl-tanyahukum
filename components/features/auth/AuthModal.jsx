// File ini berisi AuthModal: jendela pop-up (modal) untuk masuk, daftar, dan lupa kata sandi.
// Modal ini hanya "wadah"; isi formulirnya diambil dari LoginForm, RegisterForm,
// dan ForgotPasswordForm, lalu ditukar-tukar sesuai state `mode`.
import { useState, useEffect } from "react";
import { createPortal } from "react-dom";
import LoginForm from "./LoginForm";
import RegisterForm from "./RegisterForm";
import ForgotPasswordForm from "./ForgotPasswordForm";

/**
 * AuthModal — menampilkan pop-up autentikasi (login / daftar / lupa sandi) di atas halaman.
 * Dipakai oleh: components/layout/AppShell.jsx (dibuka saat AppShell menerima event "open-auth").
 * Props:
 *  - isOpen: true = modal tampil, false = modal disembunyikan.
 *  - onClose: fungsi dari induk untuk menutup modal.
 *  - initialMode: formulir yang dibuka pertama kali ("login", "register", atau "forgot-password"). Default "login".
 *  - onLoginSuccess: fungsi yang dipanggil dengan data user setelah login berhasil (AppShell memakainya untuk menyimpan user).
 * State:
 *  - mode: formulir mana yang sedang tampil ("login" | "register" | "forgot-password").
 *  - mounted: true setelah komponen tampil di browser; dipakai agar createPortal tidak jalan sebelum `document` tersedia.
 * Alur:
 *  1. Saat pertama tampil, tandai mounted = true.
 *  2. Setiap kali modal dibuka, kembalikan mode ke initialMode dan kunci scroll halaman di belakangnya.
 *  3. Selama modal terbuka, tombol Escape dan klik di area gelap (backdrop) akan menutup modal.
 *  4. Render modal langsung ke <body> memakai createPortal, lalu tampilkan formulir sesuai `mode`.
 */
export default function AuthModal({ isOpen, onClose, initialMode = "login", onLoginSuccess }) {
  const [mode, setMode] = useState(initialMode);
  const [mounted, setMounted] = useState(false);

  // Array dependensi kosong [] = efek ini hanya jalan sekali saat komponen pertama kali muncul.
  // Fungsi yang di-return (cleanup) jalan saat komponen dihapus dari layar.
  useEffect(() => {
    setMounted(true);
    return () => setMounted(false);
  }, []);

  // Jalan ulang setiap isOpen atau initialMode berubah.
  useEffect(() => {
    if (isOpen) {
      // Reset ke formulir awal dan matikan scroll halaman di belakang modal.
      setMode(initialMode);
      document.body.style.overflow = "hidden";
    } else {
      // Modal ditutup: kembalikan scroll halaman seperti semula.
      document.body.style.overflow = "unset";
    }
  }, [isOpen, initialMode]);

  // Pasang "pendengar" tombol keyboard di seluruh jendela selama modal terbuka.
  useEffect(() => {
    /**
     * handleEsc — menutup modal ketika tombol Escape ditekan.
     * Dipakai oleh: event "keydown" pada window (dipasang di useEffect ini).
     * Alur:
     *  1. Cek apakah tombol yang ditekan adalah "Escape".
     *  2. Jika ya, panggil onClose dari induk.
     */
    const handleEsc = (e) => {
      if (e.key === "Escape") onClose();
    };
    if (isOpen) {
      window.addEventListener("keydown", handleEsc);
    }
    // Cleanup: lepas pendengar agar tidak menumpuk setiap kali efek jalan ulang.
    return () => window.removeEventListener("keydown", handleEsc);
  }, [isOpen, onClose]);

  // Jika modal tertutup atau belum siap di browser, jangan tampilkan apa pun.
  if (!isOpen || !mounted) return null;

  /**
   * handleBackdropClick — menutup modal saat pengguna mengklik area gelap di luar kotak modal.
   * Dipakai oleh: onClick pada <div> backdrop paling luar di bawah.
   * Alur:
   *  1. Bandingkan elemen yang diklik (e.target) dengan elemen pemilik handler (e.currentTarget).
   *  2. Jika sama, berarti yang diklik backdrop-nya sendiri (bukan isi modal), maka tutup modal.
   * Catatan: tanpa pengecekan ini, klik di dalam formulir juga akan ikut menutup modal.
   */
  const handleBackdropClick = (e) => {
    if (e.target === e.currentTarget) {
      onClose();
    }
  };

  // createPortal(elemen, document.body) = gambar modal langsung di dalam <body>,
  // bukan di dalam komponen induk, supaya selalu tampil di lapisan paling atas.
  return createPortal(
    <div
      className="fixed inset-0 z-[9999] flex items-center justify-center bg-slate-900/20 backdrop-blur-md transition-all duration-500 animate-in fade-in"
      onClick={handleBackdropClick}
    >
      <div className="relative w-full max-w-md mx-4 transform transition-all duration-500 animate-fade-up">
        {/* Modal Container */}
        <div className="bg-white dark:bg-slate-900 rounded-3xl shadow-[0_32px_64px_-12px_rgba(0,0,0,0.3)] overflow-hidden border border-white/20 dark:border-slate-800 transition-colors">
          {/* Close Button */}
          <button
            onClick={onClose}
            className="absolute top-6 right-6 z-10 text-gray-400 dark:text-gray-500 hover:text-gray-600 dark:hover:text-white transition-colors p-2 rounded-full hover:bg-gray-100 dark:hover:bg-slate-800"
          >
            <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <line x1="18" y1="6" x2="6" y2="18"></line>
              <line x1="6" y1="6" x2="18" y2="18"></line>
            </svg>
          </button>

          <div className="p-8 md:p-10">
            {/* Hanya satu formulir yang tampil, tergantung nilai `mode`. Tombol "pindah" di tiap formulir memanggil setMode. */}
            {mode === "login" && (
              <LoginForm
                onClose={onClose}
                onSwitchToRegister={() => setMode("register")}
                onSwitchToForgotPassword={() => setMode("forgot-password")}
                onLoginSuccess={onLoginSuccess}
                isModal={true}
              />
            )}
            {mode === "register" && (
              <RegisterForm
                onClose={onClose}
                onSwitchToLogin={() => setMode("login")}
                isModal={true}
              />
            )}
            {mode === "forgot-password" && (
              <ForgotPasswordForm
                onSwitchToLogin={() => setMode("login")}
              />
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
