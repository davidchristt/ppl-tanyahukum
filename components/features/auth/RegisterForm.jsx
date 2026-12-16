"use client";
// File ini berisi RegisterForm: formulir pendaftaran akun baru (email + kata sandi)
// dan tombol "Sign up with Google". Daftar biasa → pengguna diarahkan ke formulir login;
// daftar lewat Google → langsung masuk dan dipindah ke /chatbot.

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { registerUser, loginWithGoogle } from "@/lib/client/auth";
import { useGoogleSignIn } from "@/lib/client/useGoogleSignIn";

/**
 * RegisterForm — formulir untuk membuat akun baru.
 * Dipakai oleh: components/features/auth/AuthModal.jsx (saat mode === "register", dengan isModal={true}).
 * Props:
 *  - onClose: fungsi untuk menutup modal (dipakai setelah daftar lewat Google berhasil).
 *  - onSwitchToLogin: pindah ke formulir login (dipanggil setelah daftar berhasil atau saat klik "Masuk").
 *  - isModal: true = hanya isi formulir; false = dibungkus latar satu layar penuh.
 * State:
 *  - showPassword: true = kata sandi terlihat sebagai teks biasa.
 *  - email, password: isi kolom input.
 *  - loading: true selama menunggu balasan server.
 *  - error: pesan kesalahan yang ditampilkan ("" = tidak ada).
 * Alur:
 *  1. Pengguna mengisi email & kata sandi lalu klik "Daftar Sekarang" → handleSubmit.
 *  2. Bila sukses, formulir berganti ke login agar pengguna masuk dengan akun barunya.
 *  3. Alternatif: tombol Google → handleGoogleCallback (langsung login).
 */
