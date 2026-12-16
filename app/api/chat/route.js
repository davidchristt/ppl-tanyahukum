// =====================================================================
// Endpoint: /api/chat
// Method  : POST (kirim pertanyaan ke AI), GET (daftar chat / isi pesan),
//           PATCH (ganti judul chat), DELETE (hapus satu chat)
// Ringkasan: pintu utama fitur chatbot hukum. File ini hanya memeriksa
//            login, kuota, dan input; logika AI-nya ada di folder lib/chat/.
// =====================================================================
import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { rateLimit } from "@/lib/rateLimit";
import { sanitizePreferences } from "@/lib/chatPreferences";
import { CHAT_MODES, DEFAULT_MODE } from "@/lib/modelRouter";
import { detectPromptAttack } from "@/lib/aiSecurity";
import { classifyQuestion } from "@/lib/legalGuardrails";
import { dailyLimitFor, downgradeIfExpired, effectivePlan, startOfQuotaDay } from "@/lib/subscription";
import { streamChatResponse } from "@/lib/chat/streamChat";
import { answerJson } from "@/lib/chat/jsonChat";
import prisma from "@/lib/prisma";

// Alur jawaban AI ada di lib/chat/:
//   retrieval.js    → pencarian dokumen (Voyage + Pinecone)
//   modelStreams.js → pemanggilan Gemini / Groq
//   streamChat.js   → mode streaming (NDJSON) dengan fallback model & guardrail
//   jsonChat.js     → mode JSON
//   persistence.js  → riwayat, catatan kuota, status model
// File ini hanya memvalidasi request dan menyiapkan data pengguna.

const MAX_MESSAGE_LENGTH = 5000;

// Helper kecil: membuat balasan 404 "Sesi chat tidak ditemukan" (dipakai berulang di file ini).
const chatNotFound = () => NextResponse.json({ error: "Sesi chat tidak ditemukan" }, { status: 404 });

/**
 * [helper] messageError — memeriksa apakah isi pesan dari pengguna valid.
 * Dipanggil oleh: POST di file ini.
 * Input: message (isi pertanyaan dari body request).
 * Alur:
 *  1. Pesan kosong → error 400.
 *  2. Bukan teks (string) atau lebih dari MAX_MESSAGE_LENGTH (5000) karakter → error 400.
 * Balasan: objek NextResponse berisi error 400, atau null bila pesan valid.
 */
function messageError(message) {
  if (!message) {
    return NextResponse.json({ error: "Pesan tidak boleh kosong" }, { status: 400 });
  }
  if (typeof message !== "string" || message.length > MAX_MESSAGE_LENGTH) {
    return NextResponse.json({ error: `Pesan maksimal ${MAX_MESSAGE_LENGTH} karakter.` }, { status: 400 });
  }
  return null;
}

/**
 * [helper] loadChatContext — mengambil data yang dibutuhkan sebelum menjawab pertanyaan.
 * Dipanggil oleh: POST di file ini.
 * Input: chatId (boleh kosong bila chat baru), userId (dari token login).
 * Alur:
 *  1. Cari chat berdasarkan chatId (tabel Chat) — hanya bila chatId ada.
 *  2. Cari data pengguna (tabel User).
 *  3. Hitung berapa pertanyaan yang sudah dikirim user hari ini (tabel PromptUsage).
 *  Ketiganya dijalankan bersamaan dengan Promise.all agar lebih cepat.
 * Balasan: { existingChat, user, chatsTodayCount }.
 */
// Tiga query baca dijalankan bersamaan → hemat ±2 kali perjalanan bolak-balik ke database.
async function loadChatContext(chatId, userId) {
  const [existingChat, user, chatsTodayCount] = await Promise.all([
    chatId ? prisma.chat.findUnique({ where: { id: chatId } }) : null,
    prisma.user.findUnique({ where: { id: userId } }),
    // Kuota dihitung dari PromptUsage (bukan ChatHistory) agar menghapus riwayat
    // chat tidak mengembalikan kuota harian. Hari kuota dimulai tengah malam waktu server.
    prisma.promptUsage.count({ where: { userId, createdAt: { gte: startOfQuotaDay() } } }),
  ]);
  return { existingChat, user, chatsTodayCount };
}

