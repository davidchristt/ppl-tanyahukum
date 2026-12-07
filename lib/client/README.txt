╔════════════════════════════════════════════════════════════════════════╗
║  lib/client/                                                           ║
║  Helper BROWSER: fetch ke API & penyimpanan lokal                      ║
╚════════════════════════════════════════════════════════════════════════╝

 RINGKASAN
 ─────────
   Isi       : Dipakai komponen React. Dulu berada di src/lib/.
   Peran     : [FE] Frontend Engineer
   Mengatur  : Cara tampilan berkomunikasi dengan backend dan menyimpan
               data di browser.

 1. ISI FOLDER
 ─────────────
   NAMA                FUNGSI
   ────                ──────
   auth.js             Daftar, login, reset password
   useGoogleSignIn.js  Tombol login Google
   chat.js             Ambil / simpan / hapus chat
   profile.js          Ambil & ubah profil, logout
   payment.js          Checkout Midtrans
   processCache.js     Simpan proses AI di browser
   termsConsent.js     Status persetujuan S&K akun baru

 2. ATURAN PENTING
 ─────────────────
   • Kode di sini terkirim ke browser: JANGAN akses database atau kunci
     rahasia.

 3. TIPS & CATATAN
 ─────────────────
   ! Fungsi auth, profile, chat, dan payment melempar Error bila respons
     API tidak ok; tangkap dengan try/catch di komponen untuk menampilkan
     error state.

 ·········································································
 Kode peran: [BE] Backend Engineer · [FE] Frontend Engineer
             [QA] Lead / QA / Scrum Master
