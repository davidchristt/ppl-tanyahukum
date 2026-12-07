import { findUnverifiedCitations, unverifiedCitationNote, consultationNote } from "@/lib/legalGuardrails";
import { quotaStatus } from "@/lib/subscription";

// Pesan & aturan yang dipakai bersama mode streaming dan mode JSON.

export const QUOTA_ERROR_MESSAGE = "Kuota semua model AI sedang habis atau mencapai batas penggunaan. Silakan coba lagi beberapa menit lagi.";
export const GENERIC_ERROR_MESSAGE = "Terjadi kesalahan pada server saat memproses pertanyaan hukum.";

// Kuota pertanyaan pengguna setelah pertanyaan ini tercatat (frontend memberi peringatan ≥ 70%)
export const quotaAfterAnswer = (q) => (q ? quotaStatus(q.used + 1, q.limit) : null);

// Catatan guardrail yang ditambahkan server setelah jawaban selesai (tidak bergantung model)
export function guardrailNotes(answer, { questionType, docTitles }) {
  const unverified = findUnverifiedCitations(answer, docTitles);
  return {
    text: unverifiedCitationNote(unverified) + consultationNote(answer, questionType),
    unverifiedCount: unverified.length,
  };
}