// Kepemilikan chat, keberadaan pengguna, dan kuota harian (PRO aktif tanpa batas; FREE dan
// PRO 30 hari yang sudah berakhir dibatasi per hari). → { error } atau { dailyLimit }
/**
 * [helper] checkChatAccess — memutuskan apakah user boleh bertanya sekarang.
 * Dipanggil oleh: POST di file ini (memakai hasil loadChatContext).
 * Input: { chatId, userId, existingChat, user, chatsTodayCount }.
 * Alur:
 *  1. Bila chatId dikirim tapi chat tidak ada / milik orang lain → 404.
 *  2. Bila user tidak ada di database → 404.
 *  3. Bila paket PRO sudah kedaluwarsa → turunkan ke FREE (downgradeIfExpired).
 *  4. Bandingkan jumlah pertanyaan hari ini dengan batas harian → 403 bila habis.
 * Balasan: { error: <NextResponse> } bila ditolak, atau { dailyLimit } (null = tanpa batas).
 * Keamanan: mencegah user memakai chat milik orang lain dan melewati kuota.
 */
async function checkChatAccess({ chatId, userId, existingChat, user, chatsTodayCount }) {
  // Pastikan chatId (jika ada) benar-benar milik user ini SEBELUM memanggil AI
  if (chatId && (!existingChat || existingChat.userId !== userId)) return { error: chatNotFound() };
  if (!user) return { error: NextResponse.json({ error: "Pengguna tidak terdaftar." }, { status: 404 }) };

  if (effectivePlan(user).expired) await downgradeIfExpired(prisma, user);
  const dailyLimit = dailyLimitFor(user);
  if (dailyLimit !== null && chatsTodayCount >= dailyLimit) {
    return {
      error: NextResponse.json(
        {
          error: "Limit pertanyaan harian Anda sudah habis. Silakan upgrade ke PRO untuk akses tanpa batas.",
          limitReached: true, // Flag khusus agar Frontend tahu ini error karena limit
        },
        { status: 403 },
      ),
    };
  }
  return { dailyLimit };
}

/**
 * [POST /api/chat] — mengirim pertanyaan hukum pengguna ke AI dan mengembalikan jawabannya.
 * Dipanggil oleh: lib/client/chat.js → sendMessageStream() (dipakai di
 *   components/features/chat/ChatArea.jsx). Fungsi sendMessage() di file yang sama
 *   juga memanggil endpoint ini tanpa stream, tetapi saat ini tidak dipakai komponen mana pun.
 * Input (body JSON): { message, chatId?, mode?, preferences?, stream? }
 * Alur:
 *  1. Cek sesi login dari cookie "token" (getSession) → 401 bila tidak login.
 *  2. Validasi pesan (messageError) → 400 bila kosong / terlalu panjang.
 *  3. Rate limit: maksimal 15 request per menit per user → 429.
 *  4. Ambil data chat, user, dan pemakaian hari ini (loadChatContext).
 *  5. Cek kepemilikan chat & kuota harian (checkChatAccess) → 404 / 403.
 *  6. Siapkan objek request (mode, preferensi, deteksi serangan prompt, jenis pertanyaan).
 *  7. Bila stream === true → jawaban dikirim sedikit demi sedikit (NDJSON) lewat
 *     streamChatResponse; bila tidak → jawaban utuh JSON lewat answerJson.
 * Balasan: 200 stream NDJSON, atau 200 JSON { answer, chatId, quota } (mode JSON);
 *   400 { error } pesan tidak valid; 401 { error } belum login; 403 { error, limitReached: true }
 *   kuota habis; 404 { error } chat/user tidak ditemukan; 429 { error } terlalu sering;
 *   500 { error } kesalahan server.
 * Keamanan: userId selalu diambil dari token (bukan dari body), rate limit, cek kepemilikan
 *   chat, deteksi prompt injection sebelum AI dipanggil.
 */
