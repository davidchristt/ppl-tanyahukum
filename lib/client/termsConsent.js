import { useEffect, useState } from "react";

// Persetujuan Syarat & Ketentuan dan Kebijakan Privasi untuk akun BARU.
// Disimpan di browser (per akun): "accepted" setelah pengguna mencentang & menyetujui, atau
// "exempt" untuk akun yang dibuat sebelum fitur ini ada (tidak perlu menyetujui).

// Akun yang dibuat sejak waktu ini wajib menyetujui sebelum memakai aplikasi.
export const TERMS_REQUIRED_SINCE = Date.parse("2026-11-29T00:00:00+07:00");
// Versi dokumen yang disetujui (tanggal berlaku di legalContent.js)
export const TERMS_VERSION = "2026-10-27";
export const TERMS_EVENT = "terms-change";

/**
 * storageKey — membuat nama kunci localStorage khusus untuk satu akun, mis. "tanyahukum_terms_123".
 * Dipakai oleh: storedTermsStatus dan saveTermsStatus (file ini).
 */
const storageKey = (userId) => `tanyahukum_terms_${userId}`;

/**
 * requiresConsent — mengecek apakah akun WAJIB menyetujui S&K (karena termasuk akun baru).
 * Dipakai oleh: components/features/legal/TermsConsentGate.jsx
 * Alur:
 *  1. Ubah tanggal pembuatan akun (createdAt) menjadi angka waktu.
 *  2. Kembalikan true bila tanggalnya valid DAN sama/lebih baru dari batas `since`
 *     (bawaan: TERMS_REQUIRED_SINCE). Tanggal tidak valid → false.
 */
export function requiresConsent(createdAt, since = TERMS_REQUIRED_SINCE) {
  const created = Date.parse(createdAt);
  return Number.isFinite(created) && created >= since;
}

// "accepted" | "exempt" | null
/**
 * storedTermsStatus — membaca status persetujuan S&K akun ini dari localStorage.
 * Dipakai oleh: components/features/legal/TermsConsentGate.jsx dan useTermsSettled (file ini).
 * Alur:
 *  1. Ambil teks JSON dari localStorage dengan kunci storageKey(userId).
 *  2. Kembalikan field status-nya ("accepted"/"exempt"), atau null bila belum ada / rusak.
 */
export function storedTermsStatus(userId) {
  try {
    return JSON.parse(localStorage.getItem(storageKey(userId)) || "null")?.status ?? null;
  } catch {
    return null;
  }
}

/**
 * saveTermsStatus — menyimpan status persetujuan S&K akun ini ke localStorage.
 * Dipakai oleh: components/features/legal/TermsConsentGate.jsx
 * Alur:
 *  1. Simpan { status, version: TERMS_VERSION, at: waktu sekarang } dalam bentuk teks JSON.
 *  2. Kirim event TERMS_EVENT ("terms-change") agar hook useTermsSettled ikut diperbarui.
 */
export function saveTermsStatus(userId, status) {
  try {
    localStorage.setItem(storageKey(userId), JSON.stringify({ status, version: TERMS_VERSION, at: new Date().toISOString() }));
  } catch {}
  window.dispatchEvent(new Event(TERMS_EVENT));
}

// true bila akun ini sudah menyetujui atau tidak perlu menyetujui (tur pengenalan boleh tampil)
/**
 * useTermsSettled — custom hook React: memberi tahu apakah urusan S&K akun ini sudah "beres".
 * Dipakai oleh: app/(chat)/chatbot/page.js
 * State:
 *  - settled: true bila userId ada dan status S&K sudah tersimpan ("accepted" atau "exempt").
 * Alur:
 *  1. Saat userId berubah, cek status dari localStorage dan simpan ke state settled.
 *  2. Dengarkan event "terms-change" supaya nilai ikut berubah begitu pengguna menyetujui.
 *  3. Saat komponen dilepas / userId berganti, hapus pendengar event (cleanup).
 */
export function useTermsSettled(userId) {
  const [settled, setSettled] = useState(false);
  // Jalan ulang setiap kali userId berubah (lihat array dependensi [userId])
  useEffect(() => {
    const check = () => setSettled(Boolean(userId) && Boolean(storedTermsStatus(userId)));
    check();
    window.addEventListener(TERMS_EVENT, check);
    // Cleanup: lepas pendengar agar tidak menumpuk
    return () => window.removeEventListener(TERMS_EVENT, check);
  }, [userId]);
  return settled;
}
