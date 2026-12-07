╔════════════════════════════════════════════════════════════════════════╗
║  tests/e2e/                                                            ║
║  Uji blackbox di browser (Playwright)                                  ║
╚════════════════════════════════════════════════════════════════════════╝

 RINGKASAN
 ─────────
   Isi       : Membuka aplikasi di browser sungguhan dan menguji alur yang
               dilihat pengguna.
   Peran     : [QA] Lead / QA / Scrum Master · [FE] Frontend Engineer
   Mengatur  : Halaman utama, pemilih model, halaman legal, persetujuan
               S&K.

 1. ISI FOLDER
 ─────────────
   NAMA                   FUNGSI
   ────                   ──────
   smoke.spec.js          Halaman utama terbuka
   model-picker.spec.js   Pemilih model & mode
   legal.spec.js          Halaman S&K & Privasi
   terms-consent.spec.js  Layar persetujuan akun baru

 2. PERINTAH  (jalankan dari folder tanyahukum/)
 ───────────────────────────────────────────────
   > npx playwright test
       Semua test E2E
   > npx playwright test tests/e2e/legal.spec.js --headed
       Satu file, sambil melihat browsernya

 3. TIPS & CATATAN
 ─────────────────
   ! Test gagal? Lihat screenshot & trace di folder test-results/ (dibuat
     otomatis).
   ! Mode debug langkah demi langkah: npx playwright test --debug

 ·········································································
 Kode peran: [BE] Backend Engineer · [FE] Frontend Engineer
             [QA] Lead / QA / Scrum Master
