╔════════════════════════════════════════════════════════════════════════╗
║  lib/                                                                  ║
║  Logika server: database, keamanan, kuota, AI                          ║
╚════════════════════════════════════════════════════════════════════════╝

 RINGKASAN
 ─────────
   Isi       : Kode yang hanya berjalan di server (dipakai app/api dan
               middleware). Pengecualian: subfolder client/.
   Peran     : [BE] Backend Engineer (utama) · [QA] Lead / QA (test di
               tests/unit/lib)
   Mengatur  : Koneksi database, login, validasi, rate limit, kuota
               FREE/PRO, email, keamanan AI, pemilihan model AI.

 1. ISI FOLDER
 ─────────────
   NAMA                FUNGSI
   ────                ──────
   prisma.js           Koneksi database (satu PrismaClient)
   auth.js             Buat token & baca sesi login (JWT)
   auth-server.js      Verifikasi token (dipakai route profil)
   security.js         requireAdmin, validasi email/URL, data user aman
   rateLimit.js        Batas percobaan (anti brute-force)
   subscription.js     Aturan FREE/PRO: kuota harian, PRO 30 hari
   email.js            Kirim email reset password (SMTP)
   aiSecurity.js       Deteksi prompt injection
   legalGuardrails.js  Guardrail jawaban hukum (umum vs spesifik)
   chatPrompt.js       Penyusun prompt AI
   chatPreferences.js  Preferensi gaya jawaban
   modelRouter.js      Pilih model, urutan fallback, jenis error
   modelStatus.js      Status limit model (tabel ModelStatus)
   chat/               Mesin chatbot
   client/             Helper BROWSER [FE]
   supabase/           Penyimpanan file (Supabase Storage)

 2. ATURAN PENTING
 ─────────────────
   • File di lib/ (selain client/) JANGAN di-import dari komponen "use
     client".
   • Taruh aturan bisnis di sini sebagai fungsi kecil, supaya mudah diuji.

 3. TIPS & CATATAN
 ─────────────────
   ! Error "PrismaClient is unable to run in the browser" = file lib/
     server ter-import dari komponen "use client". Pindahkan panggilan ke
     API.
   ! Selalu import prisma dari "@/lib/prisma"; jangan membuat new
     PrismaClient() baru (koneksi bisa habis).
   ! Fungsi di lib/ mudah diuji: panggil langsung di test tanpa perlu
     request.

 4. CONTOH TUGAS UAS
 ───────────────────
   → [BE] Ubah aturan di subscription.js (mis. kuota FREE) lalu sesuaikan
     test-nya.
   → [BE] Tambah validasi baru di security.js.

 5. FOLDER TERKAIT
 ─────────────────
   NAMA             FUNGSI
   ────             ──────
   app/api/         Pemakai utama lib/
   tests/unit/lib/  Test untuk file di sini

 ·········································································
 Kode peran: [BE] Backend Engineer · [FE] Frontend Engineer
             [QA] Lead / QA / Scrum Master
