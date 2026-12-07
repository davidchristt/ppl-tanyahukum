╔════════════════════════════════════════════════════════════════════════╗
║  components/layout/                                                    ║
║  Kerangka halaman (header, sidebar)                                    ║
╚════════════════════════════════════════════════════════════════════════╝

 RINGKASAN
 ─────────
   Isi       : Komponen pembungkus semua halaman.
   Peran     : [FE] Frontend Engineer
   Mengatur  : Header, sidebar, modal global (login, profil, persetujuan
               S&K), tata letak responsif.
   Mulai dari: AppShell.jsx — kerangka utama halaman pengguna.

 1. ISI FOLDER
 ─────────────
   NAMA              FUNGSI
   ────              ──────
   AppShell.jsx      Kerangka utama halaman pengguna
   Header.jsx        Header atas
   Sidebar.jsx       Sidebar: daftar chat & menu
   AdminHeader.jsx   Header panel admin
   AdminSidebar.jsx  Sidebar panel admin

 2. TIPS & CATATAN
 ─────────────────
   ! AppShell memuat profil dari GET /api/profile. Bila header tidak
     menampilkan nama, cek respons endpoint itu di tab Network.

 ·········································································
 Kode peran: [BE] Backend Engineer · [FE] Frontend Engineer
             [QA] Lead / QA / Scrum Master
