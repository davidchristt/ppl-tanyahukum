// =====================================================================
// app/layout.js — ROOT LAYOUT (kerangka paling luar) seluruh aplikasi.
// Semua halaman (page.js) di folder app/ akan "dibungkus" oleh file ini:
// <html>, <body>, font Poppins, tema gelap/terang, background animasi,
// dan script pembayaran Midtrans dipasang sekali saja di sini.
// File ini TIDAK punya "use client" → berarti Server Component (dirender di server).
// =====================================================================
import { Poppins } from "next/font/google";
import "./globals.css";
import Script from "next/script";
import AnimatedBackground from "@/components/shared/AnimatedBackground";
import { ThemeProvider } from "@/components/shared/ThemeProvider";

// Memuat font Google "Poppins" lewat fitur bawaan Next.js (next/font).
// Hasilnya berupa nama class CSS (poppins.className) yang dipasang di <body>.
const poppins = Poppins({
  subsets: ["latin"],
  weight: ["300", "400", "500", "600", "700"],
});

// "metadata" adalah nama khusus di Next.js: isinya otomatis dijadikan <title> dan
// <meta name="description"> di tag <head>. Halaman lain boleh menimpanya dengan metadata sendiri.
export const metadata = {
  title: "TanyaHukum",
  description: "AI Chatbot Hukum",
};

/**
 * [RootLayout] — Kerangka HTML utama yang membungkus SEMUA halaman aplikasi.
 * Dipakai oleh: Next.js secara otomatis untuk setiap URL (/, /chatbot, /dashboard, /admin, dst.).
 * Props:
 *  - children: isi halaman yang sedang dibuka (hasil render page.js yang cocok dengan URL).
 * Alur:
 *  1. Membuat <html lang="id"> dan <body> dengan font Poppins + warna terang/gelap.
 *  2. Membungkus semuanya dengan ThemeProvider (pengatur mode gelap/terang).
 *  3. Menjalankan script kecil anti-"kedip": membaca localStorage 'theme' sebelum halaman tampil,
 *     supaya mode gelap langsung aktif tanpa sempat tampil putih sebentar.
 *  4. Menampilkan AnimatedBackground (latar belakang animasi).
 *  5. Memuat script Snap Midtrans (popup pembayaran); versi production atau sandbox
 *     dipilih dari env NEXT_PUBLIC_MIDTRANS_IS_PRODUCTION.
 *  6. Menaruh isi halaman (children) di dalam <main>.
 * Catatan: suppressHydrationWarning dipakai karena class "dark" di <html> bisa diubah
 *  oleh script sebelum React selesai "menghidupkan" halaman; tanpa ini React akan
 *  memberi peringatan bahwa HTML server dan browser berbeda.
 */
export default function RootLayout({ children }) {
  return (
    <html lang="id" className="antialiased" suppressHydrationWarning>
      <body className={`${poppins.className} bg-white dark:bg-[#0b1120] text-slate-900 dark:text-slate-100 transition-colors duration-300`} suppressHydrationWarning>
        <ThemeProvider>
          {/* Prevent dark mode flash */}
          <script
            dangerouslySetInnerHTML={{
              __html: `
                try {
                  if (localStorage.getItem('theme') === 'dark') {
                    document.documentElement.classList.add('dark');
                  } else {
                    document.documentElement.classList.remove('dark');
                  }
                } catch (_) {}
              `,
            }}
          />
          <AnimatedBackground />

          {/* ⬇️ WAJIB DI DALAM BODY */}
          {/* Script Snap Midtrans: menyediakan window.snap untuk membuka popup pembayaran.
              strategy="afterInteractive" = dimuat setelah halaman bisa dipakai, agar tidak memperlambat. */}
          <Script
            src={
              process.env.NEXT_PUBLIC_MIDTRANS_IS_PRODUCTION === "true"
                ? "https://app.midtrans.com/snap/snap.js"
                : "https://app.sandbox.midtrans.com/snap/snap.js"
            }
            data-client-key={process.env.NEXT_PUBLIC_MIDTRANS_CLIENT_KEY}
            strategy="afterInteractive"
          />

          <main className="relative z-10">
            {children}
          </main>
        </ThemeProvider>
      </body>
    </html>
  );
}