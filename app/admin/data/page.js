"use client";
// app/admin/data/page.js — halaman admin "Pusat Data Hukum" (URL "/admin/data").
// Client Component ("use client" di baris 1) karena memakai useState.
// Akses dibatasi oleh middleware.js: hanya token ber-role ADMIN yang boleh masuk.
// Isi utama (daftar dokumen hukum + CRUD) ada di komponen AdminDataList.

import { useState } from "react";

// 1. Layout
import AdminSidebar from "@/components/layout/AdminSidebar";
import AdminHeader from "@/components/layout/AdminHeader";
import AppShell from "@/components/layout/AppShell";

// 2. Fitur Khusus Halaman Data (Import dari folder baru pilihanmu)
import AdminDataList from "@/components/admin/data/AdminDataList";

/**
 * [PusatDataHukumPage] — Halaman admin untuk mengelola dokumen hukum (data sumber chatbot).
 * Dipakai oleh: URL "/admin/data" (dibuka otomatis oleh Next.js).
 * State:
 *  - isOpen: true = sidebar admin terbuka lebar, false = sidebar diciutkan.
 * Alur:
 *  1. Membungkus halaman dengan AppShell mode admin (isAdmin={true}).
 *  2. Mengisi slot sidebar dengan AdminSidebar dan slot header dengan AdminHeader.
 *  3. Menampilkan AdminDataList sebagai isi utama.
 */
export default function PusatDataHukumPage() {
  // Status buka/tutup sidebar; dikirim ke AppShell agar bisa diubah dari tombol di sidebar.
  const [isOpen, setIsOpen] = useState(true);

  return (
    <AppShell
      isAdmin={true}
      sidebarOpen={isOpen}
      setSidebarOpen={setIsOpen}
      sidebar={<AdminSidebar />}
      header={<AdminHeader />}
    >
      <div className="p-8 md:p-10 max-w-7xl mx-auto animate-fade-down">
         <AdminDataList />
      </div>
    </AppShell>
  );
}