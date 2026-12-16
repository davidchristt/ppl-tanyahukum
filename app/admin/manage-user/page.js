"use client";
// app/admin/manage-user/page.js — halaman admin "Kelola Pengguna" (URL "/admin/manage-user").
// Client Component ("use client" di baris 1) karena memakai useState.
// Akses dibatasi oleh middleware.js: hanya token ber-role ADMIN yang boleh masuk,
// selain itu dialihkan ke /chatbot. Isi tabel user ada di komponen AdminUserList.

import { useState } from "react";

// 1. Layout
import AdminSidebar from "@/components/layout/AdminSidebar";
import AdminHeader from "@/components/layout/AdminHeader";
import AppShell from "@/components/layout/AppShell";

// 2. Fitur Khusus Halaman Manage User
import AdminUserList from "@/components/admin/users/AdminUserList";

/**
 * [ManageUserPage] — Halaman admin untuk melihat, menambah, mengubah, dan menghapus akun pengguna.
 * Dipakai oleh: URL "/admin/manage-user" (dibuka otomatis oleh Next.js).
 * State:
 *  - isOpen: true = sidebar admin sedang terbuka lebar, false = sidebar diciutkan.
 * Alur:
 *  1. Membungkus halaman dengan AppShell (kerangka umum) mode admin (isAdmin={true}).
 *  2. Mengisi slot sidebar dengan AdminSidebar dan slot header dengan AdminHeader.
 *  3. Menampilkan AdminUserList sebagai isi utama (semua logika CRUD user ada di sana).
 */
export default function ManageUserPage() {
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
         <AdminUserList />
      </div>
    </AppShell>
  );
}