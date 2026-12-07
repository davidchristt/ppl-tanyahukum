╔════════════════════════════════════════════════════════════════════════╗
║  tests/                                                                ║
║  Semua pengujian otomatis                                              ║
╚════════════════════════════════════════════════════════════════════════╝

 RINGKASAN
 ─────────
   Isi       : Jest untuk unit/integrasi/keamanan (database di-mock);
               Playwright untuk E2E di browser.
   Peran     : [QA] Lead / QA (utama) · BE & FE: tambah test untuk kode
               yang diubah
   Mengatur  : Whitebox (unit + coverage), blackbox (E2E), keamanan,
               performa, evaluasi AI.
   Mulai dari: unit/auth/login.test.js — contoh test endpoint.

 1. ISI FOLDER
 ─────────────
   NAMA             FUNGSI
   ────             ──────
   unit/            Test per endpoint & per file lib (Jest)
   integration/     Alur gabungan: auth, pembayaran (Jest)
   security/        IDOR, SSRF, bypass admin/webhook (Jest)
   error-handling/  Respons error API (Jest)
   e2e/             Uji di browser sungguhan (Playwright)
   performance/     Smoke test performa
   evaluasi/        Evaluasi AI: Ragas, response time, red-team
   utils/           Helper untuk menulis test

 2. ATURAN PENTING
 ─────────────────
   • Nama file: <fitur>.test.js (Jest) atau <fitur>.spec.js (Playwright).
   • Beri ID kasus uji di nama test, mis. "TC-LOGIN-01: ...".
   • Uji route tanpa database dengan tests/utils/loadRouteWithMocks.js.

 3. PERINTAH  (jalankan dari folder tanyahukum/)
 ───────────────────────────────────────────────
   > npm test
       Semua test Jest + coverage (375 test)
   > npm test -- tests/unit/auth
       Hanya satu folder
   > npm test -- -t "TC-TERMS"
       Hanya test dengan nama tertentu
   > npx playwright test
       E2E (server dev dinyalakan otomatis)
   > npm run test:security:lint
       Cek keamanan statis → reports/
   > npm run test:security:audit
       npm audit → reports/

 4. TIPS & CATATAN
 ─────────────────
   ! Test gagal setelah mengubah endpoint? Baca pesan "Expected /
     Received": biasanya status code atau isi JSON berubah.
   ! Pola test: Arrange (siapkan mock) → Act (panggil route) → Assert (cek
     status & JSON). Contoh: tests/unit/auth/login.test.js.
   ! Jalankan satu file saja agar cepat: npm test --
     tests/unit/auth/login.test.js
   ! Coverage per file terlihat di akhir output "npm test" (kolom % Stmts,
     % Branch).

 5. CONTOH TUGAS UAS
 ───────────────────
   → [QA] Tulis automated test untuk alur utama (login, chat, profil) dan
     perbaiki temuannya.

 ·········································································
 Kode peran: [BE] Backend Engineer · [FE] Frontend Engineer
             [QA] Lead / QA / Scrum Master
