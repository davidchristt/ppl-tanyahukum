╔════════════════════════════════════════════════════════════════════════╗
║  tests/evaluasi/ragas/                                                 ║
║  Evaluasi Ragas v3                                                     ║
╚════════════════════════════════════════════════════════════════════════╝

 RINGKASAN
 ─────────
   Isi       : 10 pertanyaan hukum × beberapa model AI.
   Peran     : [QA] Lead / QA / Scrum Master
   Mengatur  : Skor faithfulness, relevansi jawaban, presisi & recall
               konteks.

 1. ISI FOLDER
 ─────────────
   NAMA                    FUNGSI
   ────                    ──────
   test_questions_v3.json  Pertanyaan + jawaban acuan
   generate_answers.mjs    Ambil jawaban dari aplikasi
   rag_results_v3.json     Jawaban yang dihasilkan
   evaluate_ragas.py       Hitung skor Ragas (Python)
   summarize.py            Ringkas skor
   results/                Skor & ringkasan hasil

 2. PERINTAH  (jalankan dari folder tanyahukum/)
 ───────────────────────────────────────────────
   > node tests/evaluasi/ragas/generate_answers.mjs lite,fast
       Langkah 1: ambil jawaban
   > tests/evaluasi/ragas/.venv/Scripts/python tests/evaluasi/ragas/evaluate_ragas.py
       Langkah 2: hitung skor

 ·········································································
 Kode peran: [BE] Backend Engineer · [FE] Frontend Engineer
             [QA] Lead / QA / Scrum Master
