// app/privacy-policy/page.js — halaman Kebijakan Privasi (URL "/privacy-policy").
// Server Component (tidak ada "use client"); isi teksnya diambil dari komponen LegalDocument.
import LegalDocument from "@/components/features/legal/LegalDocument";

// Judul tab browser & deskripsi untuk mesin pencari khusus halaman ini.
export const metadata = {
  title: "Kebijakan Privasi · TanyaHukum",
  description: "Kebijakan Privasi TanyaHukum: data yang dikumpulkan, penggunaannya, pihak ketiga, cookie, dan hak Anda atas data pribadi.",
};

/**
 * [PrivacyPolicyPage] — Menampilkan dokumen Kebijakan Privasi.
 * Dipakai oleh: URL "/privacy-policy" (dibuka otomatis oleh Next.js).
 * Alur:
 *  1. Merender <LegalDocument type="privacy" />; komponen itu yang memilih teks privasi.
 */
export default function PrivacyPolicyPage() {
  return <LegalDocument type="privacy" />;
}
