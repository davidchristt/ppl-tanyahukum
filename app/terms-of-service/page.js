// app/terms-of-service/page.js — halaman Syarat dan Ketentuan (URL "/terms-of-service").
// Server Component (tidak ada "use client"); isi teksnya diambil dari komponen LegalDocument.
import LegalDocument from "@/components/features/legal/LegalDocument";

// Judul tab browser & deskripsi untuk mesin pencari khusus halaman ini.
export const metadata = {
  title: "Syarat dan Ketentuan · TanyaHukum",
  description: "Syarat dan Ketentuan Layanan TanyaHukum: penggunaan layanan, batasan informasi hukum AI, paket dan pembayaran, serta tanggung jawab pengguna.",
};

/**
 * [TermsOfServicePage] — Menampilkan dokumen Syarat dan Ketentuan layanan.
 * Dipakai oleh: URL "/terms-of-service" (dibuka otomatis oleh Next.js).
 * Alur:
 *  1. Merender <LegalDocument type="terms" />; komponen itu yang memilih teks syarat & ketentuan.
 */
export default function TermsOfServicePage() {
  return <LegalDocument type="terms" />;
}
