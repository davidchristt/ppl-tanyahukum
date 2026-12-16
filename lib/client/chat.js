// ============================================================
// lib/client/chat.js — fungsi-fungsi di BROWSER untuk urusan percakapan (chat):
// ambil daftar chat & isinya, ganti nama, hapus, kirim pertanyaan ke AI
// (versi streaming), dan mengingat "chat mana yang sedang dibuka" di localStorage.
// Semua request dikirim ke route API app/api/chat/route.js (dan /api/chat/history).
// ============================================================
import { clearProcessCache } from "./processCache";
import { loadPreferences } from "@/lib/chatPreferences";

// ==============================
// STORAGE KEY (Legacy & Session)
// ==============================
// Nama "laci" di localStorage tempat menyimpan id chat yang sedang aktif/dibuka.
// localStorage = penyimpanan kecil di browser yang tetap ada walau halaman di-refresh.
const ACTIVE_KEY = "active_conversation_id";

// ==============================
// GET ALL CHATS (BACKEND)
// ==============================
/**
 * getConversations — mengambil daftar semua chat milik pengguna (untuk sidebar).
 * Dipakai oleh: components/layout/Sidebar.jsx
 * Alur:
 *  1. Jika userId kosong (belum login), langsung kembalikan array kosong.
 *  2. Kirim GET ke /api/chat?userId=...&type=list.
 *  3. Server membalas { chats: [...] } (urut dari yang terakhir diubah);
 *     kembalikan data.chats, atau [] bila tidak ada.
 * Catatan: res.ok tidak dicek, jadi bila server error (mis. 401) hasilnya [] saja.
 */
export async function getConversations(userId) {
  if (!userId) return [];
  const res = await fetch(`/api/chat?userId=${userId}&type=list`);
  const data = await res.json();
  return data.chats || [];
}

// ==============================
// CREATE NEW CONVERSATION (LOCAL RESET)
// ==============================
/**
 * createNewConversation — memulai chat baru (kosong) di sisi browser saja.
 * Dipakai oleh: components/layout/Sidebar.jsx dan components/features/chat/ChatArea.jsx
 * Alur:
 *  1. Hapus id chat aktif dari localStorage (artinya: tidak ada chat yang dibuka).
 *  2. Kirim event "load-conversation" ke seluruh halaman agar ChatArea & Sidebar memuat ulang.
 *  3. Kembalikan { id: null } — chat baru belum punya id sampai pesan pertama dikirim
 *     (id dibuat oleh server saat itu).
 */
export function createNewConversation() {
  localStorage.removeItem(ACTIVE_KEY);
  // "Teriakan" ke komponen lain: siapa pun yang mendengarkan event ini akan memuat ulang chat
  window.dispatchEvent(new Event("load-conversation"));
  return { id: null };
}

// ==============================
// GET CURRENT ACTIVE ID
// ==============================
/**
 * getCurrentConversationId — membaca id chat yang sedang aktif dari localStorage.
 * Dipakai oleh: components/features/chat/ChatArea.jsx
 * Alur:
 *  1. Ambil nilai dengan kunci ACTIVE_KEY; hasilnya string id atau null bila tidak ada.
 */
export function getCurrentConversationId() {
  return localStorage.getItem(ACTIVE_KEY);
}

// ==============================
// SET ACTIVE
// ==============================
/**
 * setActiveConversation — menyimpan (atau menghapus) id chat aktif di localStorage.
 * Dipakai oleh: components/layout/Sidebar.jsx dan components/features/chat/ChatArea.jsx
 * Alur:
 *  1. Jika id ada → simpan ke localStorage.
 *  2. Jika id kosong/null → hapus kuncinya (tidak ada chat aktif).
 * Catatan: fungsi ini TIDAK mengirim event; pemanggil yang memutuskan perlu memuat ulang atau tidak.
 */
export function setActiveConversation(id) {
  if (id) {
    localStorage.setItem(ACTIVE_KEY, id);
  } else {
    localStorage.removeItem(ACTIVE_KEY);
  }
}

// ==============================
// GET MESSAGES FOR CHAT (BACKEND)
// ==============================
/**
 * getChatMessages — mengambil semua pesan di dalam satu chat (untuk ditampilkan ulang).
 * Dipakai oleh: components/features/chat/ChatArea.jsx
 * Alur:
 *  1. Jika userId atau chatId kosong, kembalikan [].
 *  2. Kirim GET ke /api/chat?userId=...&chatId=...
 *     Server membalas { history: [{ role: "USER" | "AI", content, ... }] }.
 *  3. Ubah setiap pesan ke format yang dipakai tampilan: { role: "user" | "assistant", content }.
 */
