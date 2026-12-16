"use client";
// app/(subscription)/subscription/page.js — halaman pilihan paket langganan (URL "/subscription").
// "(subscription)" adalah ROUTE GROUP: nama berkurung tidak ikut di URL.
// Client Component ("use client") karena memakai useState, useEffect, localStorage, dan router.
// Halaman ini jadi "cadangan" (fallback): Header.jsx dan ChatArea.jsx mengarah ke sini
// bila popup langganan tidak bisa dibuka.

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import SubscriptionList from "@/components/features/subscription/SubscriptionList";

/**
 * [SubscriptionPage] — Menampilkan daftar paket langganan beserta tombol tutup (kembali).
 * Dipakai oleh: URL "/subscription" (dibuka dari Header.jsx dan ChatArea.jsx sebagai fallback).
 * State:
 *  - user: data user yang sedang login (dibaca dari localStorage), null jika belum ada.
 * Alur:
 *  1. Saat halaman pertama kali tampil, baca "user" dari localStorage lalu simpan ke state.
 *  2. Selama user masih null, halaman tidak menampilkan apa-apa (return null).
 *  3. Jika user ada, tampilkan SubscriptionList + tombol X yang memanggil router.back().
 * Catatan: bila pengunjung belum login (tidak ada "user" di localStorage), halaman akan kosong terus.
 */
export default function SubscriptionPage() {
  const router = useRouter();
  const [user, setUser] = useState(null);

  // useEffect dengan array dependensi kosong [] = hanya jalan SEKALI setelah halaman muncul.
  // localStorage hanya ada di browser, makanya dibaca di sini (bukan langsung saat render).
  useEffect(() => {
    const storedUser = localStorage.getItem("user");

    if (storedUser) {
      const parsed = JSON.parse(storedUser);
      setUser(parsed);
    }
  }, []);

  // Belum ada data user → jangan render apa pun dulu.
  if (!user) return null;

  return (
    <main>
      <SubscriptionList user={user} />
      
      {/* Floating Close Button */}
      <button
        onClick={() => router.back()}
        className="fixed top-6 right-6 z-[10001] w-10 h-10 rounded-full 
        bg-white/80 dark:bg-slate-800/80 backdrop-blur-md shadow-xl flex items-center justify-center 
        hover:bg-white dark:hover:bg-slate-700 text-gray-500 dark:text-gray-400 
        border border-white/20 dark:border-slate-700/50 transition-all active:scale-90"
      >
        <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
        </svg>
      </button>
    </main>
  );
}