╔════════════════════════════════════════════════════════════════════════╗
║  components/features/chat/                                             ║
║  Fitur utama: chatbot hukum                                            ║
╚════════════════════════════════════════════════════════════════════════╝

 RINGKASAN
 ─────────
   Isi       : Komponen percakapan dengan AI.
   Peran     : [FE] Frontend Engineer
   Mengatur  : Percakapan, input pertanyaan, pilihan model/mode, proses
               AI, peringatan kuota & ganti model.
   Mulai dari: ChatArea.jsx — induk semua komponen chat.

 1. ISI FOLDER
 ─────────────
   NAMA                FUNGSI
   ────                ──────
   ChatArea.jsx        Induk: kirim pertanyaan, baca jawaban (stream)
   ChatInput.jsx       Kotak input + tombol kirim / stop
   ModeToggle.jsx      Pemilih model & mode jawaban
   ProcessPanel.jsx    Langkah proses AI (cari dokumen, dll.)
   LegalResponse.jsx   Tampilan jawaban + sumber dokumen
   AIDisclaimer.jsx    Catatan: AI bukan pengacara
   LimitNotice.jsx     Peringatan kuota / batas model
   FallbackNotice.jsx  Info model berganti otomatis

 2. TIPS & CATATAN
 ─────────────────
   ! Jawaban AI datang bertahap (streaming NDJSON): dibaca baris demi
     baris oleh lib/client/chat.js (reader.read()), lalu ChatArea
     menampilkannya.
   ! Mencoba chat memakai kuota AI. Untuk menguji tampilan saja, gunakan
     akun PRO (admin) agar tidak cepat habis.

 3. FOLDER TERKAIT
 ─────────────────
   NAMA                FUNGSI
   ────                ──────
   lib/client/chat.js  Ambil / simpan / hapus chat
   lib/chat/           Mesin chatbot di server
   app/api/chat/       Endpoint chat

 ·········································································
 Kode peran: [BE] Backend Engineer · [FE] Frontend Engineer
             [QA] Lead / QA / Scrum Master