export async function getChatMessages(userId, chatId) {
  if (!userId || !chatId) return [];
  const res = await fetch(`/api/chat?userId=${userId}&chatId=${chatId}`);
  const data = await res.json();
  // Database menyimpan peran "AI"/"USER"; tampilan memakai "assistant"/"user"
  return (data.history || []).map(m => ({
    role: m.role.toLowerCase() === "ai" ? "assistant" : "user",
    content: m.content
  }));
}

// ==============================
// RENAME CHAT (BACKEND)
// ==============================
/**
 * renameChat — mengganti judul sebuah chat.
 * Dipakai oleh: components/layout/Sidebar.jsx
 * Alur:
 *  1. Kirim PATCH ke /api/chat dengan body JSON { chatId, title }.
 *  2. Kembalikan balasan server: { success: true, chat } bila berhasil, atau { error } bila gagal.
 * Catatan: tidak melempar error; pemanggil perlu mengecek isi balasan sendiri.
 */
export async function renameChat(chatId, title) {
  const res = await fetch("/api/chat", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chatId, title }),
  });
  return await res.json();
}

// ==============================
// DELETE CHAT (BACKEND)
// ==============================
/**
 * deleteChat — menghapus satu chat.
 * Dipakai oleh: components/layout/Sidebar.jsx
 * Alur:
 *  1. Kirim DELETE ke /api/chat?chatId=...
 *  2. Kembalikan balasan server: { success: true } atau { error }.
 * Catatan: seperti renameChat, fungsi ini tidak melempar error.
 */
export async function deleteChat(chatId) {
  const res = await fetch(`/api/chat?chatId=${chatId}`, {
    method: "DELETE",
  });
  return await res.json();
}

// ==============================
// SEND MESSAGE (STREAMING) — transparansi proses
// Membaca event NDJSON dari /api/chat ({ stream: true }) dan meneruskannya ke onEvent.
// Error sebelum stream dimulai (401/403/429/...) tetap berupa JSON → dilempar seperti sendMessage.
// ==============================
/**
 * sendMessageStream — mengirim pertanyaan ke AI dan menerima jawaban sedikit demi sedikit (streaming).
 * Dipakai oleh: components/features/chat/ChatArea.jsx (saat pengguna menekan kirim)
 * Parameter:
 *  - message: teks pertanyaan; chatId: id chat (null bila chat baru); mode: mode jawaban AI.
 *  - onEvent: fungsi yang dipanggil setiap ada "kabar" baru dari server (tahap, dokumen, teks, dll.).
 *  - signal: sinyal dari AbortController — dipakai tombol Stop untuk membatalkan request.
 * Alur:
 *  1. Serahkan pekerjaan utama ke readChatStream (di bawah).
 *  2. Jika gagal karena dibatalkan pengguna, lempar { aborted: true } (bukan pesan error biasa).
 *  3. Error lain diteruskan apa adanya ke pemanggil.
 */
export async function sendMessageStream({ message, chatId, mode, onEvent, signal }) {
  try {
    return await readChatStream({ message, chatId, mode, onEvent, signal });
  } catch (err) {
    // Tombol Stop membatalkan request → tandai sebagai "dihentikan", bukan error
    if (err?.name === "AbortError" || signal?.aborted) throw { aborted: true };
    throw err;
  }
}

/**
 * readChatStream — melakukan request POST /api/chat lalu membaca balasan stream baris demi baris.
 * Dipakai oleh: sendMessageStream (file ini saja; tidak diekspor).
 * Request:
 *  - POST /api/chat, body JSON { message, chatId, mode, preferences, stream: true }
 *    (preferences = pengaturan gaya jawaban yang disimpan di browser, dari loadPreferences()).
 * Balasan (format NDJSON = satu objek JSON per baris), contoh jenis event:
 *  { type: "step" }, { type: "sources" }, { type: "model" }, { type: "fallback" }, { type: "reset" },
 *  { type: "thinking", text }, { type: "text", text }, { type: "done", answer, chatId, ... },
 *  { type: "error", error, limitReached? }.
 * Alur:
 *  1. Kirim request. Jika server membalas error (401/403/429/...) atau bukan NDJSON,
 *     baca sebagai JSON biasa: lempar bila error, kembalikan bila sukses.
 *  2. Baca body potongan demi potongan (reader.read()), gabungkan ke "buffer",
 *     lalu potong per baris (\n). Baris terakhir yang belum lengkap disimpan untuk putaran berikutnya.
 *  3. Setiap baris lengkap diproses handleLine: diubah ke objek, diteruskan ke onEvent.
 *  4. Event "done" disimpan sebagai hasil akhir; event "error" dilempar sebagai error.
 *  5. Jika stream selesai tapi tidak pernah ada "done" → anggap koneksi terputus, lempar error.
 * Hasil: { answer, chatId, durationMs, blocked, quota, modelWarning }.
 */
