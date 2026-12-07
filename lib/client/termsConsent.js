import { useEffect, useState } from "react";

// Persetujuan Syarat & Ketentuan dan Kebijakan Privasi untuk akun BARU.
// Disimpan di browser (per akun): "accepted" setelah pengguna mencentang & menyetujui, atau
// "exempt" untuk akun yang dibuat sebelum fitur ini ada (tidak perlu menyetujui).

// Akun yang dibuat sejak waktu ini wajib menyetujui sebelum memakai aplikasi.
export const TERMS_REQUIRED_SINCE = Date.parse("2026-11-29T00:00:00+07:00");
// Versi dokumen yang disetujui (tanggal berlaku di legalContent.js)
export const TERMS_VERSION = "2026-10-27";
export const TERMS_EVENT = "terms-change";

const storageKey = (userId) => `tanyahukum_terms_${userId}`;

export function requiresConsent(createdAt, since = TERMS_REQUIRED_SINCE) {
  const created = Date.parse(createdAt);
  return Number.isFinite(created) && created >= since;
}

// "accepted" | "exempt" | null
export function storedTermsStatus(userId) {
  try {
    return JSON.parse(localStorage.getItem(storageKey(userId)) || "null")?.status ?? null;
  } catch {
    return null;
  }
}

export function saveTermsStatus(userId, status) {
  try {
    localStorage.setItem(storageKey(userId), JSON.stringify({ status, version: TERMS_VERSION, at: new Date().toISOString() }));
  } catch {}
  window.dispatchEvent(new Event(TERMS_EVENT));
}

// true bila akun ini sudah menyetujui atau tidak perlu menyetujui (tur pengenalan boleh tampil)
export function useTermsSettled(userId) {
  const [settled, setSettled] = useState(false);
  useEffect(() => {
    const check = () => setSettled(Boolean(userId) && Boolean(storedTermsStatus(userId)));
    check();
    window.addEventListener(TERMS_EVENT, check);
    return () => window.removeEventListener(TERMS_EVENT, check);
  }, [userId]);
  return settled;
}
