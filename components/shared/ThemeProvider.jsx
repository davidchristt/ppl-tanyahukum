"use client";
// File ini mengatur TEMA aplikasi (terang / gelap).
// Isinya: ThemeProvider (pembungkus yang menyimpan tema) dan useTheme (hook untuk membaca/mengganti tema).
// Tema disimpan di localStorage agar tetap diingat saat halaman dibuka ulang.

import { createContext, useContext, useEffect, useState } from "react";

// Context = "kotak bersama" yang isinya bisa dibaca komponen mana saja di bawah ThemeProvider,
// tanpa harus mengoper props satu per satu.
const ThemeContext = createContext();

/**
 * ThemeProvider — pembungkus yang menyimpan tema aktif dan membagikannya ke seluruh aplikasi.
 * Dipakai oleh: app/layout.js (membungkus seluruh isi halaman).
 * Props:
 *  - children: semua komponen di dalamnya (seluruh aplikasi).
 * State:
 *  - theme: tema yang sedang aktif, "light" atau "dark".
 *  - mounted: true setelah komponen tampil di browser (dipakai untuk menghindari tampilan
 *    yang berbeda antara server dan browser).
 * Alur:
 *  1. Saat pertama tampil, baca tema tersimpan dari localStorage.
 *  2. Pasang/lepas class "dark" pada tag <html> agar style gelap Tailwind aktif.
 *  3. Bagikan { theme, toggleTheme, mounted } lewat ThemeContext.
 */
export function ThemeProvider({ children }) {
  const [theme, setTheme] = useState("light");
  const [mounted, setMounted] = useState(false);

  // useEffect dengan array dependensi kosong [] = hanya jalan SEKALI saat komponen pertama tampil.
  // localStorage hanya ada di browser, jadi dibaca di sini (bukan saat render di server).
  useEffect(() => {
    setMounted(true);
    const stored = localStorage.getItem("theme");
    if (stored === "dark" || stored === "light") {
      setTheme(stored);
      if (stored === "dark") {
        document.documentElement.classList.add("dark");
      } else {
        document.documentElement.classList.remove("dark");
      }
    } else {
      // Default to light
      setTheme("light");
      document.documentElement.classList.remove("dark");
    }
  }, []);

  /**
   * toggleTheme — mengganti tema ke nilai baru ("light"/"dark") dan menyimpannya.
   * Dipakai oleh: ProfileModal.jsx dan AdminProfileModal.jsx (pengaturan tema) lewat useTheme().
   * Alur:
   *  1. Ubah state theme.
   *  2. Simpan ke localStorage supaya diingat saat buka ulang.
   *  3. Tambah/hapus class "dark" di <html>.
   * Catatan: walau namanya "toggle", fungsi ini MENERIMA tema tujuan, bukan sekadar membalik.
   */
  const toggleTheme = (newTheme) => {
    setTheme(newTheme);
    localStorage.setItem("theme", newTheme);
    if (newTheme === "dark") {
      document.documentElement.classList.add("dark");
    } else {
      document.documentElement.classList.remove("dark");
    }
  };

  return (
    <ThemeContext.Provider value={{ theme, toggleTheme, mounted }}>
      {children}
    </ThemeContext.Provider>
  );
}

/**
 * useTheme — custom hook untuk mengambil { theme, toggleTheme, mounted } dari ThemeContext.
 * Dipakai oleh: ProfileModal.jsx, AdminProfileModal.jsx, AdminChart.jsx.
 * Alur:
 *  1. Panggil useContext(ThemeContext) dan kembalikan isinya.
 * Catatan: hanya berfungsi di komponen yang berada di dalam <ThemeProvider>.
 */
export function useTheme() {
  return useContext(ThemeContext);
}
