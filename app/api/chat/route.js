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

const chatNotFound = () => NextResponse.json({ error: "Sesi chat tidak ditemukan" }, { status: 404 });

function messageError(message) {
  if (!message) {
    return NextResponse.json({ error: "Pesan tidak boleh kosong" }, { status: 400 });
  }
  if (typeof message !== "string" || message.length > MAX_MESSAGE_LENGTH) {
    return NextResponse.json({ error: `Pesan maksimal ${MAX_MESSAGE_LENGTH} karakter.` }, { status: 400 });
  }
  return null;
}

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
export async function GET(req) {
  try {
    const session = await getSession();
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
