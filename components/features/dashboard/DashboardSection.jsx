"use client";

// File ini berisi DashboardSection: pembungkus yang membuat isinya muncul perlahan
// (fade-in + naik sedikit) setelah jeda tertentu. Murni efek animasi.

import { useEffect, useState } from "react";

/**
 * DashboardSection — pembungkus animasi "muncul bertahap" untuk bagian-bagian dashboard.
 * Dipakai oleh: app/(dashboard)/dashboard/page.js dan app/admin/(dashboardAdmin)/page.js.
 * Props:
 *  - children: isi yang dibungkus.
 *  - delay: jeda (milidetik) sebelum isi mulai tampil. Beda delay → bagian muncul berurutan.
 *  - className: class CSS tambahan dari pemanggil.
 * State:
 *  - isVisible: false = transparan & sedikit di bawah; true = tampil penuh di posisi normal.
 * Alur:
 *  1. Pasang timer setTimeout selama "delay" ms.
 *  2. Setelah timer selesai → isVisible = true → class CSS berubah → transisi animasi berjalan.
 */
export default function DashboardSection({ children, delay = 0, className = "" }) {
  const [isVisible, setIsVisible] = useState(false);

  // Dependensi [delay]: timer dipasang ulang bila delay berubah.
  // Cleanup clearTimeout: batalkan timer jika komponen hilang sebelum waktunya.
  useEffect(() => {
    const timer = setTimeout(() => {
      setIsVisible(true);
    }, delay);
    return () => clearTimeout(timer);
  }, [delay]);

  return (
    <div 
      className={`transition-all duration-700 ease-out ${className} ${
        isVisible 
          ? "opacity-100 translate-y-0" 
          : "opacity-0 translate-y-4"
      }`}
    >
      {children}
    </div>
  );
}
