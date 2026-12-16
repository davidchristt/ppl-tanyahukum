// File ini berisi AppShell: "kerangka" halaman utama (sidebar kiri + header + area isi + semua modal).
// AppShell juga memegang data user yang sedang login dan mendengarkan event global di window
// ("auth-change", "open-auth", "open-subscription") untuk membuka modal dari mana saja.
// Catatan: file ini tidak punya "use client" sendiri, tapi selalu diimpor oleh halaman yang
// sudah "use client", jadi tetap berjalan di browser.
import React, { useEffect, useState } from "react";
import ProfileModal from "@/components/features/profile/ProfileModal";
import SubscriptionList from "@/components/features/subscription/SubscriptionList";
import AuthModal from "@/components/features/auth/AuthModal";
import AdminProfileModal from "@/components/admin/profile/AdminProfileModal";
import TermsConsentGate from "@/components/features/legal/TermsConsentGate";

/**
 * AppShell provides the core layout structure for all main pages (Chatbot, Dashboard, Admin, etc.).
 * It ensures perfect visual consistency, corner radius synchronization, and immersive background effects.
 */
/**
 * AppShell — kerangka tata letak bersama untuk halaman utama (chatbot, dashboard, pusat data, admin).
 * Dipakai oleh: app/(chat)/chatbot/page.js, app/(dashboard)/dashboard/page.js,
 *   app/(data)/pusat-data/page.js, app/admin/(dashboardAdmin)/page.js, app/admin/data/page.js,
 *   app/admin/manage-user/page.js.
 * Props:
 *  - children: isi utama halaman (ditaruh di area yang bisa di-scroll).
 *  - sidebar: elemen sidebar, mis. <Sidebar /> atau <AdminSidebar /> (akan "ditambahi" props, lihat Catatan).
 *  - header: elemen header, mis. <Header /> atau <AdminHeader />.
 *  - sidebarOpen: true = sidebar lebar (280px), false = ciut (80px).
 *  - setSidebarOpen: fungsi untuk mengubah sidebarOpen (diteruskan ke sidebar).
 *  - hideHeader: true = header tidak ditampilkan.
 *  - isAdmin: true = mode admin (pakai AdminProfileModal, tanpa TermsConsentGate/langganan/login).
 *  - customModals: jika diisi, menggantikan semua modal bawaan (saat ini tidak ada halaman yang memakainya).
 * State:
 *  - user: data user login (null = belum login / tamu).
 *  - showProfile: true = modal profil terbuka.
 *  - showSubscription: true = daftar paket langganan (SubscriptionList) terbuka.
 *  - authMode: null = modal login tertutup; "login"/"register" = modal login/daftar terbuka di mode itu.
 * Alur:
 *  1. Muat user (cepat dari localStorage, lalu versi terbaru dari server).
 *  2. Pasang pendengar event window: "auth-change", "open-auth", "open-subscription".
 *  3. Render latar, sidebar, header, isi halaman, gerbang S&K, dan modal-modal.
 * Catatan (React.cloneElement): halaman cukup menulis sidebar={<Sidebar />}. AppShell lalu
 *   membuat SALINAN elemen itu dengan props tambahan (user, isOpen, onOpenProfile, dst.)
 *   memakai React.cloneElement(elemen, propsTambahan). Jadi Sidebar/Header menerima props
 *   yang tidak ditulis langsung di halaman.
 * Catatan (event window): window.dispatchEvent(new Event("nama")) di file mana pun akan
 *   "membunyikan bel"; semua yang memasang window.addEventListener("nama", fn) akan menjalankan fn.
 *   Ini cara sederhana agar komponen yang berjauhan bisa saling memberi kabar.
 */
