// app/page.js — halaman beranda (URL "/").
// Tidak menampilkan apa pun; pengunjung langsung dialihkan ke halaman chatbot.
// Tidak ada "use client" → Server Component (dijalankan di server).
import { redirect } from "next/navigation";

/**
 * [Page] — Halaman root yang langsung mengalihkan (redirect) pengunjung ke /chatbot.
 * Dipakai oleh: URL "/" (dibuka otomatis oleh Next.js).
 * Alur:
 *  1. Memanggil redirect("/chatbot") dari next/navigation.
 *  2. Next.js menghentikan render dan mengirim pengalihan ke browser.
 * Catatan: fungsi ini tidak me-return JSX karena redirect() langsung "melempar" pengalihan.
 */
export default function Page() {
  redirect("/chatbot");
}