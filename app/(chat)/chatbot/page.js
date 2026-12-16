"use client";
// app/(chat)/chatbot/page.js — halaman utama chatbot hukum (URL "/chatbot").
// "(chat)" adalah ROUTE GROUP: nama berkurung tidak ikut di URL.
// Client Component ("use client") karena memakai useState, useEffect, localStorage, dan event window.
// Halaman "/" juga langsung dialihkan ke sini (lihat app/page.js).

import { useState, useEffect } from "react";

import Sidebar from "@/components/layout/Sidebar";
import ChatArea from "@/components/features/chat/ChatArea";

// SUBSCRIPTION
import AboutModal from "@/components/features/about/AboutModal";
import AppShell from "@/components/layout/AppShell";
import OnboardingTour from "@/components/features/onboarding/OnboardingTour";

import { getProfile } from "@/lib/client/profile";
import { useTermsSettled } from "@/lib/client/termsConsent";

/**
 * [ChatbotPage] — Halaman percakapan dengan AI hukum: sidebar riwayat + area chat.
 * Dipakai oleh: URL "/chatbot" (dan "/" yang di-redirect ke sini).
 * State:
 *  - isOpen: true = sidebar terbuka lebar, false = sidebar diciutkan.
 *  - user: data user login dari localStorage (null = tamu / belum login).
 *  - showToast: true = notifikasi kecil "Berhasil" sedang tampil di pojok kanan atas.
 * Alur:
 *  1. Baca user dari localStorage, dan baca ulang setiap ada event "auth-change" (login/logout).
 *  2. Dengarkan event "show-toast" untuk memunculkan toast selama 2,5 detik.
 *  3. Render AppShell tanpa header (ChatArea punya header sendiri) berisi:
 *     AboutModal, OnboardingTour (tur pengenalan), dan ChatArea.
 *  4. Bila AboutModal/ChatArea minta form login, kirim event "open-auth" ke window;
 *     AppShell yang mendengarkan event itu lalu membuka AuthModal.
 * Catatan: getProfile di-import tapi tidak dipakai di file ini. Event "show-toast" hanya
 *  didengarkan di sini; saat ini tidak ditemukan kode lain yang mengirim event tersebut.
 */
export default function ChatbotPage() {
  const [isOpen, setIsOpen] = useState(true);

  // AUTH
  const [user, setUser] = useState(null);
  const [showToast, setShowToast] = useState(false);
  // Tur pengenalan baru ditawarkan setelah S&K dan Kebijakan Privasi disetujui (TermsConsentGate)
  // useTermsSettled = custom hook dari lib/client/termsConsent.js; bernilai true bila user ini sudah
  // menyetujui S&K. "user?.id" = ambil id hanya jika user tidak null (optional chaining).
  const termsSettled = useTermsSettled(user?.id);

  // ==============================
  // LOAD USER (API BASED)
  // ==============================
  // useEffect dengan [] = jalan sekali saat halaman muncul.
  useEffect(() => {
    /**
     * [loadUser] — Membaca data user dari localStorage lalu menyimpannya ke state "user".
     * Dipakai oleh: useEffect ini (sekali di awal) dan setiap event window "auth-change".
     * Alur:
     *  1. Ambil string "user" dari localStorage; jika tidak ada → user = null (tamu).
     *  2. Ubah string JSON jadi objek; jika JSON rusak → user = null.
     */
    const loadUser = () => {
      const stored = localStorage.getItem("user");

      if (!stored) {
        setUser(null);
        return;
      }

      try {
        const parsed = JSON.parse(stored);
        setUser(parsed);
      } catch {
        setUser(null);
      }
    };

    loadUser();

    // "auth-change" dikirim (dispatch) oleh form login/register, Header, Sidebar, dll.
    // saat user login/logout, supaya halaman ini ikut memperbarui data user.
    window.addEventListener("auth-change", loadUser);

    // Fungsi "cleanup": dijalankan saat halaman ditinggalkan, agar listener tidak menumpuk.
    return () => {
      window.removeEventListener("auth-change", loadUser);
    };
  }, []);

  // Effect kedua: mendengarkan event "show-toast" untuk menampilkan notifikasi singkat.
  useEffect(() => {
    /**
     * [handleToast] — Memunculkan toast "Berhasil" lalu menyembunyikannya otomatis.
     * Dipakai oleh: listener event window "show-toast".
     * Alur:
     *  1. showToast = true (toast tampil).
     *  2. Setelah 2500 ms (2,5 detik), showToast = false (toast hilang).
     */
    const handleToast = () => {
      setShowToast(true);
      setTimeout(() => setShowToast(false), 2500);
    };

    window.addEventListener("show-toast", handleToast);

    return () => {
      window.removeEventListener("show-toast", handleToast);
    };
  }, []);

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
      hideHeader={true} // ChatArea has its own specific Header logic for now
    >
      {/* onOpenAuth: mengirim CustomEvent "open-auth" berisi mode ("login"/"register");
          AppShell menangkap event ini lalu membuka popup AuthModal. */}
      <AboutModal onOpenAuth={(mode) => window.dispatchEvent(new CustomEvent("open-auth", { detail: { mode: mode || "login" } }))} />
      
      {/* Tur pengenalan hanya diberi data user bila S&K sudah disetujui; selain itu diberi null. */}
      <OnboardingTour user={termsSettled ? user : null} />

      <ChatArea
        user={user}
        onOpenAuth={(mode) => window.dispatchEvent(new CustomEvent("open-auth", { detail: { mode: mode || "login" } }))}
      />


      {/* ================= TOAST ================= */}
      {showToast && (
        <div className="fixed top-6 right-6 z-50">
          <div className="bg-white border border-green-200 shadow-xl rounded-xl px-5 py-4 flex items-center gap-3">
            
            <div className="w-6 h-6 rounded-full bg-green-500 flex items-center justify-center text-white text-sm">
              ✓
            </div>

            <div>
              <p className="text-sm font-semibold text-gray-900">
                Berhasil
              </p>
              <p className="text-xs text-gray-500">
                Aksi berhasil dilakukan
              </p>
            </div>

          </div>
        </div>
      )}
    </AppShell>
  );
}