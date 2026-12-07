╔════════════════════════════════════════════════════════════════════════╗
║  lib/chat/                                                             ║
║  Mesin chatbot (dipakai POST /api/chat)                                ║
╚════════════════════════════════════════════════════════════════════════╝

 RINGKASAN
 ─────────
   Isi       : Hasil refactor dari app/api/chat/route.js (kompleksitas
               maks turun 51 → 20).
   Peran     : [BE] Backend Engineer
   Mengatur  : Alur menjawab pertanyaan hukum, termasuk fallback bila
               model AI gagal.
   Mulai dari: streamChat.js — alur utama.

 1. ISI FOLDER
 ─────────────
   NAMA             FUNGSI
   ────             ──────
   streamChat.js    Alur utama mode streaming
   jsonChat.js      Mode JSON (tanpa streaming)
   retrieval.js     Cari dokumen (Voyage + Pinecone)
   modelStreams.js  Panggil Gemini & Groq
   persistence.js   Simpan riwayat, pemakaian, cooldown model
   common.js        Pesan error & aturan bersama

 2. CARA KERJA
 ─────────────
   Pertanyaan
     → retrieval.js      cari pasal relevan (Voyage + Pinecone)
     → lib/chatPrompt.js susun prompt
     → modelStreams.js   panggil Gemini / Groq (streaming)
     → (gagal?)          ganti ke model berikutnya (fallback)
     → persistence.js    simpan riwayat & kuota

 3. TIPS & CATATAN
 ─────────────────
   ! Melacak jawaban AI yang aneh: mulai dari streamChat.js (runStream),
     lalu ikuti fungsi yang dipanggil.
   ! Urutan fallback model diatur di lib/modelRouter.js, bukan di sini.

 ·········································································
 Kode peran: [BE] Backend Engineer · [FE] Frontend Engineer
             [QA] Lead / QA / Scrum Master
