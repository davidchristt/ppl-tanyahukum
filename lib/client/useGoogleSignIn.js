"use client";

// ============================================================
// lib/client/useGoogleSignIn.js — custom hook untuk memasang tombol "Sign in with Google".
// Memuat script resmi Google (sekali saja), menyiapkan login Google, lalu
// menggambar tombolnya di elemen HTML dengan id tertentu.
// ============================================================

import { useEffect } from "react";

// Module-level singletons to prevent multiple script loads and initialize() calls
// (Variabel di luar fungsi = nilainya dibagi bersama oleh semua komponen yang memakai hook ini.)
// scriptLoaded: script Google sudah dimuat? initialized: google...initialize() sudah dipanggil?
// activeCallback: fungsi milik komponen yang sedang tampil, dipanggil saat login Google berhasil.
let scriptLoaded = false;
let initialized = false;
let activeCallback = null;

/**
 * loadScript — memuat script Google Identity Services ke halaman (hanya sekali).
 * Dipakai oleh: useGoogleSignIn (file ini).
 * Alur:
 *  1. Jika sudah pernah dimuat (scriptLoaded), langsung selesai.
 *  2. Jika tag <script> Google sudah ada di halaman, tandai sudah dimuat dan selesai.
 *  3. Jika belum, buat tag <script> baru, tempel ke <body>, dan tunggu sampai onload
 *     (Promise baru "selesai" setelah script benar-benar termuat).
 */
function loadScript() {
  if (scriptLoaded) return Promise.resolve();

  const existing = document.querySelector('script[src*="accounts.google.com/gsi"]');
  if (existing) {
    scriptLoaded = true;
    return Promise.resolve();
  }

  return new Promise((resolve) => {
    const script = document.createElement("script");
    script.src = "https://accounts.google.com/gsi/client";
    script.async = true;
    script.defer = true;
    script.onload = () => {
      scriptLoaded = true;
      resolve();
    };
    document.body.appendChild(script);
  });
}

/**
 * useGoogleSignIn — custom hook untuk menampilkan tombol login Google di sebuah elemen.
 * Dipakai oleh: components/features/auth/LoginForm.jsx dan RegisterForm.jsx
 * Parameter:
 *  - onCredential: fungsi yang dipanggil Google setelah pengguna memilih akun
 *    (menerima response berisi token kredensial).
 *  - buttonContainerId: id elemen HTML tempat tombol digambar (bawaan "google-btn").
 *  - buttonOptions: pengaturan tampilan tombol tambahan (menimpa bawaan).
 * Alur:
 *  1. Saat komponen pertama tampil: simpan onCredential, muat script Google.
 *  2. Panggil google.accounts.id.initialize SATU KALI saja (dengan client_id dari env).
 *  3. Gambar tombol Google di elemen dengan id buttonContainerId (jika elemennya ada).
 *  4. Saat komponen dilepas, kosongkan activeCallback.
 *  5. Effect kedua menjaga activeCallback selalu memakai versi onCredential terbaru.
 * Catatan: initialize hanya boleh sekali, sehingga callback Google diarahkan lewat
 *  variabel activeCallback agar bisa "diganti" tanpa initialize ulang.
 */
export function useGoogleSignIn({ onCredential, buttonContainerId = "google-btn", buttonOptions = {} }) {
  // Array dependensi kosong [] → effect ini hanya jalan sekali saat komponen pertama kali tampil
  useEffect(() => {
    activeCallback = onCredential;

    loadScript().then(() => {
      if (!window.google) return;

      if (!initialized) {
        window.google.accounts.id.initialize({
          client_id: process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID,
          callback: (response) => activeCallback?.(response),
        });
        initialized = true;
      }

      const btnContainer = document.getElementById(buttonContainerId);
      if (btnContainer) {
        window.google.accounts.id.renderButton(btnContainer, {
          theme: "outline",
          size: "large",
          width: "320",
          shape: "pill",
          ...buttonOptions,
        });
      }
    });

    // Cleanup saat komponen dilepas: jangan panggil callback komponen yang sudah tidak tampil
    return () => {
      activeCallback = null;
    };
  }, []);

  // Keep activeCallback in sync with latest closure (e.g. when router/state changes)
  useEffect(() => {
    activeCallback = onCredential;
  }, [onCredential]);
}
