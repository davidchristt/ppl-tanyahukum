"use client";

// ============================================================
// AIDisclaimer.jsx — teks peringatan kecil "TanyaHukum bisa salah" di bawah kotak chat,
// plus tombol "Keterbatasan AI" yang membuka jendela (modal) berisi 4 poin keterbatasan AI.
// ============================================================

import { useState, useEffect } from "react";
import { createPortal } from "react-dom";

// Baris disclaimer di bawah kotak chat + modal keterbatasan AI
/**
 * AIDisclaimer — komponen React: baris peringatan + tombol pembuka modal keterbatasan AI.
 * Dipakai oleh: components/features/chat/ChatArea.jsx (di layar awal dan di bawah kotak chat)
 * Props:
 *  - className: class CSS tambahan dari pemanggil (mis. jarak atas), bawaan "".
 * State:
 *  - isOpen: true bila modal "Keterbatasan AI" sedang ditampilkan.
 * Alur:
 *  1. Tampilkan kalimat peringatan dan tombol "Keterbatasan AI".
 *  2. Klik tombol → isOpen = true → AILimitationsModal muncul.
 *  3. Modal memanggil onClose → isOpen = false → modal hilang.
 */
export default function AIDisclaimer({ className = "" }) {
  const [isOpen, setIsOpen] = useState(false);

  return (
    <>
      <p className={`text-xs text-center text-gray-400 dark:text-slate-500 transition-colors ${className}`}>
        TanyaHukum bisa salah. Periksa kembali ke peraturan aslinya.{" "}
        <button
          type="button"
          onClick={() => setIsOpen(true)}
          className="underline underline-offset-2 hover:text-gray-600 dark:hover:text-slate-300 transition-colors"
        >
          Keterbatasan AI
        </button>
      </p>

      {isOpen && <AILimitationsModal onClose={() => setIsOpen(false)} />}
    </>
  );
}

// Daftar poin yang ditampilkan di dalam modal (judul + penjelasan). Ubah di sini untuk mengganti isi modal.
const POINTS = [
  {
    title: "Jawaban bisa salah",
    text: "AI bisa salah memahami pertanyaan, salah menyimpulkan, atau salah mengutip pasal dan halaman. Buka dokumen aslinya di Pusat Data sebelum mengandalkan jawaban.",
  },
  {
    title: "Data terbatas",
    text: "Jawaban hanya berdasarkan peraturan yang ada di database TanyaHukum. Peraturan yang belum dimasukkan, sudah diubah, atau sudah dicabut tidak tercakup.",
  },
  {
    title: "Bukan nasihat hukum",
    text: "Jawaban bersifat informasi umum. Untuk perkara nyata, konsultasikan dengan advokat, LBH, atau Posbakum di pengadilan.",
  },
  {
    title: "Privasi",
    text: "Chat disimpan di akun Anda dan diproses oleh layanan AI pihak ketiga. Jangan memasukkan NIK, nomor rekening, atau data pribadi lainnya.",
  },
];

/**
 * AILimitationsModal — komponen React: jendela pop-up berisi daftar keterbatasan AI.
 * Dipakai oleh: AIDisclaimer (file ini), hanya saat isOpen = true.
 * Props:
 *  - onClose: fungsi untuk menutup modal (dipanggil saat klik latar, tombol X/Mengerti, atau tombol Escape).
 * State:
 *  - mounted: false pada render pertama, lalu true setelah komponen terpasang di browser.
 *    Diperlukan karena createPortal butuh document.body yang hanya ada di browser.
 * Alur:
 *  1. Setelah tampil: set mounted, kunci scroll halaman, dengarkan tombol Escape.
 *  2. Render modal lewat createPortal langsung ke <body> (agar tampil di atas semua elemen).
 *  3. Saat ditutup: kembalikan scroll halaman dan lepas pendengar tombol (cleanup).
 */
function AILimitationsModal({ onClose }) {
  const [mounted, setMounted] = useState(false);

  // Jalan saat modal muncul (dan bila onClose berganti)
  useEffect(() => {
    setMounted(true);
    // Simpan gaya overflow lama lalu kunci scroll halaman di belakang modal
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    // Tekan Escape → tutup modal
    const onKey = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    // Cleanup: kembalikan scroll & lepas pendengar keyboard
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKey);
    };
  }, [onClose]);

  // Belum terpasang di browser → jangan render apa pun dulu
  if (!mounted) return null;

  // Klik latar gelap menutup modal; klik di kotak putih tidak (stopPropagation)
  return createPortal(
    <div
      className="fixed inset-0 z-[9999] flex items-center justify-center bg-slate-900/40 backdrop-blur-sm px-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="ai-limitations-title"
        onClick={(e) => e.stopPropagation()}
        className="relative w-full max-w-md bg-white dark:bg-slate-900 rounded-3xl shadow-2xl border border-transparent dark:border-slate-800 p-7"
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Tutup"
          className="absolute top-5 right-5 text-gray-400 hover:text-gray-600 dark:hover:text-slate-300 transition-colors"
        >
          <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
        </button>

        <h2 id="ai-limitations-title" className="text-xl font-bold text-gray-900 dark:text-white pr-8">
          Keterbatasan AI
        </h2>

        <div className="mt-5 space-y-4 text-sm leading-relaxed">
          {POINTS.map((p) => (
            <div key={p.title}>
              <h3 className="font-semibold text-gray-900 dark:text-white">{p.title}</h3>
              <p className="mt-0.5 text-gray-600 dark:text-slate-400">{p.text}</p>
            </div>
          ))}
        </div>

        <button
          type="button"
          onClick={onClose}
          className="mt-7 w-full py-3 bg-[#2f6fed] hover:bg-[#255cd6] text-white text-sm font-semibold rounded-2xl transition-all active:scale-[0.98]"
        >
          Mengerti
        </button>
      </div>
    </div>,
    document.body
  );
}
