"use client";
// File ini berisi ForgotPasswordForm: formulir "Lupa Password?" yang meminta server
// mengirim link reset kata sandi ke email pengguna. Setelah terkirim, tombol dikunci
// selama 30 detik (hitung mundur) agar pengguna tidak mengirim berkali-kali.

import { useState, useEffect } from "react";
import { requestPasswordReset } from "@/lib/client/auth";

/**
 * ForgotPasswordForm — formulir untuk meminta link reset kata sandi lewat email.
 * Dipakai oleh: components/features/auth/AuthModal.jsx (saat mode === "forgot-password").
 * Props:
 *  - onSwitchToLogin: kembali ke formulir login (tombol "Kembali ke Masuk").
 * State:
 *  - email: isi kolom email.
 *  - loading: true selama menunggu balasan server.
 *  - message: pesan sukses berwarna hijau ("" = belum ada).
 *  - error: pesan kesalahan berwarna merah ("" = tidak ada).
 *  - countdown: sisa detik sebelum boleh mengirim ulang (0 = boleh kirim).
 * Alur:
 *  1. Pengguna mengisi email lalu klik tombol → handleSubmit.
 *  2. Email dicek (wajib & formatnya benar), lalu dikirim ke server.
 *  3. Jika sukses, tampilkan pesan hijau dan mulai hitung mundur 30 detik.
 *  4. Selama hitung mundur, kolom email dan tombol dinonaktifkan.
 */
export default function ForgotPasswordForm({ onSwitchToLogin }) {
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [countdown, setCountdown] = useState(0);

  // Timer logic
  // Efek ini jalan ulang setiap kali `countdown` berubah. Selama masih > 0,
  // pasang timer yang mengurangi countdown 1 angka setiap 1000 ms (1 detik).
  useEffect(() => {
    let timer;
    if (countdown > 0) {
      timer = setInterval(() => {
        // prev => prev - 1 : ambil nilai terbaru countdown lalu kurangi 1 (lebih aman daripada countdown - 1).
        setCountdown((prev) => prev - 1);
      }, 1000);
    }
    // Cleanup: hentikan timer lama sebelum efek jalan lagi / komponen ditutup, agar timer tidak menumpuk.
    return () => clearInterval(timer);
  }, [countdown]);

  /**
   * handleSubmit — memvalidasi email lalu meminta server mengirim link reset kata sandi.
   * Dipakai oleh: tombol "Kirim Link Reset" (onClick).
   * API: requestPasswordReset → POST /api/auth/forgot-password, body { email },
   *   balasan { message } (pesan umum yang sama walau email tidak terdaftar; saat development
   *   juga ada `resetUrl`). Gagal → { error }.
   * Alur:
   *  1. Cegah perilaku bawaan form (reload halaman) bila ada event.
   *  2. Cek email wajib diisi dan formatnya benar; jika tidak, tampilkan error lalu berhenti.
   *  3. Nyalakan loading, kosongkan pesan lama, kirim permintaan.
   *  4. Sukses → tampilkan pesan dari server dan mulai hitung mundur 30 detik.
   *  5. Gagal → tampilkan error. Loading dimatikan di finally.
   * Catatan: server sengaja membalas pesan yang sama untuk email terdaftar maupun tidak,
   *   supaya orang lain tidak bisa menebak email siapa saja yang punya akun.
   */
  const handleSubmit = async (e) => {
    if (e) e.preventDefault();
    
    if (!email) {
      setError("Email wajib diisi");
      return;
    }

    // Basic email validation
    // Regex ini artinya: ada teks tanpa spasi, lalu "@", lalu teks, lalu ".", lalu teks (mis. nama@email.com).
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) {
      setError("Format email tidak valid");
      return;
    }

    setLoading(true);
    setError("");
    setMessage("");

    try {
      const data = await requestPasswordReset({ email });
      setMessage(data.message || "Link reset password telah dikirim ke email Anda.");
      
      // Start cooldown on success
      setCountdown(30);
    } catch (err) {
      setError(err.message || "Terjadi kesalahan. Silakan coba lagi.");
    } finally {
      setLoading(false);
    }
  };

  /**
   * getButtonText — menentukan tulisan di tombol kirim sesuai keadaan saat ini.
   * Dipakai oleh: <span> di dalam tombol kirim pada JSX di bawah.
   * Alur:
   *  1. Sedang loading → "Mengirim...".
   *  2. Masih hitung mundur → "Kirim Ulang dalam Ns".
   *  3. Selain itu → "Kirim Link Reset".
   */
  const getButtonText = () => {
    if (loading) return "Mengirim...";
    if (countdown > 0) return `Kirim Ulang dalam ${countdown}s`;
    return "Kirim Link Reset";
  };

  return (
    <div className="animate-in fade-in slide-in-from-right-4 duration-300">
      <div className="mb-8">
        <h2 className="text-3xl font-bold text-gray-900 dark:text-white mb-2 text-center md:text-left transition-colors">
          Lupa Password?
        </h2>
        <p className="text-gray-500 dark:text-gray-400 text-center md:text-left transition-colors">
          Masukkan email Anda untuk menerima link reset password
        </p>
      </div>

      <div className="space-y-5">
        {/* Email */}
        <div className="space-y-1.5">
          <label className="text-sm font-semibold text-gray-700 dark:text-gray-300 ml-1 transition-colors">Email</label>
          <input
            type="email"
            placeholder="nama@email.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            disabled={countdown > 0}
            className="w-full px-4 py-3 bg-gray-50 dark:bg-slate-800/50 border border-gray-200 dark:border-slate-700 rounded-2xl 
            focus:outline-none focus:ring-2 focus:ring-[#2f6fed]/20 focus:border-[#2f6fed] text-gray-900 dark:text-white transition-all
            disabled:opacity-60 disabled:cursor-not-allowed"
          />
        </div>

        {/* Error */}
        {error && (
          <div className="flex items-center gap-2 text-red-500 bg-red-50 p-3 rounded-xl animate-shake">
            <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="8" x2="12" y2="12"></line><line x1="12" y1="16" x2="12.01" y2="16"></line></svg>
            <p className="text-xs font-medium">{error}</p>
          </div>
        )}

        {/* Success Message */}
        {message && (
          <div className="flex items-center gap-2 text-green-600 bg-green-50 p-3 rounded-xl animate-in zoom-in-95">
            <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"></path><polyline points="22 4 12 14.01 9 11.01"></polyline></svg>
            <p className="text-xs font-medium">{message}</p>
          </div>
        )}

        {/* Button */}
        <button
          onClick={handleSubmit}
          disabled={loading || countdown > 0}
          className="w-full bg-[#2f6fed] hover:bg-[#255cd6] disabled:opacity-70 disabled:cursor-not-allowed
          text-white py-4 rounded-2xl font-bold shadow-lg shadow-blue-200 transition-all flex items-center justify-center gap-2 active:scale-[0.98]"
        >
          {loading && (
            <svg className="animate-spin h-5 w-5 text-white" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
              <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
              <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
            </svg>
          )}
          <span>{getButtonText()}</span>
        </button>

        {/* Back to Login */}
        <div className="pt-2">
          <button
            onClick={onSwitchToLogin}
            className="w-full flex items-center justify-center gap-2 text-sm font-bold text-gray-500 dark:text-gray-400 hover:text-[#2f6fed] dark:hover:text-[#4f8eff] transition-colors"
          >
            <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <line x1="19" y1="12" x2="5" y2="12"></line>
              <polyline points="12 19 5 12 12 5"></polyline>
            </svg>
            Kembali ke Masuk
          </button>
        </div>
      </div>
    </div>
  );
}