export default function AppShell({ 
  children, 
  sidebar, 
  header, 
  sidebarOpen, 
  setSidebarOpen,
  hideHeader = false,
  isAdmin = false,
  customModals = null
}) {
  const [user, setUser] = useState(null);
  const [showProfile, setShowProfile] = useState(false);
  const [showSubscription, setShowSubscription] = useState(false);
  const [authMode, setAuthMode] = useState(null);

  // Efek ini jalan sekali saat AppShell tampil ([] kosong), memuat user, lalu
  // mendengarkan event "auth-change" (dikirim setelah login, logout, update profil, dll.).
  useEffect(() => {
    /**
     * loadUser — memuat data user yang login dan menyimpannya di state + localStorage.
     * Dipakai oleh: efek ini (sekali saat awal) dan setiap kali event "auth-change" terjadi.
     * Alur:
     *  1. Ambil cepat dari localStorage (agar tampilan langsung terisi).
     *  2. Panggil getProfile() (lib/client/profile.js) → GET /api/profile (cookie sesi ikut dikirim),
     *     balasan berupa objek data user (termasuk tier FREE/PRO).
     *  3. Jika berhasil → perbarui state & localStorage.
     *  4. Jika error "Unauthorized"/401 → anggap sudah logout: kosongkan user & localStorage.
     * Catatan: getProfile diimpor secara dinamis (await import(...)) sehingga kodenya baru dimuat saat dibutuhkan.
     */
    const loadUser = async () => {
      // 1. Ambil dari localStorage dulu untuk kecepatan (UI instant)
      const stored = localStorage.getItem("user");
      if (stored) {
        setUser(JSON.parse(stored));
      }

      // 2. Selalu fetch data terbaru dari DB untuk memastikan status (Tier PRO, dsb) sinkron
      try {
        const { getProfile } = await import("@/lib/client/profile");
        const freshData = await getProfile();
        
        if (freshData) {
          setUser(freshData);
          localStorage.setItem("user", JSON.stringify(freshData));
        }
      } catch (err) {
        // Jika unauthorized, berarti session habis atau akun baru saja dihapus
        if (err.message.includes("Unauthorized") || err.message.includes("401")) {
          setUser(null);
          localStorage.removeItem("user");
        } else {
          console.error("Gagal sinkronisasi profil:", err);
        }
      }
    };

    loadUser();
    window.addEventListener("auth-change", loadUser);
    // Fungsi yang di-return = "cleanup": dijalankan saat AppShell hilang dari layar,
    // agar pendengar event tidak menumpuk/bocor.
    return () => window.removeEventListener("auth-change", loadUser);
  }, []);

  // Dengarkan event "open-auth" agar halaman mana pun bisa membuka modal login/daftar,
  // contoh: window.dispatchEvent(new CustomEvent("open-auth", { detail: { mode: "register" } })).
  useEffect(() => {
    /**
     * handleOpenAuth — membuka modal login/daftar saat event "open-auth" diterima.
     * Dipakai oleh: pendengar event "open-auth" (dikirim misalnya dari app/(chat)/chatbot/page.js).
     * Alur:
     *  1. Baca mode dari e.detail.mode; jika tidak ada pakai "login".
     *  2. Set authMode → AuthModal terbuka.
     */
    const handleOpenAuth = (e) => {
      setAuthMode(e.detail?.mode || "login");
    };
    window.addEventListener("open-auth", handleOpenAuth);
    return () => window.removeEventListener("open-auth", handleOpenAuth);
  }, []);

  // Tombol Upgrade/Perpanjang di Profil › Penggunaan
  useEffect(() => {
    /**
     * handleOpenSubscription — menutup modal profil lalu membuka daftar paket langganan.
     * Dipakai oleh: pendengar event "open-subscription" (dikirim dari
     *   components/features/profile/UsagePanel.jsx dan components/features/chat/ChatArea.jsx).
     * Alur:
     *  1. Tutup modal profil (showProfile = false).
     *  2. Buka SubscriptionList (showSubscription = true).
     */
    const handleOpenSubscription = () => {
      setShowProfile(false);
      setShowSubscription(true);
    };
    window.addEventListener("open-subscription", handleOpenSubscription);
    return () => window.removeEventListener("open-subscription", handleOpenSubscription);
  }, []);

  /**
   * handleUpdateLocalUser — menggabungkan data user baru ke data lama, lalu menyebarkan perubahannya.
   * Dipakai oleh: AdminProfileModal (prop updateLocalUser) di mode admin.
   * Alur:
   *  1. Gabungkan { ...user, ...newData } (field baru menimpa field lama).
   *  2. Simpan ke state dan localStorage.
   *  3. Kirim event "auth-change" agar Sidebar/Header ikut memperbarui tampilan.
   * Catatan: event "auth-change" ini juga memicu loadUser di atas, yang mengambil ulang data dari server.
   */
  const handleUpdateLocalUser = (newData) => {
    const updatedUser = { ...user, ...newData };
    setUser(updatedUser);
    localStorage.setItem("user", JSON.stringify(updatedUser));
    window.dispatchEvent(new Event("auth-change"));
  };

  return (
    <div className="h-screen flex relative overflow-hidden bg-[#e6eef8] dark:bg-[#0b1120] transition-colors duration-500">
      
      {/* Ambient Glow Effects - Unified Background Atmosphere */}
      <div className="fixed inset-0 pointer-events-none z-0 overflow-hidden">
        <div className="absolute top-[-15%] right-[-10%] w-[60%] h-[60%] bg-blue-400/10 dark:bg-blue-500/5 blur-[140px] rounded-full transition-colors duration-500" />
        <div className="absolute bottom-[-15%] left-[-10%] w-[50%] h-[50%] bg-blue-600/5 dark:bg-blue-700/5 blur-[120px] rounded-full transition-colors duration-500" />
        <div className="absolute top-[40%] left-[10%] w-[30%] h-[30%] bg-blue-500/5 dark:bg-blue-600/5 blur-[100px] rounded-full transition-colors duration-500" />
      </div>

      {/* Sidebar Wrapper - Exact spacing match across all pages */}
      <div
        className={`transition-all duration-300 relative z-20 ${
          sidebarOpen ? "w-[280px]" : "w-[80px]"
        }`}
      >
        {/* cloneElement: salin elemen sidebar dari halaman sambil menambahkan props user, isOpen, setIsOpen, onOpenProfile. */}
        {sidebar && React.cloneElement(sidebar, {
          onOpenProfile: () => setShowProfile(true),
          user: user,
          isOpen: sidebarOpen,
          setIsOpen: setSidebarOpen
        })}
      </div>

      {/* Main Content Area - Immersive Glass Panel */}
      <div className="flex-1 relative z-10 overflow-hidden">
        <div className="h-full flex flex-col bg-white/70 dark:bg-slate-900/70 backdrop-blur-md rounded-2xl shadow-lg min-h-0 overflow-hidden relative border border-white/20 dark:border-slate-800/50 transition-colors duration-500">
          
          {/* Internal Header (if provided and not hidden) */}
          {!hideHeader && header && (
            <div className="flex-none border-b border-gray-200/60 dark:border-slate-800/60 transition-colors duration-300">
              {/* Header juga di-clone agar tombolnya bisa membuka modal langganan, login, dan profil milik AppShell. */}
              {React.cloneElement(header, {
                onOpenSubscription: () => setShowSubscription(true),
                onOpenAuth: (mode) => setAuthMode(mode || "login"),
                onOpenProfile: () => setShowProfile(true)
              })}
            </div>
          )}

          {/* Page Content Scroll Area */}
          <div className="flex-1 overflow-auto custom-scrollbar relative z-10">
            {children}
          </div>

        </div>
      </div>

      {/* Akun baru wajib menyetujui S&K dan Kebijakan Privasi sebelum memakai aplikasi */}
      {!isAdmin && <TermsConsentGate user={user} />}

      {/* MODAL SYSTEM */}
      {/* Urutan pilihan: customModals (jika ada) → modal admin (isAdmin) → modal pengguna biasa (profil, langganan, login). */}
      {customModals ? (
        customModals
      ) : (
        isAdmin ? (
          <AdminProfileModal
            isOpen={showProfile}
            onClose={() => setShowProfile(false)}
            userData={user || {}}
            updateLocalUser={handleUpdateLocalUser}
          />
        ) : (
          <>
            <ProfileModal 
              isOpen={showProfile} 
              onClose={() => setShowProfile(false)} 
              user={user} 
            />

            {showSubscription && (
              <SubscriptionList 
                user={user}
                onComplete={() => setShowSubscription(false)} 
              />
            )}

            <AuthModal
              isOpen={!!authMode}
              initialMode={authMode || "login"}
              onClose={() => setAuthMode(null)}
              onLoginSuccess={(userData) => {
                setUser(userData);
                setAuthMode(null);
              }}
            />
          </>
        )
      )}
    </div>
  );
}
