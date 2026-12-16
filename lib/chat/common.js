// lib/chat/common.js — bagian bersama mode streaming (streamChat.js) dan mode JSON (jsonChat.js):
// pesan error standar, hitungan kuota setelah menjawab, dan catatan guardrail di akhir jawaban.
// Posisi dalam alur RAG: langkah TERAKHIR, setelah model selesai menjawab dan sebelum riwayat disimpan.
import { findUnverifiedCitations, unverifiedCitationNote, consultationNote } from "@/lib/legalGuardrails";
import { quotaStatus } from "@/lib/subscription";

// Pesan & aturan yang dipakai bersama mode streaming dan mode JSON.

// Dikirim bila SEMUA model gagal dan error terakhir berjenis "limit" (kuota penyedia AI habis).
export const QUOTA_ERROR_MESSAGE = "Kuota semua model AI sedang habis atau mencapai batas penggunaan. Silakan coba lagi beberapa menit lagi.";
// Dikirim untuk kegagalan lain (model error, bug, dsb.).
export const GENERIC_ERROR_MESSAGE = "Terjadi kesalahan pada server saat memproses pertanyaan hukum.";

// Kuota pertanyaan pengguna setelah pertanyaan ini tercatat (frontend memberi peringatan ≥ 70%)
/**
 * quotaAfterAnswer — Menghitung status kuota harian pengguna SETELAH pertanyaan ini ikut dihitung.
 * Dipakai oleh: lib/chat/streamChat.js (event "done") dan lib/chat/jsonChat.js (respons JSON).
 * Parameter:
 *  - q: { used, limit } yang dihitung app/api/chat/route.js SEBELUM pertanyaan ini (null untuk PRO).
 * Alur: used + 1 (pertanyaan barusan) lalu diteruskan ke quotaStatus() di lib/subscription.js.
 * Mengembalikan: { used, limit, remaining, warning, resetsAt } atau null.
 */
export const quotaAfterAnswer = (q) => (q ? quotaStatus(q.used + 1, q.limit) : null);

// Catatan guardrail yang ditambahkan server setelah jawaban selesai (tidak bergantung model)
/**
 * guardrailNotes — Membuat teks catatan tambahan yang ditempel server di akhir jawaban AI.
 * Dipakai oleh: completeAnswer() di lib/chat/streamChat.js dan answerJson() di lib/chat/jsonChat.js.
 * Parameter:
 *  - answer: teks jawaban AI.
 *  - questionType: "umum"/"spesifik".
 *  - docTitles: judul dokumen yang benar-benar dibaca AI.
 * Alur:
 *  1. Cari kutipan sumber yang tidak ada di dokumen (findUnverifiedCitations).
 *  2. Gabungkan catatan "sumber tidak terverifikasi" + catatan konsultasi (khusus pertanyaan spesifik).
 * Mengembalikan: { text: string catatan (bisa kosong), unverifiedCount: jumlah kutipan tak terverifikasi }.
 */
export function guardrailNotes(answer, { questionType, docTitles }) {
  const unverified = findUnverifiedCitations(answer, docTitles);
  return {
    text: unverifiedCitationNote(unverified) + consultationNote(answer, questionType),
    unverifiedCount: unverified.length,
  };
}
