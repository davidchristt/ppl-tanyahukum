╔════════════════════════════════════════════════════════════════════════╗
║  prisma/migrations/                                                    ║
║  Riwayat perubahan skema database                                      ║
╚════════════════════════════════════════════════════════════════════════╝

 RINGKASAN
 ─────────
   Isi       : File SQL berurutan menurut tanggal: init, role,
               prompt_usage, model_status + pro_expiry, basic_limit_10.
   Peran     : [BE] Backend Engineer
   Mengatur  : Jejak perubahan struktur database.

 1. ATURAN PENTING
 ─────────────────
   • Jangan ubah migrasi lama.
   • Perubahan baru = folder baru:
     YYYYMMDDHHMMSS_nama_perubahan/migration.sql

 ·········································································
 Kode peran: [BE] Backend Engineer · [FE] Frontend Engineer
             [QA] Lead / QA / Scrum Master
