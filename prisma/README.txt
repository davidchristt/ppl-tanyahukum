╔════════════════════════════════════════════════════════════════════════╗
║  prisma/                                                               ║
║  Database: skema, migrasi, akun dummy                                  ║
╚════════════════════════════════════════════════════════════════════════╝

 RINGKASAN
 ─────────
   Isi       : Definisi database PostgreSQL (Supabase) memakai Prisma ORM.
   Peran     : [BE] Backend Engineer (utama) · [QA] Lead / QA (review
               perubahan skema)
   Mengatur  : Tabel: User, Chat, ChatHistory, PromptUsage, ModelStatus,
               Transaction, Regulation, TrendingIssue, SearchLog.

 1. ISI FOLDER
 ─────────────
   NAMA           FUNGSI
   ────           ──────
   schema.prisma  Skema semua tabel & enum
   migrations/    Riwayat perubahan skema (SQL)
   seed.js        Buat akun dummy test@mail.com & admin@mail.com

 2. CARA KERJA
 ─────────────
   Cara aman mengubah skema:
     1. Edit schema.prisma
     2. Buat SQL     : npx prisma migrate diff ... --script  (lihat PERINTAH)
     3. Review SQL-nya bersama tim
     4. Terapkan     : npx prisma db execute --file <file.sql> --schema prisma/schema.prisma
     5. Simpan SQL   : migrations/<YYYYMMDDHHMMSS>_<nama>/migration.sql
     6. Generate     : npx prisma generate

 3. ATURAN PENTING
 ─────────────────
   • Database di .env = database PRODUKSI bersama. Jangan menghapus data.
   • DILARANG: prisma migrate dev, prisma migrate reset, prisma db push.
   • Perubahan skema hanya MENAMBAH (kolom opsional / punya default).

 4. PERINTAH  (jalankan dari folder tanyahukum/)
 ───────────────────────────────────────────────
   > npx prisma generate
       Buat ulang Prisma Client setelah mengubah skema
   > npx prisma studio
       Lihat isi database di browser (hati-hati: produksi)
   > npx prisma migrate diff --from-schema-datasource prisma/schema.prisma --to-schema-datamodel prisma/schema.prisma --script
       Tampilkan SQL perbedaan database vs schema.prisma

 5. TIPS & CATATAN
 ─────────────────
   ! Setelah mengubah schema.prisma, WAJIB "npx prisma generate"; kalau
     tidak, field baru dianggap tidak ada.
   ! Field baru sebaiknya opsional (String?) atau punya @default(...)
     supaya data lama tetap valid.
   ! Lihat data dengan cepat: "npx prisma studio" (hanya baca; jangan ubah
     data produksi).

 6. CONTOH TUGAS UAS
 ───────────────────
   → [BE] Tambah field baru (skema + migrasi), lalu pakai di endpoint.

 ·········································································
 Kode peran: [BE] Backend Engineer · [FE] Frontend Engineer
             [QA] Lead / QA / Scrum Master
