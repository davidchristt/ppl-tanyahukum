"use client";
// app/(data)/pusat-data/page.js — halaman "Pusat Data" untuk pengguna biasa (URL "/pusat-data").
// Folder "(data)" adalah ROUTE GROUP: nama berkurung hanya untuk merapikan folder,
// TIDAK ikut muncul di URL. Jadi URL-nya "/pusat-data", bukan "/(data)/pusat-data".
// Client Component ("use client") karena memakai useState.
// middleware.js mewajibkan login untuk URL ini; tamu dialihkan ke /chatbot.

import { useState } from "react";
import Sidebar from "@/components/layout/Sidebar";
import Header from "@/components/layout/Header";
import DataList from "@/components/features/data/DataList";
import SubscriptionList from "@/components/features/subscription/SubscriptionList";
import AppShell from "@/components/layout/AppShell";

/**
 * [PusatDataPage] — Halaman yang menampilkan daftar dokumen hukum untuk pengguna.
 * Dipakai oleh: URL "/pusat-data" (dibuka otomatis oleh Next.js).
 * State:
 *  - isOpen: true = sidebar terbuka lebar, false = sidebar diciutkan.
 * Alur:
 *  1. Membungkus halaman dengan AppShell (kerangka umum: sidebar + header + isi).
 *  2. Sidebar dan Header pengguna biasa dipasang di slot masing-masing.
 *  3. Isi utama adalah komponen DataList.
 * Catatan: SubscriptionList di-import tetapi tidak dipakai di file ini (sisa kode lama).
 */
export default function PusatDataPage() {
  // Status buka/tutup sidebar; dikirim ke AppShell dan Sidebar.
  const [isOpen, setIsOpen] = useState(true);

  return (
    <AppShell
      sidebarOpen={isOpen}
      setSidebarOpen={setIsOpen}
      sidebar={
        <Sidebar isOpen={isOpen} setIsOpen={setIsOpen} />
      }
      header={
        <Header />
      }
    >
      <div className="h-full">
        <DataList />
      </div>
    </AppShell>
  );
}