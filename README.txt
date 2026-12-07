╔════════════════════════════════════════════════════════════════════════╗
║  tanyahukum/  (folder utama proyek)                                    ║
║  Aplikasi asisten hukum berbasis AI (Next.js: frontend + backend)      ║
╚════════════════════════════════════════════════════════════════════════╝

 RINGKASAN
 ─────────
   Isi       : Satu repo berisi halaman web (frontend), API (backend),
               skema database, pengujian, dan dokumentasi.
   Peran     : Semua peran
   Mengatur  : Konfigurasi seluruh aplikasi: dependensi, build, styling,
               test, proteksi halaman.
   Mulai dari: README.md (cara menjalankan, akun dummy, alur Git UAS).

 1. PETA FOLDER
 ──────────────
   tanyahukum/
   ├── app/                 Halaman web  [FE]
   │   └── api/             Endpoint backend (REST)  [BE]
   ├── components/          Komponen tampilan (React)  [FE]
   │   ├── features/        fitur untuk pengguna
   │   ├── admin/           fitur panel admin
   │   ├── layout/          kerangka halaman (header, sidebar)
   │   └── shared/          komponen umum
   ├── lib/                 Logika server: auth, keamanan, kuota, AI  [BE]
   │   ├── chat/            mesin chatbot
   │   ├── client/          helper browser (fetch ke API)  [FE]
   │   └── supabase/        penyimpanan file
   ├── prisma/              Skema & migrasi database  [BE]
   ├── middleware.js        Penjaga halaman login & admin  [BE]
   ├── public/              Ikon & gambar  [FE]
   ├── tests/               Pengujian otomatis  [QA]
   ├── reports/             Hasil pengujian  [QA]
   ├── scripts/             Pengolahan dokumen hukum ke Pinecone  [BE]
   └── docs/                Dokumentasi, diagram, PDF regulasi  [QA]

 2. ISI FOLDER
 ─────────────
   NAMA                  FUNGSI
   ────                  ──────
   README.md             Panduan utama: menjalankan aplikasi, akun dummy,
                         alur Git
   .env.example          Daftar variabel lingkungan (salin jadi .env lalu
                         isi)
   package.json          Dependensi & perintah npm (dev, build, test)
   middleware.js         Cek login & role ADMIN sebelum halaman/API dibuka
   next.config.mjs       Konfigurasi Next.js (header keamanan)
   tailwind.config.js    Konfigurasi Tailwind CSS
   jest.config.js        Konfigurasi unit test (Jest)
   playwright.config.js  Konfigurasi E2E test (Playwright)
   vercel.json           Konfigurasi deploy Vercel

 3. ATURAN PENTING
 ─────────────────
   • Jangan commit .env / .env.local (berisi kunci rahasia).
   • Import memakai alias "@/...", contoh: import prisma from
     "@/lib/prisma".
   • Folder .next/, coverage/, test-results/ dibuat otomatis, jangan
     diedit.

 4. PERINTAH  (jalankan dari folder tanyahukum/)
 ───────────────────────────────────────────────
   > npm install --legacy-peer-deps
       Pasang dependensi
   > npm run dev
       Jalankan di http://localhost:3000
   > npm test
       Jalankan 375 unit test
   > npx playwright test
       Jalankan 11 test E2E

 5. TIPS & CATATAN
 ─────────────────
   ! Aplikasi tidak mau jalan? Cek berurutan: (1) sudah "npm install
     --legacy-peer-deps"? (2) file .env ada & terisi? (3) "npx prisma
     generate" sudah dijalankan?
   ! Error "Cannot find module @/..." biasanya salah path import. Alias
     "@/" = folder tanyahukum/.
   ! Setiap folder punya README.txt seperti ini. Bingung sebuah folder
     untuk apa? Buka README.txt-nya.
   ! Setelah mengubah kode, minimal jalankan "npm test" dan "npm run
     build" sebelum commit.

 ·········································································
 Kode peran: [BE] Backend Engineer · [FE] Frontend Engineer
             [QA] Lead / QA / Scrum Master
