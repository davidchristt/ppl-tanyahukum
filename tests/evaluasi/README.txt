╔════════════════════════════════════════════════════════════════════════╗
║  tests/evaluasi/                                                       ║
║  Evaluasi kualitas AI (bukan test Jest)                                ║
╚════════════════════════════════════════════════════════════════════════╝

 RINGKASAN
 ─────────
   Isi       : Dulu di tests/PPL-II/. Skrip memanggil API sungguhan, jadi
               memakai kuota.
   Peran     : [QA] Lead / QA / Scrum Master
   Mengatur  : Bukti kualitas jawaban (Ragas), waktu respons, tombol Stop,
               dan uji serangan AI.

 1. ISI FOLDER
 ─────────────
   NAMA                        FUNGSI
   ────                        ──────
   ragas/                      Dataset, jawaban, skrip & skor Ragas
   scripts/                    Response time, Stop, red-team, kalibrasi
   hasil_uji_keamanan_ai.json  Hasil uji serangan AI langsung

 2. TIPS & CATATAN
 ─────────────────
   ! Jangan dijalankan saat UAS: memakan kuota API dan waktu lama.

 3. FOLDER TERKAIT
 ─────────────────
   NAMA        FUNGSI
   ────        ──────
   docs/ppl2/  Laporan hasil evaluasi (EVALUASI_*.md)

 ·········································································
 Kode peran: [BE] Backend Engineer · [FE] Frontend Engineer
             [QA] Lead / QA / Scrum Master
