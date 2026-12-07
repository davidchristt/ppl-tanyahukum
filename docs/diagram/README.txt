╔════════════════════════════════════════════════════════════════════════╗
║  docs/diagram/                                                         ║
║  Diagram arsitektur & alur (PlantUML)                                  ║
╚════════════════════════════════════════════════════════════════════════╝

 RINGKASAN
 ─────────
   Isi       : Sumber diagram (.puml) dan gambar hasilnya.
   Peran     : [QA] Lead / QA / Scrum Master · Semua peran: penjelasan
               arsitektur
   Mengatur  : Diagram deployment, DFD, flowchart, sequence, arsitektur,
               whitebox.

 1. ISI FOLDER
 ─────────────
   NAMA                   FUNGSI
   ────                   ──────
   *.puml                 Sumber diagram
   generate-diagrams.mjs  Ubah .puml → gambar di output/
   output/                Gambar hasil (png/svg)
   Diagram_Doktek.md      Kumpulan diagram untuk doktek
   WHITEBOX_DOKTEK.md     Diagram alir whitebox

 2. PERINTAH  (jalankan dari folder tanyahukum/)
 ───────────────────────────────────────────────
   > node docs/diagram/generate-diagrams.mjs --format png

 3. TIPS & CATATAN
 ─────────────────
   ! Ditanya alur sistem saat lisan? Gunakan diagram sequence & DFD di
     output/.

 ·········································································
 Kode peran: [BE] Backend Engineer · [FE] Frontend Engineer
             [QA] Lead / QA / Scrum Master
