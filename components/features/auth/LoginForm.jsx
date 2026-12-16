"use client";
// File ini berisi LoginForm: formulir masuk (login) memakai email + kata sandi
// atau tombol "Sign in with Google". Setelah berhasil, data user disimpan di
// localStorage dan komponen lain diberi tahu lewat event "auth-change".

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { loginUser, loginWithGoogle } from "@/lib/client/auth";
import { useGoogleSignIn } from "@/lib/client/useGoogleSignIn";

/**
 * LoginForm — formulir untuk masuk ke akun TanyaHukum.
 * Dipakai oleh: components/features/auth/AuthModal.jsx (saat mode === "login", dengan isModal={true}).
 * Props:
 *  - onClose: fungsi untuk menutup modal setelah login berhasil (opsional).
 *  - onSwitchToRegister: dipanggil saat tombol "Daftar Sekarang" diklik (pindah ke formulir daftar).
 *  - onSwitchToForgotPassword: dipanggil saat "Lupa Kata Sandi?" diklik; jika tidak ada, pindah ke halaman /reset-password.
 *  - onLoginSuccess: dipanggil dengan data user setelah login sukses (khusus user biasa, bukan ADMIN).
 *  - isModal: true = hanya isi formulir (dibungkus modal); false = dibungkus latar satu layar penuh.
 * State:
 *  - showPassword: true = kata sandi terlihat sebagai teks biasa.
 *  - email, password: isi kolom input yang diketik pengguna.
 *  - loading: true selama menunggu balasan server (tombol dinonaktifkan dan muncul spinner).
 *  - error: pesan kesalahan yang ditampilkan di bawah kolom kata sandi ("" = tidak ada error).
 * Alur:
 *  1. Pengguna mengisi email & kata sandi lalu klik "Masuk" → handleLogin.
 *  2. Atau klik tombol Google → Google memanggil handleGoogleCallback.
 *  3. Bila sukses, user disimpan ke localStorage; ADMIN diarahkan ke /admin, user biasa modalnya ditutup.
 *  4. Event "auth-change" dikirim agar Header/Sidebar/AppShell membaca ulang data user.
 */
