╔════════════════════════════════════════════════════════════════════════╗
║  components/features/auth/                                             ║
║  Login, daftar, lupa & reset password                                  ║
╚════════════════════════════════════════════════════════════════════════╝

 RINGKASAN
 ─────────
   Isi       : Form autentikasi pengguna.
   Peran     : [FE] Frontend Engineer · [BE] Backend Engineer
               (app/api/auth)
   Mengatur  : Masuk dengan email/password atau Google, daftar akun, reset
               password.

 1. ISI FOLDER
 ─────────────
   NAMA                    FUNGSI
   ────                    ──────
   AuthModal.jsx           Wadah modal, berpindah antar form
   LoginForm.jsx           Login email/password + Google
   RegisterForm.jsx        Daftar akun baru
   ForgotPasswordForm.jsx  Minta email reset password
   ResetPasswordForm.jsx   Isi password baru

 2. TIPS & CATATAN
 ─────────────────
   ! Pesan error dari API (data.error) ditampilkan oleh form; ubah teksnya
     di endpoint, bukan di sini.

 3. FOLDER TERKAIT
 ─────────────────
   NAMA                FUNGSI
   ────                ──────
   lib/client/auth.js  Fungsi panggil API auth
   app/api/auth/       Endpoint auth

 ·········································································
 Kode peran: [BE] Backend Engineer · [FE] Frontend Engineer
             [QA] Lead / QA / Scrum Master
