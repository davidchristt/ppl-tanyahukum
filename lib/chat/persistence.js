import prisma from "@/lib/prisma";
import {
  MODE_CONFIG, markCooldown, rateLimitSnapshot, modelName, dailyUsageLevel, geminiDailyLimits,
} from "@/lib/modelRouter";
import { saveModelStatus, rateLimitData, geminiAnswersToday } from "@/lib/modelStatus";

// Penyimpanan hasil chat: riwayat, catatan pemakaian kuota, dan status model bersama.

// Catatan pemakaian kuota: dibuat untuk setiap jawaban (termasuk yang dihentikan setelah AI
// menulis), beserta model dan jumlah token dari penyedia (halaman Penggunaan).
function usageData(userId, info = {}) {
  return {
    userId,
    model: info.model ?? null,
    mode: info.mode ?? null,
    inputTokens: info.inputTokens ?? null,
    outputTokens: info.outputTokens ?? null,
  };
}

export async function recordUsage(userId, info) {
  try {
    await prisma.promptUsage.create({ data: usageData(userId, info) });
  } catch (err) {
    console.error("Gagal mencatat pemakaian kuota:", err?.message);
  }
}

const historyEntry = ({ role, content, createdAt, chatId, userId }) => ({
  data: {
    role,
    content,
    createdAt,
    chat: { connect: { id: chatId } },
    user: { connect: { id: userId } },
  },
});

// Simpan pertanyaan & jawaban ke riwayat (dibuat SETELAH AI sukses menjawab)
export async function saveExchange({ existingChat, userId, message, answer, usage }) {
  // Pastikan user memiliki minimal satu chat session (Relasi Wajib)
  const chatSession = existingChat
    ? existingChat
    : await prisma.chat.create({
        data: {
          title: message.slice(0, 30) + (message.length > 30 ? "..." : ""),
          user: { connect: { id: userId } },
        },
      });

  if (!chatSession) return null;

  // Timestamp eksplisit: jawaban AI selalu 1 ms setelah pertanyaan, agar urutan riwayat
  // tidak tertukar (sebelumnya keduanya bisa tersimpan di milidetik yang sama).
  const askedAt = new Date();
  const answeredAt = new Date(askedAt.getTime() + 1);

  // Disimpan paralel agar lebih cepat
  await Promise.all([
    // Catat pemakaian kuota (tetap ada walau riwayat chat dihapus)
    prisma.promptUsage.create({ data: usageData(userId, usage) }),
    prisma.chatHistory.create(historyEntry({ role: "USER", content: message, createdAt: askedAt, chatId: chatSession.id, userId })),
    prisma.chatHistory.create(historyEntry({ role: "AI", content: answer, createdAt: answeredAt, chatId: chatSession.id, userId })),
    prisma.chat.update({
      where: { id: chatSession.id },
      data: { updatedAt: new Date() },
    }),
  ]);

  return chatSession;
}

// Alasan cooldown yang disimpan: "limit_daily" dibedakan agar UI bisa menulis "kuota harian habis"
export const cooldownReasonOf = (info) => (info.daily ? "limit_daily" : info.kind);

// Model gagal → dijeda di memori instance ini + tabel ModelStatus (dibaca instance lain lewat
// syncCooldowns). Tidak pernah menunda/menggagalkan jawaban.
export function coolDown(c, info) {
  if (!info.cooldownMs) return;
  // Model yang disebut di pesan kuota (bila model lain yang kita kenal) ikut dijeda
  const shared = info.quotaModel && info.quotaModel !== c.model
    && Object.values(MODE_CONFIG).find((m) => m.model === info.quotaModel);
  for (const m of shared ? [c, shared] : [c]) {
    markCooldown(m.model, info.cooldownMs, cooldownReasonOf(info));
    saveModelStatus(prisma, m.model, m.provider, {
      cooldownUntil: new Date(Date.now() + info.cooldownMs),
      cooldownReason: cooldownReasonOf(info),
    }, { force: true });
  }
}

export function persistAvailable(model, provider) {
  saveModelStatus(prisma, model, provider, {
    ...rateLimitData(rateLimitSnapshot(model)),
    cooldownUntil: null,
    cooldownReason: null,
  });
}

async function dailyLevelOf(c) {
  if (c.provider === "groq") return dailyUsageLevel({ provider: "groq", snapshot: rateLimitSnapshot(c.model) });
  const limit = geminiDailyLimits().get(c.model);
  if (!limit) return null;
  const used = (await geminiAnswersToday(prisma, [c.model])).get(c.model) || 0;
  return dailyUsageLevel({ provider: "gemini", used, limit });
}

// Peringatan bila kuota harian model yang menjawab (seluruh aplikasi) sudah ≥ 70% terpakai.
// Groq: dari header respons barusan (aktual). Gemini: estimasi, hanya bila GEMINI_DAILY_LIMITS diisi.
export async function modelDailyWarning(c) {
  try {
    const level = await dailyLevelOf(c);
    return level?.warning ? { model: c.model, name: modelName(c.model), percent: level.percent, source: level.source } : null;
  } catch {
    return null;
  }
}