export default function LoginForm({
  onClose,
  onSwitchToRegister,
  onSwitchToForgotPassword,
  onLoginSuccess,
  isModal = false
}){
  // useRouter = alat dari Next.js untuk pindah halaman lewat kode (router.push("/alamat")).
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
   *  1. Balik nilai showPassword (true jadi false, false jadi true).
   */
  const togglePassword = () => {
    setShowPassword(!showPassword);
  };

  /**
   * handleGoogleCallback — memproses hasil login Google dan meneruskannya ke server kita.
   * Dipakai oleh: hook useGoogleSignIn (lib/client/useGoogleSignIn.js), yang memanggilnya
   *   setelah pengguna memilih akun di tombol Google.
   * API: loginWithGoogle → POST /api/auth/google, body { credentialToken },
   *   balasan { message, user: { id, email, tier, promptLimit, authProvider, role, name, avatarUrl } }.
   *   Server juga memasang cookie "token" (HttpOnly) sebagai tanda sudah login.
   * Alur:
   *  1. Kirim token dari Google (response.credential) ke server.
   *  2. Susun objek user yang ringkas lalu simpan ke localStorage dengan kunci "user".
   *  3. ADMIN → pindah ke /admin. User biasa → panggil onLoginSuccess, tutup modal, lalu pindah ke /chatbot.
   *  4. Kirim event "auth-change" ke seluruh jendela.
   *  5. Jika gagal, tampilkan pesan error.
   * Catatan: berbeda dengan handleLogin, login Google SELALU mengarahkan user biasa ke /chatbot.
   */
  const handleGoogleCallback = async (response) => {
    try {
      const data = await loginWithGoogle({
        credentialToken: response.credential,
      });

      // Server bisa mengirim nama sebagai `name` atau `nama`; ambil yang ada, kalau tidak ada pakai "".
      const userToSave = {
        id: data.user.id,
        email: data.user.email,
        role: data.user.role,
        tier: data.user.tier,
        promptLimit: data.user.promptLimit,
        nama: data.user.name || data.user.nama || "", 
        avatarUrl: data.user.avatarUrl || "",         
      };

      // localStorage = penyimpanan kecil di browser yang tetap ada walau halaman di-refresh.
      // Isinya harus teks, jadi objek diubah dulu dengan JSON.stringify.
      localStorage.setItem("user", JSON.stringify(userToSave));

      // Admin punya halaman sendiri, jadi langsung dipindahkan ke /admin.
      if (data.user.role === "ADMIN") {
        router.push("/admin");
      } else {
        if (onLoginSuccess) {
          onLoginSuccess(userToSave);
        }
        if (onClose) onClose();
        
        // Selalu arahkan user ke chatbot setelah login berhasil
        router.push("/chatbot");
      }

      // Kirim "pengumuman" ke seluruh aplikasi bahwa status login berubah.
      // Komponen lain (mis. Header, Sidebar, AppShell) mendengarkan event ini lalu membaca ulang localStorage.
      window.dispatchEvent(new Event("auth-change"));
    } catch (err) {
      setError(err.message);
    }
  };

  // Hook ini memuat skrip Google lalu menggambar tombol Google di <div id="google-btn"> (lihat JSX di bawah).
  // Saat pengguna memilih akun Google, handleGoogleCallback dipanggil.
  useGoogleSignIn({ onCredential: handleGoogleCallback });

  /**
   * handleLogin — login memakai email dan kata sandi.
   * Dipakai oleh: tombol "Masuk" (onClick).
   * API: loginUser → POST /api/auth/login, body { email, password },
   *   balasan { message, user: { id, email, tier, promptLimit, role, name, avatarUrl } } + cookie "token" (HttpOnly).
   *   Jika gagal, server membalas { error } dan loginUser melempar Error berisi pesan itu.
   * Alur:
   *  1. Cek kolom wajib; jika kosong tampilkan error dan berhenti.
   *  2. Nyalakan loading dan hapus error lama.
   *  3. Kirim permintaan login ke server.
   *  4. Simpan user ke localStorage; ADMIN → /admin, user biasa → onLoginSuccess + tutup modal.
   *  5. Kirim event "auth-change".
   *  6. Apa pun hasilnya, matikan loading (blok finally).
   * Catatan: user biasa tetap di halaman yang sama (tidak dipindah ke /chatbot seperti login Google).
   */
  const handleLogin = async () => {
    // Hentikan lebih awal (return) jika email atau kata sandi belum diisi.
    if (!email || !password) {
      setError("Email dan kata sandi wajib diisi");
      return;
    }
    
    setLoading(true);
    setError("");

    try {
      const data = await loginUser({ email, password });

      const userToSave = {
        id: data.user.id,
        email: data.user.email,
        role: data.user.role,
        tier: data.user.tier,
        promptLimit: data.user.promptLimit,
        nama: data.user.name || data.user.nama || "", 
        avatarUrl: data.user.avatarUrl || "",         
      };

      localStorage.setItem("user", JSON.stringify(userToSave));

      if (data.user.role === "ADMIN") {
        router.push("/admin"); 
      } else {
        if (onLoginSuccess) {
          onLoginSuccess(userToSave); 
        }
        if (onClose) onClose();
      }

      window.dispatchEvent(new Event("auth-change"));

    } catch (err) {
      setError(err.message || "Gagal masuk. Silakan cek kembali email dan kata sandi Anda.");
    } finally {
      // finally selalu dijalankan, baik login berhasil maupun gagal.
      setLoading(false);
    }
  };

  /**
   * handleForgotPasswordClick — membuka alur "lupa kata sandi".
   * Dipakai oleh: tombol "Lupa Kata Sandi?".
   * Alur:
   *  1. Jika induk memberi onSwitchToForgotPassword (di dalam AuthModal), ganti ke formulir lupa sandi.
   *  2. Jika tidak, pindah ke halaman /reset-password.
   */
  const handleForgotPasswordClick = () => {
    if (onSwitchToForgotPassword) {
      onSwitchToForgotPassword();
    } else {
      router.push("/reset-password");
    }
  };

  // formContent = isi formulir yang disimpan di variabel, supaya bisa dipakai di dua bentuk tampilan
  // (di dalam modal atau satu halaman penuh) tanpa menulis JSX dua kali.
  const formContent = (
    <>
      <div className="mb-8">
        <h2 className="text-3xl font-bold text-gray-900 dark:text-white mb-2 text-center md:text-left transition-colors">
          Selamat Datang
        </h2>
        <p className="text-gray-500 dark:text-gray-400 text-center md:text-left transition-colors">
          Masuk ke akun Anda untuk melanjutkan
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
          <div className="flex justify-between items-center px-1">
            <label className="text-sm font-semibold text-gray-700 dark:text-gray-300 transition-colors">Kata Sandi</label>
            <button
              type="button"
              onClick={handleForgotPasswordClick}
              className="text-xs font-medium text-[#2f6fed] hover:underline transition-all"
            >
              Lupa Kata Sandi?
            </button>
          </div>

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
          onClick={handleLogin}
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
              <span>Memproses...</span>
            </>
          ) : (
            "Masuk"
          )}
        </button>

        <div className="relative py-2">
          <div className="absolute inset-0 flex items-center">
            <div className="w-full border-t border-gray-100 dark:border-slate-800"></div>
          </div>
          <div className="relative flex justify-center text-xs uppercase">
            <span className="bg-white dark:bg-slate-900 px-2 text-gray-400 dark:text-gray-500 transition-colors">Atau masuk dengan</span>
          </div>
        </div>

        {/* Google */}
        {/* Div kosong ini diisi otomatis oleh skrip Google (lewat useGoogleSignIn) dengan tombol "Sign in with Google". */}
        <div className="w-full flex justify-center py-1">
          <div id="google-btn"></div>
        </div>

        {/* Switch to Register */}
        <p className="text-center text-sm text-gray-500 dark:text-gray-400 pt-2 transition-colors">
          Belum punya akun?{" "}
          <button
            type="button"
            onClick={onSwitchToRegister}
            className="text-[#2f6fed] font-bold hover:underline transition-all"
          >
            Daftar Sekarang
          </button>
        </p>
      </div>
    </>
  );

  // Bukan modal → bungkus formulir dengan latar satu layar penuh. Modal → kembalikan isinya saja.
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