// File ini berisi AdminHeader: bilah atas untuk halaman panel admin.
// Menampilkan ikon + judul halaman admin yang sedang dibuka (berdasarkan alamat URL).
import { useRouter, usePathname } from "next/navigation";

/**
 * AdminHeader — bilah atas halaman admin (ikon, judul, dan teks "Panel Administrasi").
 * Dipakai oleh: app/admin/(dashboardAdmin)/page.js, app/admin/data/page.js,
 *   app/admin/manage-user/page.js (sebagai prop header di AppShell).
 * Props: tidak memakai props (AppShell tetap menyuntikkan onOpenSubscription dll. lewat
 *   cloneElement, tetapi diabaikan di sini).
 * State: tidak ada.
 * Alur:
 *  1. Baca pathname (alamat halaman saat ini).
 *  2. getHeaderInfo memilih judul & ikon yang cocok.
 *  3. Tampilkan judul & ikon.
 * Catatan: variabel router dibuat tetapi tidak dipakai.
 */
export default function AdminHeader() {
  const router = useRouter();
  const pathname = usePathname();

  /**
   * getHeaderInfo — memilih judul dan ikon header berdasarkan pathname.
   * Dipakai oleh: AdminHeader (langsung di bawah).
   * Alur:
   *  1. Cek apakah pathname mengandung "/profile", "/data", atau "/manage-user" (urutan berpengaruh).
   *  2. Jika tidak ada yang cocok → judul default "Dashboard Statistik".
   * Catatan: tanda ?. (optional chaining) mencegah error jika pathname masih kosong.
   */
  const getHeaderInfo = () => {
    if (pathname?.includes("/profile")) return { title: "Profil Admin", icon: "/icons/profile.svg" };
    if (pathname?.includes("/data")) return { title: "Pusat Data Hukum", icon: "/icons/pusatDataSidebar.svg" };
    if (pathname?.includes("/manage-user")) return { title: "Manage User", icon: "/icons/manageUser.svg" };
    
    return { title: "Dashboard Statistik", icon: "/icons/dashboardStatistik.svg" }; 
  };

  const { title, icon } = getHeaderInfo();

  return (
    <div className="w-full flex items-center justify-between px-4 py-3 h-20 transition-all">
      
      {/* LEFT - Identity Section */}
      <div className="flex items-center gap-3">
        <div className="w-10 h-10 bg-blue-50 dark:bg-blue-900/20 rounded-xl flex items-center justify-center border border-blue-100 dark:border-blue-800 shadow-sm transition-all">
          <img src={icon} className="w-6 h-6 object-contain transition-all" alt="icon" />
        </div>
        <div>
          <h1 className="text-lg font-black text-gray-900 dark:text-white tracking-tight leading-none mb-1 transition-colors">
            {title}
          </h1>
          <p className="text-[10px] font-bold text-gray-400 dark:text-gray-500 uppercase tracking-[0.2em] transition-colors">Panel Administrasi</p>
        </div>
      </div>

      {/* RIGHT - Actions Section (Optional placeholder if needed in future) */}
      <div className="flex items-center gap-3">
        {/* Profile removed to prevent redundancy with Sidebar footer */}
      </div>
    </div>
  );
}