export async function POST(req) {
  try {
    // 1. Verifikasi identitas dari JWT cookie (bukan dari body)
    const session = await getSession();
    if (!session) {
      return NextResponse.json({ error: "Unauthorized. Silakan login kembali." }, { status: 401 });
    }

    const body = await req.json();
    const { message, chatId } = body;
    const userId = session.userId; // Selalu dari token, bukan dari body

    const invalid = messageError(message);
    if (invalid) return invalid;

    // Batasi frekuensi request per user (proteksi biaya AI & spam)
    if (!rateLimit(userId, 15, "chat")) {
      return NextResponse.json(
        { error: "Terlalu banyak pertanyaan dalam waktu singkat. Coba lagi sebentar." },
        { status: 429 }
      );
    }
    // chatId harus berupa teks; nilai aneh (angka/objek) dianggap chat tidak ada
    if (chatId && typeof chatId !== "string") return chatNotFound();

    const { existingChat, user, chatsTodayCount } = await loadChatContext(chatId, userId);
    const access = await checkChatAccess({ chatId, userId, existingChat, user, chatsTodayCount });
    if (access.error) return access.error;

    const request = {
      message, user, userId, existingChat,
      // Mode & preferensi gaya jawaban: hanya nilai dari whitelist yang dipakai
      mode: CHAT_MODES.includes(body.mode) ? body.mode : DEFAULT_MODE,
      preferences: sanitizePreferences(body.preferences),
      // Keamanan AI & guardrail hukum (deteksi di server sebelum AI dipanggil)
      attack: detectPromptAttack(message),
      questionType: classifyQuestion(message).type,
      quota: { used: chatsTodayCount, limit: access.dailyLimit },
    };

    // Frontend mengirim { stream: true } untuk menerima proses secara langsung (tahap pencarian,
    // dokumen, ringkasan berpikir AI, teks jawaban). Tanpa flag ini, respons berupa JSON.
    if (body.stream === true) return streamChatResponse(request);
    return await answerJson(request);
  } catch (error) {
    console.error("API Chat Error:", error);
    return NextResponse.json(
      { error: "Terjadi kesalahan pada server saat memproses pertanyaan hukum." },
      { status: 500 }
    );
  }
}

// ==========================================================
// [FITUR BARU]: GET Endpoint untuk Mengambil History Chat & List Chat
// ==========================================================
/**
 * [GET /api/chat] — mengambil daftar chat milik user, atau isi pesan dalam satu chat.
 * Dipanggil oleh: lib/client/chat.js → getConversations() (type=list, dipakai
 *   components/layout/Sidebar.jsx) dan getChatMessages() (chatId=..., dipakai
 *   components/features/chat/ChatArea.jsx).
 * Input (query string): userId (wajib), type ("list"), chatId.
 *   Contoh: /api/chat?userId=abc&type=list atau /api/chat?userId=abc&chatId=xyz
 * Alur:
 *  1. Cek sesi login; userId di URL harus sama dengan userId di token → 401 bila beda.
 *  2. type=list → ambil semua Chat milik user, urut dari yang terakhir diubah.
 *  3. Ada chatId → ambil semua pesan (ChatHistory) di chat itu milik user ini, urut lama→baru.
 *  4. Selain itu (cara lama) → ambil semua pesan milik user.
 * Balasan: 200 { chats } atau 200 { history }; 401 { error: "Unauthorized" }; 500 { error }.
 * Keamanan: userId di URL dicocokkan dengan token, dan query pesan dibatasi ke userId
 *   sehingga user tidak bisa membaca chat orang lain.
 */
