"use client";
// app/(dashboard)/dashboard/page.js — halaman "Dashboard Statistik" untuk pengguna (URL "/dashboard").
// "(dashboard)" adalah ROUTE GROUP: nama berkurung tidak ikut di URL.
// Client Component ("use client") karena memakai state, effect, fetch dari browser, dan localStorage.
// middleware.js mewajibkan login untuk URL ini; tamu dialihkan ke /chatbot.

import { useState, useEffect } from "react";
import Sidebar from "@/components/layout/Sidebar";
import Header from "@/components/layout/Header";

import StatCard from "@/components/features/dashboard/StatCard";
import ActivityList from "@/components/features/dashboard/ActivityList";
import ChartPlaceholder from "@/components/features/dashboard/ChartPlaceholder";
import PopularDocs from "@/components/features/dashboard/PopularDocs";
import DashboardSection from "@/components/features/dashboard/DashboardSection";
import AppShell from "@/components/layout/AppShell";

/**
 * [DashboardPage] — Menampilkan ringkasan statistik: kartu angka, dokumen populer, isu terkini, dan grafik tren.
 * Dipakai oleh: URL "/dashboard" (dibuka otomatis oleh Next.js).
 * State:
 *  - isOpen: true = sidebar terbuka lebar, false = sidebar diciutkan.
 *  - dashboardData: isi "data" dari GET /api/dashboard (null sebelum data datang).
 *  - isLoading: true selama data dashboard masih diambil (menampilkan spinner).
 *  - currentTime: waktu sekarang untuk teks "Waktu Server", diperbarui tiap 1 menit.
 *  - user: data user dari localStorage (disimpan, tapi saat ini tidak ditampilkan di JSX).
 * Alur:
 *  1. Saat halaman muncul: ambil statistik dari /api/dashboard, baca user, dan pasang timer jam.
 *  2. Selama isLoading true → tampilkan spinner "Menyiapkan data analytics...".
 *  3. Setelah selesai → tampilkan StatCard x3, PopularDocs, ActivityList, dan ChartPlaceholder.
 */
