╔════════════════════════════════════════════════════════════════════════╗
║  tests/unit/                                                           ║
║  Unit test (Jest)                                                      ║
╚════════════════════════════════════════════════════════════════════════╝

 RINGKASAN
 ─────────
   Isi       : Menguji route.js (Prisma & AI di-mock) dan fungsi di lib/.
   Peran     : [QA] Lead / QA / Scrum Master · [BE] Backend Engineer
   Mengatur  : Kebenaran setiap endpoint dan aturan bisnis.

 1. ISI FOLDER
 ─────────────
   NAMA          FUNGSI
   ────          ──────
   auth/         register, login, google, lupa/reset password
   chat/         chat, fitur chat, guardrail, processCache
   lib/          file lib/*.js (modelRouter, subscription, ...)
   payment/      checkout
   profile/      profil
   regulations/  regulasi, unduh, resolve, view count
   usage/        kuota & status model

 2. PERINTAH  (jalankan dari folder tanyahukum/)
 ───────────────────────────────────────────────
   > npm test -- tests/unit

 3. TIPS & CATATAN
 ─────────────────
   ! Buat test baru dengan menyalin test terdekat di folder yang sama,
     lalu ubah kasusnya.

 ·········································································
 Kode peran: [BE] Backend Engineer · [FE] Frontend Engineer
             [QA] Lead / QA / Scrum Master
