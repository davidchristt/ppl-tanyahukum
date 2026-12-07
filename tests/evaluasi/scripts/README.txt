╔════════════════════════════════════════════════════════════════════════╗
║  tests/evaluasi/scripts/                                               ║
║  Skrip evaluasi langsung                                               ║
╚════════════════════════════════════════════════════════════════════════╝

 RINGKASAN
 ─────────
   Isi       : Dijalankan saat aplikasi menyala (npm run dev).
   Peran     : [QA] Lead / QA / Scrum Master
   Mengatur  : Waktu respons, tombol Stop, keamanan AI.

 1. ISI FOLDER
 ─────────────
   NAMA                    FUNGSI
   ────                    ──────
   e2e_response_time.mjs   Waktu respons per model
   e2e_stop.mjs            Uji tombol Stop
   redteam_live.mjs        Uji serangan prompt injection
   calibrate_evidence.mjs  Kalibrasi ambang dukungan dokumen

 ·········································································
 Kode peran: [BE] Backend Engineer · [FE] Frontend Engineer
             [QA] Lead / QA / Scrum Master