export default function DashboardPage() {
  const [isOpen, setIsOpen] = useState(true);
  const [dashboardData, setDashboardData] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [currentTime, setCurrentTime] = useState(new Date());
  const [user, setUser] = useState(null);

  // useEffect dengan [] = semua isi di bawah jalan SEKALI saat halaman pertama tampil.
  useEffect(() => {
    /**
     * [fetchDashboardStats] — Mengambil data statistik dashboard dari server.
     * Dipakai oleh: useEffect di atas (dipanggil sekali).
     * Alur:
     *  1. GET /api/dashboard (tanpa body).
     *  2. Balasan berbentuk { success: true, data: { summary, dokumen_terpopuler, isu_terkini, tren_pencarian } }.
     *  3. Jika success, simpan "data" ke state dashboardData.
     *  4. Apa pun hasilnya (berhasil/gagal), isLoading dimatikan di blok finally.
     */
    const fetchDashboardStats = async () => {
      try {
        const res = await fetch("/api/dashboard");
        const json = await res.json();
        if (json.success) {
          setDashboardData(json.data);
        }
      } catch (error) {
        console.error("Gagal mengambil data dashboard:", error);
      } finally {
        setIsLoading(false);
      }
    };

    fetchDashboardStats();

    // Load User
    /**
     * [loadUser] — Membaca "user" dari localStorage ke state user.
     * Dipakai oleh: effect ini (sekali di awal) dan setiap event window "auth-change".
     */
    const loadUser = () => {
      const stored = localStorage.getItem("user");
      if (stored) setUser(JSON.parse(stored));
    };
    loadUser();
    window.addEventListener("auth-change", loadUser);

    // Update time for real-time indicator
    // setInterval = jalankan fungsi berulang; 60000 ms = setiap 1 menit jam diperbarui.
    const timer = setInterval(() => setCurrentTime(new Date()), 60000);
    // Cleanup saat halaman ditinggalkan: hentikan timer & lepas listener agar tidak bocor memori.
    return () => {
      clearInterval(timer);
      window.removeEventListener("auth-change", loadUser);
    };
  }, []);

  /**
   * [formatDate] — Mengubah objek Date menjadi teks tanggal Indonesia, misal "15 Desember 2026".
   * Dipakai oleh: teks "Waktu Server" di JSX halaman ini.
   */
  const formatDate = (date) => {
    return date.toLocaleDateString("id-ID", {
      day: "numeric",
      month: "long",
      year: "numeric",
    });
  };


  return (
    <AppShell
      sidebarOpen={isOpen}
      setSidebarOpen={setIsOpen}
      sidebar={
        <Sidebar 
          isOpen={isOpen} 
          setIsOpen={setIsOpen} 
        />
      }
      header={
        <Header />
      }
    >
      <div className="p-8">
        <div className="max-w-7xl mx-auto space-y-10">
          
          {/* HERO GREETING SECTION */}
          <DashboardSection delay={100}>
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-6">
              <div className="space-y-2">
                <div className="inline-flex items-center gap-2 px-3 py-1 bg-blue-50 dark:bg-blue-900/20 text-blue-600 dark:text-blue-400 rounded-full text-[10px] font-black tracking-widest uppercase mb-2 border border-blue-100 dark:border-blue-900/30 transition-colors">
                  <span className="relative flex h-2 w-2">
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-blue-400 opacity-75"></span>
                    <span className="relative inline-flex rounded-full h-2 w-2 bg-blue-600"></span>
                  </span>
                  Live Analytics
                </div>
                <h1 className="text-4xl md:text-5xl font-black text-gray-900 dark:text-white tracking-tight transition-colors">
                  Dashboard Statistik
                </h1>
                <p className="text-lg text-gray-500 dark:text-gray-400 font-medium max-w-2xl leading-relaxed transition-colors">
                  Pantau aktivitas dan tren hukum secara <span className="text-blue-600 dark:text-blue-400 font-bold underline decoration-blue-200 underline-offset-4">real-time</span>. Insight terbaru dari interaksi pengguna dan regulasi.
                </p>
              </div>

              <div className="flex flex-col items-end gap-1">
                <p className="text-[10px] font-black text-gray-400 dark:text-gray-500 uppercase tracking-widest transition-colors">Waktu Server</p>
                <p className="text-sm font-bold text-gray-900 dark:text-white bg-gray-50 dark:bg-slate-800/80 px-4 py-2 rounded-2xl border border-gray-100 dark:border-slate-700 shadow-sm transition-colors">
                  {formatDate(currentTime)} • {currentTime.toLocaleTimeString("id-ID", { hour: '2-digit', minute: '2-digit' })}
                </p>
              </div>
            </div>
          </DashboardSection>

          {isLoading ? (
            <div className="flex flex-col items-center justify-center h-96 space-y-4">
              <div className="w-12 h-12 border-4 border-blue-100 dark:border-slate-700 border-t-blue-600 rounded-full animate-spin" />
              <p className="text-sm font-bold text-gray-400 dark:text-gray-500 animate-pulse transition-colors">Menyiapkan data analytics...</p>
            </div>
          ) : (
            <>
              {/* STAT CARDS SECTION */}
              {/* "?." (optional chaining) mencegah error bila data belum ada; "|| 0" = tampilkan 0 sebagai cadangan. */}
              <DashboardSection delay={300}>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                  <StatCard
                    title="Total Regulasi"
                    value={dashboardData?.summary?.total_regulasi?.value || 0}
                  />
                  <StatCard
                    title="Pengguna Aktif"
                    value={dashboardData?.summary?.pengguna_aktif?.value || 0}
                  />
                  <StatCard
                    title="Interaksi Harian"
                    value={dashboardData?.summary?.interaksi_harian?.value || 0}
                  />
                </div>
              </DashboardSection>

              {/* MIDDLE SECTION: POPULAR DOCS + ACTIVITY */}
              <div className="grid grid-cols-1 lg:grid-cols-5 gap-8">
                <DashboardSection delay={500} className="lg:col-span-3">
                  <PopularDocs docs={dashboardData?.dokumen_terpopuler || []} />
                </DashboardSection>
                
                <DashboardSection delay={600} className="lg:col-span-2">
                  <ActivityList issues={dashboardData?.isu_terkini || []} />
                </DashboardSection>
              </div>

              {/* BOTTOM SECTION: TREND CHART */}
              <DashboardSection delay={700}>
                <ChartPlaceholder trends={dashboardData?.tren_pencarian || []} />
              </DashboardSection>
            </>
          )}

        </div>
      </div>
    </AppShell>
  );
}