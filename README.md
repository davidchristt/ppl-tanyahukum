# TanyaHukum

Asisten hukum berbasis AI untuk masyarakat Indonesia. Pengguna bertanya tentang hukum (ketenagakerjaan, perdata, dll.), lalu sistem mencari pasal yang relevan dari korpus peraturan dan menjawab dengan menyebut sumbernya. Aplikasi juga menyediakan Pusat Data regulasi, dashboard, langganan PRO, dan panel admin.

**Stack:** Next.js 16 (App Router, frontend + backend dalam satu repo) · React 19 · Tailwind CSS · Prisma + PostgreSQL (Supabase) · RAG: Voyage AI (embedding) + Pinecone (vector DB) · Gemini & Groq (model AI) · Midtrans (pembayaran) · Jest + Playwright (pengujian) · Vercel (deploy).

Setiap folder memiliki **`README.txt`** yang menjelaskan isi folder, peran yang memakainya, dan apa yang diaturnya.

---

## 1. Menjalankan aplikasi di laptop sendiri

**Prasyarat:** Node.js 20 atau lebih baru (tim memakai v22), npm, Git.

```powershell
git clone <url-repo>
cd tanyahukum
npm install --legacy-peer-deps      # --legacy-peer-deps wajib (sama dengan Vercel)
copy .env.example .env              # lalu isi nilainya (minta ke Lead)
npx prisma generate                 # membuat Prisma Client (otomatis juga saat npm install)
npm run dev                         # buka http://localhost:3000
```

Cek cepat bahwa semuanya siap:

```powershell
npm test                 # 375 test Jest harus lulus (tidak butuh database)
npx playwright test      # 11 test E2E harus lulus (butuh .env lengkap)
npm run build            # build produksi harus berhasil
```

> Pertama kali menjalankan Playwright: `npx playwright install chromium`.

### Database & data contoh

- `.env` mengarah ke database Supabase tim yang **juga dipakai produksi**. Data contoh (regulasi, akun) sudah ada di sana, jadi tidak perlu seed ulang.
- **Jangan** menjalankan `prisma migrate dev`, `prisma migrate reset`, atau `prisma db push`. Cara aman mengubah skema ada di [prisma/README.txt](prisma/README.txt).
- Jika akun dummy hilang, jalankan `npx prisma db seed` (hanya membuat akun bila belum ada).

### Akun dummy

| Peran | Email | Password |
|---|---|---|
| Pengguna biasa (FREE) | `test@mail.com` | `password123` |
| Admin (PRO) | `admin@mail.com` | `password123` |

Admin membuka panel di `http://localhost:3000/admin`.

---

## 2. Struktur folder

```
tanyahukum/
├── app/                    Routing Next.js
│   ├── (chat)/chatbot/       halaman /chatbot (fitur utama)       ← Frontend
│   ├── (dashboard)/, (data)/, (subscription)/, (auth)/, profile/  ← Frontend
│   ├── admin/                panel admin (/admin)                 ← Frontend
│   └── api/                  BACKEND: semua endpoint REST         ← Backend
├── components/             Komponen UI React                     ← Frontend
│   ├── features/             fitur pengguna (chat, auth, profile, data, ...)
│   ├── admin/                fitur panel admin (dashboard, data, users, profile)
│   ├── layout/               AppShell, Header, Sidebar
│   └── shared/               komponen umum (tema, modal konfirmasi, crop gambar)
├── lib/                    Logika server: auth, keamanan, kuota, AI ← Backend
│   ├── chat/                 mesin chatbot (RAG, model, fallback, simpan riwayat)
│   ├── client/               helper BROWSER: fetch ke API, localStorage ← Frontend
│   └── supabase/             klien Supabase Storage
├── prisma/                 schema.prisma, migrations/, seed.js   ← Backend
├── middleware.js           proteksi halaman login & admin         ← Backend
├── public/                 ikon & gambar statis                   ← Frontend
├── tests/                  pengujian otomatis                     ← Lead/QA
│   ├── unit/, integration/, security/, error-handling/   (Jest)
│   ├── e2e/                  Playwright
│   ├── performance/          smoke test performa
│   ├── evaluasi/             evaluasi AI: Ragas, response time, red-team
│   └── utils/                helper test
├── reports/                hasil pengujian (junit, audit, keamanan)
├── scripts/                pengolahan dokumen hukum → Pinecone (RAG)
└── docs/                   dokumentasi
    ├── ppl2/                 doktek, pengujian, evaluasi PPL II (terbaru)
    ├── ppl1/                 arsip laporan PPL I
    ├── diagram/              PlantUML + gambar diagram
    └── korpus-regulasi/      PDF peraturan sumber chatbot
```

### Peta peran → folder

| Peran | Folder utama | Contoh tugas |
|---|---|---|
| **Backend Engineer** | `app/api/`, `lib/`, `prisma/`, `middleware.js` | tambah field/endpoint, validasi, error handling, ubah aturan bisnis, migrasi skema |
| **Frontend Engineer** | `app/**/page.js`, `components/`, `lib/client/`, `public/` | halaman/komponen baru (loading/empty/error), form & validasi, bug UI, responsif |
| **Lead / QA / Scrum Master** | `tests/`, `reports/`, `docs/`, `.github/` | automated test alur utama, code review, merge conflict, strategi pengujian |

