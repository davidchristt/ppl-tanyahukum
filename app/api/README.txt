╔════════════════════════════════════════════════════════════════════════╗
║  app/api/                                                              ║
║  Backend: semua endpoint REST aplikasi                                 ║
╚════════════════════════════════════════════════════════════════════════╝

 RINGKASAN
 ─────────
   Isi       : Setiap folder berisi route.js yang mengekspor fungsi GET /
               POST / PATCH / DELETE.
   Peran     : [BE] Backend Engineer (utama) · [QA] Lead / QA (menulis
               test endpoint)
   Mengatur  : Autentikasi, chat AI, regulasi, profil, pembayaran, kuota,
               dan fitur admin.
   Mulai dari: auth/login/route.js — contoh endpoint paling sederhana.

 1. ISI FOLDER
 ─────────────
   NAMA                   FUNGSI
   ────                   ──────
   auth/register          POST daftar akun
   auth/login             POST login, set cookie token
   auth/google            POST login dengan Google
   auth/forgot-password   POST kirim email reset password
   auth/reset-password    POST simpan password baru
   logout                 POST hapus cookie token
   chat                   POST tanya AI (streaming) · GET/PATCH/DELETE
                          chat
   chat/history           DELETE hapus riwayat chat
   regulations            GET daftar regulasi (+ [id], download, resolve)
   profile                GET/PATCH/DELETE profil · upload = foto
   usage                  GET sisa kuota & status model AI
   dashboard              GET data dashboard pengguna
   payment/checkout       POST buat transaksi Midtrans
   payment/webhook        POST notifikasi Midtrans → akun jadi PRO
   admin/users            Kelola pengguna (khusus ADMIN)
   admin/regulations      Kelola dokumen regulasi (khusus ADMIN)
   admin/trending         Kelola isu trending (khusus ADMIN)
   admin/search-logs      Log pencarian (khusus ADMIN)
   admin/dashboard/stats  Statistik panel admin (khusus ADMIN)

 2. CARA KERJA
 ─────────────
   Request
     → 1. cek token login (cookie "token", JWT)
     → 2. validasi input
     → 3. aturan bisnis (lib/)
     → 4. database (Prisma)
     → 5. NextResponse.json(...)

 3. ATURAN PENTING
 ─────────────────
   • Ambil user login: getSession() dari "@/lib/auth", atau verifyToken()
     dari "@/lib/auth-server".
   • Endpoint admin WAJIB memanggil requireAdmin() dari "@/lib/security".
   • Jangan kirim passwordHash ke browser: pakai SAFE_USER_SELECT
     (lib/security.js).
   • Balas error dengan { error: "..." } + status yang tepat: 400 input
     salah, 401 belum login, 403 dilarang, 404 tidak ada, 409 bentrok, 500
     server.
   • Logika panjang dipindah ke lib/ agar route.js tetap pendek.
   • Endpoint baru/berubah → tambah test di tests/unit/<fitur>/.

 4. TIPS & CATATAN
 ─────────────────
   ! Cara cepat mencoba endpoint: buka DevTools (F12) → tab Network →
     lihat request, status, dan response.
   ! Endpoint mengembalikan 401 padahal sudah login? Cookie "token"
     mungkin kedaluwarsa (7 hari): logout lalu login lagi.
   ! Membuat endpoint baru: buat folder + route.js, lalu export async
     function GET(request) {...}. Contoh yang pendek:
     app/api/logout/route.js.
   ! Lihat console.log dari route.js di TERMINAL tempat "npm run dev"
     berjalan, bukan di console browser.
   ! Body request dibaca dengan "await request.json()"; query string
     dengan "new URL(request.url).searchParams".

 5. CONTOH TUGAS UAS
 ───────────────────
   → [BE] Tambah field baru di endpoint profil (skema + validasi +
     migrasi).
   → [BE] Ubah aturan bisnis, mis. batas kuota atau masa aktif PRO.
   → [BE] Perbaiki bug validasi input / status code yang salah.

 6. FOLDER TERKAIT
 ─────────────────
   NAMA         FUNGSI
   ────         ──────
   lib/         Aturan bisnis & keamanan
   prisma/      Skema database
   tests/unit/  Test setiap endpoint

 ·········································································
 Kode peran: [BE] Backend Engineer · [FE] Frontend Engineer
             [QA] Lead / QA / Scrum Master