export async function GET(req) {
  try {
    const session = await getSession();
    // searchParams = bagian "?a=1&b=2" pada URL request
    const { searchParams } = new URL(req.url);
    const userId = searchParams.get("userId");
    const type = searchParams.get("type"); // "list" | "messages"
    const chatId = searchParams.get("chatId");

    if (!session || !userId || session.userId !== userId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    // A. LIST SEMUA CHAT USER
    if (type === "list") {
      const chats = await prisma.chat.findMany({
        where: { userId },
        orderBy: { updatedAt: "desc" },
      });
      return NextResponse.json({ chats });
    }

    // B. AMBIL PESAN DALAM SATU CHAT
    if (chatId) {
      // Scope ke userId supaya user tidak bisa membaca chat milik orang lain
      const messages = await prisma.chatHistory.findMany({
        where: { chatId, userId },
        orderBy: [{ createdAt: "asc" }, { role: "asc" }], // timestamp kembar (data lama): USER dulu
      });
      return NextResponse.json({ history: messages });
    }

    // C. FALLBACK: SEMUA PESAN USER (Legacy)
    const history = await prisma.chatHistory.findMany({
      where: { userId },
      orderBy: [{ createdAt: "asc" }, { role: "asc" }], // timestamp kembar (data lama): USER dulu
    });
    return NextResponse.json({ history });

  } catch (error) {
    console.error("API GET Error:", error);
    return NextResponse.json({ error: "Gagal mengambil data" }, { status: 500 });
  }
}

// ==========================================================
// [FITUR BARU]: PATCH Endpoint untuk Rename Chat
// ==========================================================
/**
 * [PATCH /api/chat] — mengganti judul (rename) sebuah chat.
 * Dipanggil oleh: lib/client/chat.js → renameChat() (dipakai components/layout/Sidebar.jsx).
 * Input (body JSON): { chatId, title }
 * Alur:
 *  1. Cek sesi login → 401.
 *  2. chatId & title wajib ada → 400; title harus teks maks. 200 karakter → 400.
 *  3. Cari chat di database; harus milik user yang login → 403.
 *  4. Update kolom title pada tabel Chat.
 * Balasan: 200 { success: true, chat }; 400 / 401 / 403 / 500 { error }.
 * Keamanan: hanya pemilik chat yang boleh mengganti judulnya.
 */
export async function PATCH(req) {
  try {
    const session = await getSession();
    if (!session) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await req.json();
    const { chatId, title } = body;

    if (!chatId || !title) {
      return NextResponse.json({ error: "Data tidak lengkap" }, { status: 400 });
    }

    if (typeof title !== "string" || title.length > 200) {
      return NextResponse.json({ error: "Judul chat maksimal 200 karakter" }, { status: 400 });
    }

    const chat = await prisma.chat.findUnique({ where: { id: chatId } });
    if (!chat || chat.userId !== session.userId) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const updated = await prisma.chat.update({
      where: { id: chatId },
      data: { title }
    });

    return NextResponse.json({ success: true, chat: updated });
  } catch (error) {
    console.error("API PATCH Error:", error);
    return NextResponse.json({ error: "Gagal merename chat" }, { status: 500 });
  }
}

// ==========================================================
// [FITUR BARU]: DELETE Endpoint untuk Hapus Chat
// ==========================================================
/**
 * [DELETE /api/chat?chatId=...] — menghapus satu chat beserta pesannya.
 * Dipanggil oleh: lib/client/chat.js → deleteChat() (dipakai components/layout/Sidebar.jsx).
 * Input (query string): chatId.
 * Alur:
 *  1. Cek sesi login → 401.
 *  2. chatId wajib ada → 400.
 *  3. Cari chat; harus milik user yang login → 403.
 *  4. Hapus chat (pesan di ChatHistory ikut terhapus karena relasi onDelete: Cascade di schema Prisma).
 * Balasan: 200 { success: true }; 400 / 401 / 403 / 500 { error }.
 * Keamanan: hanya pemilik chat yang boleh menghapusnya.
 */
export async function DELETE(req) {
  try {
    const session = await getSession();
    if (!session) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { searchParams } = new URL(req.url);
    const chatId = searchParams.get("chatId");

    if (!chatId) {
      return NextResponse.json({ error: "ID Chat diperlukan" }, { status: 400 });
    }

    const chat = await prisma.chat.findUnique({ where: { id: chatId } });
    if (!chat || chat.userId !== session.userId) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    await prisma.chat.delete({ where: { id: chatId } });

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("API DELETE Error:", error);
    return NextResponse.json({ error: "Gagal menghapus chat" }, { status: 500 });
  }
}
