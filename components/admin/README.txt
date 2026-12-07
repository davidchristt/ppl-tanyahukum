╔════════════════════════════════════════════════════════════════════════╗
║  components/admin/                                                     ║
║  Komponen panel admin (hanya role ADMIN)                               ║
╚════════════════════════════════════════════════════════════════════════╝

 RINGKASAN
 ─────────
   Isi       : Dulu bernama features/dashboardAdmin, dataAdmin,
               profileAdmin, userAdmin.
   Peran     : [FE] Frontend Engineer
   Mengatur  : Kelola pengguna, dokumen regulasi, isu trending, dan profil
               admin.

 1. ISI FOLDER
 ─────────────
   NAMA        FUNGSI
   ────        ──────
   dashboard/  Statistik, grafik, isu trending
   data/       Kelola dokumen regulasi + upload PDF
   users/      Kelola pengguna (role, tier, kuota)
   profile/    Profil admin

 2. TIPS & CATATAN
 ─────────────────
   ! Komponen admin hanya terlihat setelah login sebagai admin@mail.com.

 3. FOLDER TERKAIT
 ─────────────────
   NAMA            FUNGSI
   ────            ──────
   app/admin/      Halaman panel admin
   app/api/admin/  Endpoint admin

 ·········································································
 Kode peran: [BE] Backend Engineer · [FE] Frontend Engineer
             [QA] Lead / QA / Scrum Master
