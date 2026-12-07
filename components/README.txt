╔════════════════════════════════════════════════════════════════════════╗
║  components/                                                           ║
║  Semua komponen tampilan (React + Tailwind)                            ║
╚════════════════════════════════════════════════════════════════════════╝

 RINGKASAN
 ─────────
   Isi       : Komponen UI, dikelompokkan menurut siapa penggunanya.
   Peran     : [FE] Frontend Engineer
   Mengatur  : Tampilan dan interaksi pengguna.

 1. ISI FOLDER
 ─────────────
   NAMA       FUNGSI
   ────       ──────
   features/  Fitur untuk pengguna biasa (chat, profil, dll.)
   admin/     Fitur panel admin
   layout/    Kerangka halaman: AppShell, Header, Sidebar
   shared/    Komponen umum yang dipakai banyak fitur

 2. ATURAN PENTING
 ─────────────────
   • Satu komponen satu file, nama PascalCase (contoh: ProfileCard.jsx).
   • Komponen yang dipakai lebih dari satu fitur → simpan di shared/.
   • Ambil data lewat fungsi di lib/client/, jangan menulis fetch
     berulang-ulang.
   • Selalu tangani 3 keadaan data: loading, kosong (empty), dan error.

 3. TIPS & CATATAN
 ─────────────────
   ! Perubahan tampilan tidak muncul? Simpan file; bila tetap tidak
     berubah, hard refresh browser (Ctrl+Shift+R).
   ! Kelas Tailwind dinamis (mis. "text-" + warna) tidak akan bekerja;
     tulis nama kelas lengkap.
   ! Cari komponen sebuah tampilan: Ctrl+Shift+F lalu ketik teks yang
     terlihat di layar.

 4. FOLDER TERKAIT
 ─────────────────
   NAMA           FUNGSI
   ────           ──────
   lib/client/    Fungsi fetch ke API
   app/           Halaman yang memakai komponen
   public/icons/  Ikon

 ·········································································
 Kode peran: [BE] Backend Engineer · [FE] Frontend Engineer
             [QA] Lead / QA / Scrum Master