async function readChatStream({ message, chatId, mode, onEvent, signal }) {
  // signal dipasang di fetch supaya request bisa dibatalkan dari luar (tombol Stop)
  const res = await fetch("/api/chat", {
    signal,
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ message, chatId, mode, preferences: loadPreferences(), stream: true }),
  });

  const contentType = res.headers.get("content-type") || "";
  // Bukan stream (error sebelum stream dimulai, atau server membalas JSON biasa) → tangani sebagai JSON
  if (!res.ok || !contentType.includes("ndjson") || !res.body) {
    const data = await res.json().catch(() => ({ error: "Terjadi kesalahan." }));
    if (!res.ok) throw data;
    return data; // fallback: server mengembalikan JSON biasa
  }

  // reader = alat untuk membaca body sedikit demi sedikit; decoder = pengubah byte → teks
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  // buffer menampung teks yang sudah datang tapi barisnya belum lengkap
  let buffer = "";
  // result akan diisi saat event "done" datang
  let result = null;

  /**
   * handleLine — memproses SATU baris teks dari stream.
   * Dipakai oleh: perulangan while di bawah (dan sekali lagi untuk sisa buffer di akhir).
   * Alur:
   *  1. Abaikan baris kosong.
   *  2. Ubah teks ke objek dengan JSON.parse; baris rusak diabaikan saja.
   *  3. Event "error" → lempar error (menghentikan pembacaan).
   *  4. Event "done" → simpan ringkasan hasil akhir ke variabel result.
   *  5. Teruskan event ke onEvent (bila ada) agar tampilan bisa diperbarui.
   */
  const handleLine = (line) => {
    if (!line.trim()) return;
    let event;
    try {
      event = JSON.parse(line);
    } catch {
      return;
    }
    if (event.type === "error") throw { error: event.error, limitReached: event.limitReached };
    if (event.type === "done") {
      result = {
        answer: event.answer, chatId: event.chatId, durationMs: event.durationMs, blocked: !!event.blocked,
        quota: event.quota ?? null, modelWarning: event.modelWarning ?? null,
      };
    }
    onEvent?.(event);
  };

  // Baca terus sampai server menutup stream (done = true)
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    // Elemen terakhir mungkin baris yang belum selesai → simpan lagi ke buffer
    buffer = lines.pop();
    lines.forEach(handleLine);
  }
  // Proses sisa teks terakhir (baris penutup yang tidak diakhiri \n)
  handleLine(buffer);

  if (!result) throw { error: "Koneksi terputus sebelum jawaban selesai. Silakan coba lagi." };
  return result;
}

// ==============================
// SEND MESSAGE (API)
// ==============================
/**
 * sendMessage — versi lama (tanpa streaming) untuk mengirim pertanyaan ke AI.
 * Dipakai oleh: saat ini tidak dipanggil di mana pun (hasil grep); ChatArea memakai sendMessageStream.
 * Alur:
 *  1. Kirim POST ke /api/chat dengan body JSON { message, userId, chatId } (tanpa stream: true).
 *  2. Server membalas JSON berisi jawaban lengkap sekaligus.
 *  3. Jika gagal, lempar objek data dari server (berisi error); jika sukses, kembalikan data.
 * Catatan: server mengambil userId dari cookie login, bukan dari body.
 */
export async function sendMessage({ message, userId, chatId }) {
  const res = await fetch("/api/chat", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ message, userId, chatId }),
  });

  const data = await res.json();

  if (!res.ok) {
    throw data;
  }

  return data;
}

// ==============================
// DELETE ALL CHATS (BACKEND) — dipanggil dari Profil > Akun setelah konfirmasi 2 langkah
// ==============================
/**
 * deleteAllChats — menghapus SELURUH riwayat chat milik pengguna.
 * Dipakai oleh: components/features/profile/ProfileModal.jsx
 * Alur:
 *  1. Kirim DELETE ke /api/chat/history dengan body JSON { confirm: "HAPUS" }
 *     (kata konfirmasi sebagai pengaman agar tidak terhapus tidak sengaja).
 *  2. Jika gagal, lempar Error dengan pesan dari server.
 *  3. Bersihkan data di browser: id chat aktif & cache proses jawaban.
 *  4. Kirim event "load-conversation" (ChatArea dikosongkan) dan "refresh-chats" (Sidebar dimuat ulang).
 *  5. Kembalikan balasan server.
 */
export async function deleteAllChats() {
  const res = await fetch("/api/chat/history", {
    method: "DELETE",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ confirm: "HAPUS" }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Gagal menghapus riwayat chat");

  // Bersihkan state lokal: chat aktif & cache proses jawaban di browser
  localStorage.removeItem(ACTIVE_KEY);
  clearProcessCache();
  window.dispatchEvent(new Event("load-conversation"));
  window.dispatchEvent(new Event("refresh-chats"));
  return data;
}
