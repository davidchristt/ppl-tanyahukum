╔════════════════════════════════════════════════════════════════════════╗
║  scripts/                                                              ║
║  Pengolahan dokumen hukum untuk chatbot (RAG)                          ║
╚════════════════════════════════════════════════════════════════════════╝

 RINGKASAN
 ─────────
   Isi       : Skrip Node yang mengumpulkan PDF, membuat embedding, dan
               mengunggah ke Pinecone / Supabase. Tidak dipakai saat
               aplikasi berjalan.
   Peran     : [BE] Backend Engineer
   Mengatur  : "Pengetahuan" chatbot (indeks Pinecone) dan data tabel
               Regulation.

 1. ISI FOLDER
 ─────────────
   NAMA                    FUNGSI
   ────                    ──────
   scraper.js              Unduh PDF regulasi → data/pdf-hukum
   filter-pdf.js           Saring PDF → data/golden-dataset
   reseed-pdf.js           Isi tabel Regulation dari golden-dataset
   upload-pdfs.js          Unggah PDF ke Supabase Storage
   ingest.js               Ingest docs/korpus-regulasi (embedding Gemini)
   ingest-voyage.js        Ingest dengan embedding Voyage
   ingest-voyage-final.js  Ingest final dari tabel Regulation
   test-ingest.js          Uji coba ingest
   test-query*.js          Uji coba pencarian

 2. ATURAN PENTING
 ─────────────────
   • Skrip ini MENULIS ke Pinecone / Supabase produksi dan memakai kuota
     API. Jangan dijalankan saat UAS.

 ·········································································
 Kode peran: [BE] Backend Engineer · [FE] Frontend Engineer
             [QA] Lead / QA / Scrum Master
