╔════════════════════════════════════════════════════════════════════════╗
║  app/                                                                  ║
║  Routing halaman web (frontend) + endpoint API (backend)               ║
╚════════════════════════════════════════════════════════════════════════╝

 RINGKASAN
 ─────────
   Isi       : Router Next.js. Setiap folder = alamat URL. page.js = isi
               halaman, layout.js = kerangka halaman.
   Peran     : [FE] Frontend Engineer (halaman) · [BE] Backend Engineer
               (subfolder api/)
   Mengatur  : Alamat halaman, tata letak global, tema, dan CSS global.
   Mulai dari: (chat)/chatbot/page.js — halaman fitur utama.

 1. ISI FOLDER
 ─────────────
   NAMA                          FUNGSI
   ────                          ──────
   page.js                       Halaman utama → /
   layout.js                     Kerangka semua halaman (tema, metadata)
   globals.css                   CSS global + Tailwind
   (chat)/chatbot/               Chatbot → /chatbot
   (dashboard)/dashboard/        Dashboard → /dashboard (wajib login)
   (data)/pusat-data/            Pusat Data → /pusat-data (wajib login)
   (subscription)/subscription/  Paket PRO → /subscription
   (auth)/reset-password/        Reset password → /reset-password
   profile/                      Profil → /profile
   privacy-policy/               Kebijakan Privasi → /privacy-policy
   terms-of-service/             Syarat & Ketentuan → /terms-of-service
   admin/                        Panel admin → /admin (hanya ADMIN)
   api/                          Backend: semua endpoint → /api/...

 2. CARA KERJA
 ─────────────
   Folder dalam kurung, mis. (chat), hanya untuk mengelompokkan.
   Nama itu TIDAK muncul di URL:  app/(chat)/chatbot/page.js  →  /chatbot

 3. ATURAN PENTING
 ─────────────────
   • Halaman wajib login didaftarkan di middleware.js
     (LOGIN_REQUIRED_PAGES).
   • Tambahkan "use client" di baris pertama bila halaman memakai
     useState/useEffect.
   • page.js cukup merangkai komponen; tampilan detail dibuat di
     components/.

 4. TIPS & CATATAN
 ─────────────────
   ! Halaman putih / error "useState is not a function"? Lupa menulis "use
     client" di baris pertama.
   ! Membuat halaman baru: buat folder baru + file page.js. Contoh:
     app/bantuan/page.js → /bantuan.
   ! Error 404 pada halaman baru: restart "npm run dev" dan pastikan nama
     file persis page.js.

 5. CONTOH TUGAS UAS
 ───────────────────
   → [FE] Tambah halaman baru yang memakai API yang sudah ada, lengkap
     dengan loading, empty, dan error state.
   → [FE] Lindungi halaman baru agar hanya bisa dibuka setelah login.

 6. FOLDER TERKAIT
 ─────────────────
   NAMA           FUNGSI
   ────           ──────
   components/    Komponen yang dipakai halaman
   middleware.js  Proteksi halaman
   lib/client/    Fungsi fetch ke API

 ·········································································
 Kode peran: [BE] Backend Engineer · [FE] Frontend Engineer
             [QA] Lead / QA / Scrum Master
