"use client";

import { useRouter, usePathname } from "next/navigation";
import { useEffect, useState } from "react";
// File ini berisi Header: bilah atas halaman pengguna (logo/judul di kiri, tombol Masuk/Daftar
// atau tombol langganan PRO di kanan). Judul & ikon berubah sesuai alamat halaman (pathname).

/**
 * Header — bilah atas halaman pengguna biasa.
 * Dipakai oleh: app/(dashboard)/dashboard/page.js, app/(data)/pusat-data/page.js, app/profile/page.js,
 *   components/features/data/DataPage.jsx, components/features/chat/ChatArea.jsx.
 *   Saat dipasang lewat AppShell (prop header), props onOpenSubscription/onOpenAuth disuntikkan oleh
 *   AppShell memakai React.cloneElement.
 * Props:
 *  - onOpenSubscription: fungsi untuk membuka daftar paket langganan (opsional).
 *  - onOpenAuth: fungsi (mode) untuk membuka modal login/daftar (opsional).
 *  (ChatArea juga mengirim prop "user", tetapi Header tidak memakainya; Header membaca user sendiri.)
 * State:
 *  - user: data user dari localStorage (null = belum login).
 * Alur:
 *  1. Baca user dari localStorage dan perbarui setiap ada event "auth-change".
 *  2. Tentukan judul & ikon berdasarkan pathname.
 *  3. Tampilkan tombol sesuai kondisi: belum login / user FREE / user PRO.
 */
export default function Header({ onOpenSubscription, onOpenAuth }) {
  const router = useRouter();
  const pathname = usePathname();
  const [user, setUser] = useState(null);

  // Jalan sekali saat Header tampil; lalu membaca ulang user setiap event "auth-change".
  useEffect(() => {
    /**
     * loadUser — membaca data user dari localStorage ke state.
     * Dipakai oleh: efek ini (sekali saat awal) dan pendengar event "auth-change".
     * Alur:
     *  1. Ambil string "user" dari localStorage.
     *  2. Jika ada, ubah dari teks JSON ke objek; jika tidak ada, set null.
     */
    const loadUser = () => {
      const stored = localStorage.getItem("user");
      setUser(stored ? JSON.parse(stored) : null);
    };

    loadUser();

    window.addEventListener("auth-change", loadUser);

    // Cleanup: lepas pendengar event saat Header hilang dari layar.
    return () => {
      window.removeEventListener("auth-change", loadUser);
    };
  }, []);

  // =========================
  // DYNAMIC TITLE + ICON
  // =========================
  let title = "TanyaHukum";
  let icon = "/icons/logo.svg";
  let iconSize = "w-12 h-12";

  if (pathname === "/dashboard") {
    title = "Dashboard Statistik";
    icon = "/icons/dashboardStatistik.svg";
    iconSize = "w-8 h-8";
  }

  if (pathname === "/pusat-data") {
    title = "Pusat Data Hukum";
    icon = "/icons/pusatDataSidebar.svg";
    iconSize = "w-8 h-8";
  }

  // =========================
  // HANDLER
  // =========================
  /**
   * handleOpenSubscription — membuka daftar paket langganan.
   * Dipakai oleh: tombol "Konsultasi Pro" (user FREE).
   * Alur:
   *  1. Jika induk memberi onOpenSubscription → panggil itu (membuka modal).
   *  2. Jika tidak → pindah ke halaman /subscription.
   */
  const handleOpenSubscription = () => {
    if (onOpenSubscription) {
      onOpenSubscription();
    } else {
      router.push("/subscription"); // fallback
    }
  };

  /**
   * handleOpenAuth — membuka modal login atau daftar.
   * Dipakai oleh: tombol "Masuk" (mode "login") dan "Daftar" (mode "register").
   * Alur:
   *  1. Jika induk memberi onOpenAuth → panggil dengan mode.
   *  2. Jika tidak → pindah ke /login.
   * Catatan: folder app/ saat ini tidak punya halaman /login, jadi cadangan ini kemungkinan
   *   berakhir di halaman 404. Dalam praktik Header selalu diberi onOpenAuth oleh AppShell/ChatArea.
   */
  const handleOpenAuth = (mode) => {
    if (onOpenAuth) {
      onOpenAuth(mode);
    } else {
      router.push("/login");
    }
  };

  // =========================
  // RENDER
  // =========================
  return (
    <div className="w-full flex items-center justify-between px-4 py-3">
      
      {/* LEFT */}
      <div
        onClick={() => router.push("/chatbot")}
        className="flex items-center gap-3 cursor-pointer"
      >
        <img src={icon} className={iconSize} />
        <h1 className="text-lg font-semibold text-gray-900 dark:text-white transition-colors">
          {title}
        </h1>
      </div>

      {/* RIGHT */}
      <div className="flex items-center gap-3">

        {/* ===== BELUM LOGIN ===== */}
        {!user && (
          <>
            <button
              onClick={() => handleOpenAuth("login")}
              className="text-sm font-bold text-gray-600 dark:text-gray-300 hover:text-[#2f6fed] dark:hover:text-[#4f8eff] transition-colors px-2 py-1 rounded-lg dark:hover:bg-transparent"
            >
              Masuk
            </button>

            <button
              onClick={() => handleOpenAuth("register")}
              className="text-sm px-6 py-2 bg-[#2f6fed] hover:bg-[#255cd6] text-white rounded-xl shadow-lg shadow-blue-200 dark:shadow-none transition-all active:scale-[0.98] font-bold"
            >
              Daftar
            </button>
          </>
        )}

        {/* ===== USER FREE ===== */}
        {user && user.tier !== "PRO" && (
          <button
            data-tour="subscription"
            onClick={handleOpenSubscription}
            className="flex items-center gap-2 bg-blue-600 hover:bg-blue-700 transition 
            text-white px-4 py-2 rounded-xl shadow-md text-sm font-medium"
          >
            <img src="/icons/bintangPro.svg" className="w-4 h-4" />
            Konsultasi Pro
          </button>
        )}

        {/* ===== USER PRO ===== */}
        {/* Tombol PRO langsung memanggil onOpenSubscription (tanpa cadangan ke /subscription). */}
        {user && user.tier === "PRO" && (
          <button
            data-tour="subscription"
            onClick={onOpenSubscription}
            className="flex items-center gap-2 px-4 py-2 bg-green-100 dark:bg-green-900/30 hover:bg-green-200 dark:hover:bg-green-900/50 text-green-700 dark:text-green-400 rounded-lg font-medium transition-all active:scale-[0.98]"
          >
            <div className="w-2 h-2 bg-green-500 rounded-full animate-pulse"></div>
            PRO Member
          </button>
        )}

      </div>
    </div>
  );
}