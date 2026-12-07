╔════════════════════════════════════════════════════════════════════════╗
║  tests/utils/                                                          ║
║  Helper untuk menulis test                                             ║
╚════════════════════════════════════════════════════════════════════════╝

 RINGKASAN
 ─────────
   Isi       : Fungsi bantu yang dipakai test Jest.
   Peran     : [QA] Lead / QA / Scrum Master
   Mengatur  : Membuat request palsu dan memuat route dengan dependensi
               di-mock.

 1. ISI FOLDER
 ─────────────
   NAMA                   FUNGSI
   ────                   ──────
   mockRequest.js         Buat objek request (body, cookie)
   loadRouteWithMocks.js  Muat route.js dengan Prisma/auth di-mock

 2. TIPS & CATATAN
 ─────────────────
   ! loadRouteWithMocks mengganti prisma & auth dengan versi palsu, jadi
     test tidak menyentuh database produksi.

 ·········································································
 Kode peran: [BE] Backend Engineer · [FE] Frontend Engineer
             [QA] Lead / QA / Scrum Master
