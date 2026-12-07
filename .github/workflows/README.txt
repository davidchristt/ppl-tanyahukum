╔════════════════════════════════════════════════════════════════════════╗
║  .github/workflows/                                                    ║
║  CI: build otomatis                                                    ║
╚════════════════════════════════════════════════════════════════════════╝

 RINGKASAN
 ─────────
   Isi       : ci.yml menjalankan npm install → prisma generate → npm run
               build di setiap push dan PR. Kunci diambil dari GitHub
               Secrets.
   Peran     : [QA] Lead / QA / Scrum Master
   Mengatur  : Memastikan setiap branch masih bisa di-build sebelum merge.

 1. TIPS & CATATAN
 ─────────────────
   ! Tanda silang merah di PR GitHub = build gagal. Klik "Details" untuk
     melihat log error.

 ·········································································
 Kode peran: [BE] Backend Engineer · [FE] Frontend Engineer
             [QA] Lead / QA / Scrum Master