---

## 3. Alur request (untuk penjelasan lisan)

```
Browser (components/*)  →  lib/client/*.js (fetch)  →  middleware.js (cek login/admin)
  →  app/api/<fitur>/route.js  →  lib/*.js (auth, validasi, aturan bisnis)
  →  lib/prisma.js  →  PostgreSQL (Supabase)  →  JSON kembali ke browser
```

- **Autentikasi:** login membuat JWT (`lib/auth.js`) yang disimpan di cookie httpOnly `token`. API membaca sesi dengan `getSession()` atau `verifyToken()`.
- **Otorisasi:** `middleware.js` menolak `/admin` dan `/api/admin/*` bila role bukan ADMIN; setiap endpoint admin juga memanggil `requireAdmin()` (`lib/security.js`).
- **Chatbot:** `POST /api/chat` → `lib/chat/streamChat.js`: pertanyaan → embedding Voyage → Pinecone (potongan pasal) → prompt (`lib/chatPrompt.js`) → model Gemini/Groq (streaming) → guardrail (`lib/legalGuardrails.js`, `lib/aiSecurity.js`) → simpan riwayat & kuota.
- **Kuota:** FREE 10 pertanyaan/hari, PRO tanpa batas selama 30 hari (`lib/subscription.js`); reset 07.00 WIB.

---

## 4. Perintah penting

| Perintah | Fungsi |
|---|---|
| `npm run dev` | Server pengembangan (http://localhost:3000) |
| `npm run build` / `npm start` | Build & jalankan versi produksi |
| `npm test` | Semua test Jest + laporan coverage (`coverage/`, `reports/jest-junit.xml`) |
| `npm test -- tests/unit/auth` | Test satu folder saja |
| `npm test -- -t "TC-LOGIN"` | Test dengan nama tertentu |
| `npx playwright test` | Test E2E (menyalakan `npm run dev` otomatis) |
| `npm run test:security:lint` | Pemeriksaan keamanan statis → `reports/security-report.md` |
| `npm run test:security:audit` | `npm audit` → `reports/npm-audit.json` |
| `npm run test:perf:smoke` | Smoke test performa → `reports/performance-smoke.json` |
| `npx prisma generate` | Buat ulang Prisma Client setelah mengubah `schema.prisma` |
| `npx prisma studio` | Lihat isi database (hati-hati: produksi) |

---

## 5. Alur Git

- Branch utama: `main`. Setiap pekerjaan di branch sendiri (`feat/...`, `fix/...`, `refactor/...`), lalu Pull Request → review → merge.
- CI (`.github/workflows/ci.yml`) menjalankan build di setiap push dan PR.
- Pesan commit: `feat:`, `fix:`, `refactor:`, `test:`, `docs:`, `chore:` + penjelasan singkat.

### Persiapan UAS (16 Desember 2026, slot 10.35–12.10)

1. **Lead (paling lambat H-1, 23.59 WIB):** buat tag di `main` lalu kirim link repo ke dosen.
   ```powershell
   git checkout main
   git pull
   git tag uas-baseline
   git push origin uas-baseline
   ```
2. **Setiap anggota:** pastikan `npm run dev`, `npm test`, dan login akun dummy berjalan di laptop sendiri; `.env` sudah terisi; ekstensi AI di editor dimatikan.
3. **Saat check-in:**
   ```powershell
   git checkout main
   git pull
   git checkout -b uas/<NPM>
   ```
4. **Menit ke-35 (code freeze):**
   ```powershell
   git add <file yang diubah>
   git commit -m "feat: <ringkasan tugas>"
   git push -u origin uas/<NPM>
   ```

---

## 6. Kaitan dengan SDG

> **Sesuaikan dengan proposal tim.** TanyaHukum mendukung **SDG 16 (Perdamaian, Keadilan, dan Kelembagaan yang Tangguh)**, khususnya target **16.3**: menjamin akses yang sama terhadap keadilan. Caranya dengan memberi informasi hukum yang gratis, cepat, dan bersumber pada peraturan resmi.

---

## 7. Dokumentasi lanjutan

- Ringkasan proyek & hasil pengujian: [docs/ppl2/RINGKASAN_1_HALAMAN.md](docs/ppl2/RINGKASAN_1_HALAMAN.md)
- Dokumentasi teknis: [docs/ppl2/dokumentasi_teknis_updated_16Okt.md](docs/ppl2/dokumentasi_teknis_updated_16Okt.md)
- Pengujian: [docs/ppl2/PENGUJIAN_BLACKBOX.md](docs/ppl2/PENGUJIAN_BLACKBOX.md), [docs/ppl2/PENGUJIAN_WHITEBOX.md](docs/ppl2/PENGUJIAN_WHITEBOX.md)
- Evaluasi AI: [docs/ppl2/EVALUASI_RAGAS_V3.md](docs/ppl2/EVALUASI_RAGAS_V3.md)
- Fallback model, guardrail, kuota (v8): [docs/ppl2/PENGEMBANGAN_V8.md](docs/ppl2/PENGEMBANGAN_V8.md)