export default function RegisterForm({ onClose, onSwitchToLogin, isModal = false }) {
  // useRouter = alat Next.js untuk pindah halaman lewat kode.
  const router = useRouter();

  const [showPassword, setShowPassword] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  /**
   * togglePassword — menampilkan / menyembunyikan isi kolom kata sandi.
   * Dipakai oleh: tombol ikon mata di samping kolom kata sandi.
   * Alur:
   *  1. Balik nilai showPassword (true ↔ false).
   */
  const togglePassword = () => {
    setShowPassword(!showPassword);
  };

  /**
   * handleGoogleCallback — mendaftar/masuk memakai akun Google.
   * Dipakai oleh: hook useGoogleSignIn (lib/client/useGoogleSignIn.js) setelah pengguna memilih akun Google.
   * API: loginWithGoogle → POST /api/auth/google, body { credentialToken },
   *   balasan { message, user: { id, email, tier, promptLimit, authProvider, role, name, avatarUrl } } + cookie "token".
   *   Server otomatis membuat akun baru bila email Google belum terdaftar.
   * Alur:
   *  1. Kirim token Google ke server.
   *  2. Simpan data user ke localStorage dengan kunci "user".
   *  3. Kirim event "auth-change", tutup modal, lalu pindah ke /chatbot.
   *  4. Jika gagal, tampilkan pesan error.
   * Catatan: berbeda dengan LoginForm, di sini data.user disimpan apa adanya (field `name`,
   *   bukan `nama`), dan tidak ada pengecekan role ADMIN.
   */
  const handleGoogleCallback = async (response) => {
    try {
      const data = await loginWithGoogle({
        credentialToken: response.credential,
      });

      localStorage.setItem("user", JSON.stringify(data.user));
      
      // Sinkronkan state global & tutup modal
      window.dispatchEvent(new Event("auth-change"));
      if (onClose) onClose();
      
      router.push("/chatbot");
    } catch (err) {
      setError(err.message);
    }
  };

  // Memuat skrip Google dan menggambar tombolnya di <div id="google-btn">.
  // text: "signup_with" membuat tulisan tombolnya "Sign up with Google".
  useGoogleSignIn({
    onCredential: handleGoogleCallback,
    buttonOptions: { text: "signup_with" },
  });

  /**
   * handleSubmit — mendaftarkan akun baru dengan email dan kata sandi.
   * Dipakai oleh: tombol "Daftar Sekarang" (onClick).
   * API: registerUser → POST /api/auth/register, body { email, password },
   *   balasan sukses { message: "Registrasi berhasil" } (status 201);
   *   gagal { error } mis. email sudah dipakai / kata sandi kurang dari 8 karakter.
   * Alur:
   *  1. Cek kolom wajib; jika kosong tampilkan error dan berhenti.
   *  2. Nyalakan loading, hapus error lama, kirim permintaan daftar.
   *  3. Jika sukses, panggil onSwitchToLogin agar pengguna langsung bisa masuk.
   *  4. Jika gagal, tampilkan pesan error dari server. Loading dimatikan di finally.
   * Catatan: daftar biasa TIDAK otomatis login; pengguna tetap harus mengisi formulir login.
   */
  const handleSubmit = async () => {
    if (!email || !password) {
      setError("Email dan kata sandi wajib diisi");
      return;
    }

    setLoading(true);
    setError("");

    try {
      await registerUser({ email, password });
      onSwitchToLogin();
    } catch (err) {
      setError(err.message || "Gagal mendaftar. Silakan coba lagi.");
    } finally {
      setLoading(false);
    }
  };

  // Isi formulir disimpan di variabel agar bisa dipakai di mode modal maupun halaman penuh.
  const formContent = (
    <>
      <div className="mb-8">
        <h2 className="text-3xl font-bold text-gray-900 dark:text-white mb-2 text-center md:text-left transition-colors">
          Buat Akun
        </h2>
        <p className="text-gray-500 dark:text-gray-400 text-center md:text-left transition-colors">
          Daftar sekarang untuk mulai berkonsultasi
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
            className="w-full px-4 py-3 bg-gray-50 dark:bg-slate-800/50 border border-gray-200 dark:border-slate-700 rounded-2xl 
            focus:outline-none focus:ring-2 focus:ring-[#2f6fed]/20 focus:border-[#2f6fed] text-gray-900 dark:text-white transition-all"
          />
        </div>

        {/* Password */}
        <div className="space-y-1.5">
          <label className="text-sm font-semibold text-gray-700 dark:text-gray-300 ml-1 transition-colors">
            Kata Sandi
          </label>

          <div className="relative">
            <input
              type={showPassword ? "text" : "password"}
              placeholder="••••••••"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full px-4 py-3 bg-gray-50 dark:bg-slate-800/50 border border-gray-200 dark:border-slate-700 rounded-2xl 
              focus:outline-none focus:ring-2 focus:ring-[#2f6fed]/20 focus:border-[#2f6fed] text-gray-900 dark:text-white transition-all"
            />

            <button
              type="button"
              onClick={togglePassword}
              className="absolute right-4 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 transition-colors"
            >
              <img
                src={showPassword ? "/icons/mataPW.svg" : "/icons/tutupMata.svg"}
                alt="toggle"
                className="w-5 h-5 opacity-70 dark:invert"
              />
            </button>
          </div>
        </div>

        {/* Error */}
        {error && (
          <div className="flex items-center gap-2 text-red-500 bg-red-50 p-3 rounded-xl animate-shake">
            <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="8" x2="12" y2="12"></line><line x1="12" y1="16" x2="12.01" y2="16"></line></svg>
            <p className="text-xs font-medium">{error}</p>
          </div>
        )}

        {/* Button */}
        <button
          onClick={handleSubmit}
          disabled={loading}
          className="w-full bg-[#2f6fed] hover:bg-[#255cd6] disabled:opacity-70 disabled:cursor-not-allowed
          text-white py-4 rounded-2xl font-bold shadow-lg shadow-blue-200 transition-all flex items-center justify-center gap-2 active:scale-[0.98]"
        >
          {loading ? (
            <>
              <svg className="animate-spin h-5 w-5 text-white" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
              </svg>
              <span>Mendaftarkan...</span>
            </>
          ) : (
            "Daftar Sekarang"
          )}
        </button>

        <div className="relative py-2">
          <div className="absolute inset-0 flex items-center">
            <div className="w-full border-t border-gray-100 dark:border-slate-800"></div>
          </div>
          <div className="relative flex justify-center text-xs uppercase">
            <span className="bg-white dark:bg-slate-900 px-2 text-gray-400 dark:text-gray-500 transition-colors">Atau daftar dengan</span>
          </div>
        </div>

        {/* GOOGLE */}
        {/* Div kosong ini diisi otomatis oleh skrip Google (lewat useGoogleSignIn). */}
        <div className="w-full flex justify-center py-1">
          <div id="google-btn"></div>
        </div>

        {/* Login */}
        <p className="text-center text-sm text-gray-500 dark:text-gray-400 pt-2 transition-colors">
          Sudah punya akun?{" "}
          <button
            type="button"
            onClick={onSwitchToLogin}
            className="text-[#2f6fed] font-bold hover:underline transition-all"
          >
            Masuk
          </button>
        </p>
      </div>
    </>
  );

  // Bukan modal → bungkus dengan latar satu layar penuh. Modal → kembalikan isinya saja.
  if (!isModal) {
    return (
      <div className="min-h-screen bg-[#e6eef8] dark:bg-[#0b1120] flex items-center justify-center p-4 transition-colors duration-500">
        <div className="w-full max-w-md bg-white dark:bg-slate-900 p-10 rounded-3xl shadow-xl border border-transparent dark:border-slate-800 transition-colors">
          {formContent}
        </div>
      </div>
    );
  }

  return formContent;
}