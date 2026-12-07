╔════════════════════════════════════════════════════════════════════════╗
║  app/admin/                                                            ║
║  Halaman panel admin (hanya role ADMIN)                                ║
╚════════════════════════════════════════════════════════════════════════╝

 RINGKASAN
 ─────────
   Isi       : Tiga halaman panel admin: ringkasan, data regulasi, dan
               pengguna.
   Peran     : [FE] Frontend Engineer · [BE] Backend Engineer (endpoint
               app/api/admin)
   Mengatur  : Tampilan panel admin. Non-ADMIN otomatis diarahkan ke
               /chatbot oleh middleware.js.

 1. ISI FOLDER
 ─────────────
   NAMA                      FUNGSI
   ────                      ──────
   (dashboardAdmin)/page.js  Statistik, isu trending, aktivitas → /admin
   data/page.js              Kelola dokumen regulasi → /admin/data
   manage-user/page.js       Kelola pengguna → /admin/manage-user

 2. TIPS & CATATAN
 ─────────────────
   ! Untuk mencoba: login sebagai admin@mail.com / password123, lalu buka
     /admin.

 3. CONTOH TUGAS UAS
 ───────────────────
   → [FE] Tambah kolom atau filter pada tabel pengguna / data.

 4. FOLDER TERKAIT
 ─────────────────
   NAMA               FUNGSI
   ────               ──────
   components/admin/  Komponen panel admin
   app/api/admin/     Endpoint admin

 ·········································································
 Kode peran: [BE] Backend Engineer · [FE] Frontend Engineer
             [QA] Lead / QA / Scrum Master
