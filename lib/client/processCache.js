// ==============================
// CACHE PROSES JAWABAN AI (di browser)
// Proses (tahap, dokumen, ringkasan berpikir AI) tidak disimpan di database.
// Disimpan di localStorage agar tetap bisa dilihat setelah refresh / saat membuka riwayat
// di browser yang sama. Dihapus saat logout & hapus akun (lihat lib/client/profile.js).
// ==============================

const STORAGE_KEY = "tanyahukum_process_cache";
const MAX_ENTRIES = 50;

// Hash sederhana (djb2) dari isi jawaban → kunci pencocokan jawaban di riwayat
/**
 * hashText — mengubah teks panjang menjadi kode pendek yang (hampir) unik.
 * Dipakai oleh: keyFor (file ini).
 * Alur:
 *  1. Mulai dari angka 5381, lalu untuk setiap huruf: kalikan 33 dan tambah kode hurufnya.
 *  2. "| 0" menjaga angka tetap bilangan bulat 32-bit; ">>> 0" menjadikannya positif.
 *  3. Ubah ke teks basis 36 (angka + huruf) agar pendek.
 * Catatan: teks yang sama selalu menghasilkan kode yang sama — itulah yang dibutuhkan.
 */
function hashText(text) {
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h << 5) + h + text.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

/**
 * keyFor — membuat kunci cache dari id chat + hash isi jawaban, contoh "abc123:1x9kq".
 * Dipakai oleh: saveProcess dan getProcess (file ini).
 * Alur:
 *  1. Gabungkan chatId, titik dua, dan hashText(answer).
 */
const keyFor = (chatId, answer) => `${chatId}:${hashText(answer || "")}`;

/**
 * readCache — membaca seluruh isi cache proses dari localStorage.
 * Dipakai oleh: saveProcess dan getProcess (file ini).
 * Alur:
 *  1. Ambil teks dari localStorage (atau "{}" bila belum ada) lalu ubah ke objek.
 *  2. Jika teksnya rusak/tidak bisa dibaca, kembalikan objek kosong {}.
 */
function readCache() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}");
  } catch {
    return {};
  }
}

/**
 * saveProcess — menyimpan data "proses" sebuah jawaban AI ke localStorage.
 * Dipakai oleh: components/features/chat/ChatArea.jsx (setelah jawaban selesai)
 * Alur:
 *  1. Jika chatId, answer, atau process kosong → tidak melakukan apa-apa.
 *  2. Baca cache, tambahkan entri baru { process, at: waktu sekarang }.
 *  3. Urutkan dari yang terbaru, ambil maksimal MAX_ENTRIES (50) entri, simpan kembali.
 * Catatan: kesalahan (mis. localStorage penuh) sengaja diabaikan.
 */
export function saveProcess(chatId, answer, process) {
  if (!chatId || !answer || !process) return;
  try {
    const cache = readCache();
    cache[keyFor(chatId, answer)] = { process, at: Date.now() };

    // Simpan maksimal MAX_ENTRIES proses terbaru
    const entries = Object.entries(cache).sort((a, b) => b[1].at - a[1].at).slice(0, MAX_ENTRIES);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    // localStorage penuh / diblokir → proses hanya tampil selama sesi ini
  }
}

/**
 * getProcess — mengambil data proses yang pernah disimpan untuk jawaban tertentu.
 * Dipakai oleh: components/features/chat/ChatArea.jsx (saat memuat riwayat chat)
 * Alur:
 *  1. Jika chatId/answer kosong → null.
 *  2. Cari di cache memakai kunci keyFor(chatId, answer); kembalikan process atau null.
 */
export function getProcess(chatId, answer) {
  if (!chatId || !answer) return null;
  return readCache()[keyFor(chatId, answer)]?.process || null;
}

/**
 * clearProcessCache — menghapus seluruh cache proses dari localStorage.
 * Dipakai oleh: lib/client/profile.js (logout, deleteAccount) dan lib/client/chat.js (deleteAllChats)
 * Alur:
 *  1. Hapus kunci STORAGE_KEY; error (mis. localStorage diblokir) diabaikan.
 */
export function clearProcessCache() {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {}
}
