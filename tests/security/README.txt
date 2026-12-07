╔════════════════════════════════════════════════════════════════════════╗
║  tests/security/                                                       ║
║  Uji keamanan (Jest + skrip)                                           ║
╚════════════════════════════════════════════════════════════════════════╝

 RINGKASAN
 ─────────
   Isi       : Kasus serangan per celah keamanan, plus skrip pemeriksaan
               statis.
   Peran     : [QA] Lead / QA / Scrum Master · [BE] Backend Engineer
   Mengatur  : Mencegah IDOR, SSRF, bypass admin/webhook, input berbahaya.

 1. ISI FOLDER
 ─────────────
   NAMA                     FUNGSI
   ────                     ──────
   *.test.js                Satu file per jenis serangan
   run-security-checks.mjs  Cek statis → reports/security-report.md
   run-npm-audit.mjs        npm audit → reports/npm-audit.json

 ·········································································
 Kode peran: [BE] Backend Engineer · [FE] Frontend Engineer
             [QA] Lead / QA / Scrum Master
