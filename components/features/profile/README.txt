╔════════════════════════════════════════════════════════════════════════╗
║  components/features/profile/                                          ║
║  Profil pengguna                                                       ║
╚════════════════════════════════════════════════════════════════════════╝

 RINGKASAN
 ─────────
   Isi       : Komponen modal profil.
   Peran     : [FE] Frontend Engineer
   Mengatur  : Ubah nama/foto/password, konteks personal, lihat kuota,
               logout, hapus akun.

 1. ISI FOLDER
 ─────────────
   NAMA                    FUNGSI
   ────                    ──────
   ProfileModal.jsx        Modal profil (tab Akun, Personalisasi, dll.)
   ProfileCard.jsx         Ringkasan profil
   ProfileForm.jsx         Form ubah data (PATCH /api/profile)
   UsagePanel.jsx          Sisa kuota & status model (GET /api/usage)
   LogoutConfirmModal.jsx  Konfirmasi logout

 2. FOLDER TERKAIT
 ─────────────────
   NAMA                   FUNGSI
   ────                   ──────
   lib/client/profile.js  Fungsi panggil API profil

 ·········································································
 Kode peran: [BE] Backend Engineer · [FE] Frontend Engineer
             [QA] Lead / QA / Scrum Master
