import prisma from "@/lib/prisma";
import {
  MODE_CONFIG, markCooldown, rateLimitSnapshot, modelName, dailyUsageLevel, geminiDailyLimits,
} from "@/lib/modelRouter";
import { saveModelStatus, rateLimitData, geminiAnswersToday } from "@/lib/modelStatus";

// Penyimpanan hasil chat: riwayat, catatan pemakaian kuota, dan status model bersama.
// Posisi dalam alur RAG: langkah TERAKHIR (simpan riwayat & kuota) + pencatatan cooldown saat model gagal.
// Tabel database yang disentuh: Chat, ChatHistory (isi percakapan), PromptUsage (1 baris = 1 pertanyaan
// yang dihitung ke kuota harian), dan ModelStatus (status model AI, lewat lib/modelStatus.js).

// Catatan pemakaian kuota: dibuat untuk setiap jawaban (termasuk yang dihentikan setelah AI
// menulis), beserta model dan jumlah token dari penyedia (halaman Penggunaan).
/**
 * usageData — Menyusun data satu baris tabel PromptUsage.
 * Dipakai oleh: recordUsage() dan saveExchange() di file ini.
 * Parameter:
 *  - userId: id pengguna.
 *  - info: { model, mode, inputTokens, outputTokens } (boleh kosong; nilai yang tidak ada menjadi null).
 * Mengembalikan: objek data untuk prisma.promptUsage.create.
 */
function usageData(userId, info = {}) {
  return {
    userId,
    model: info.model ?? null,
    mode: info.mode ?? null,
    inputTokens: info.inputTokens ?? null,
    outputTokens: info.outputTokens ?? null,
  };
}

/**
 * recordUsage — Mencatat pemakaian kuota TANPA menyimpan riwayat chat.
 * Dipakai oleh: lib/chat/streamChat.js (jawaban dihentikan pengguna setelah AI menulis, atau jawaban diblok)
 *               dan lib/chat/jsonChat.js (jawaban diblok).
 * Parameter:
 *  - userId: id pengguna; info: data model & token (lihat usageData).
 * Alur: buat baris PromptUsage; error hanya dicatat di log (tidak menggagalkan respons).
 * Mengembalikan: Promise tanpa nilai.
 */
export async function recordUsage(userId, info) {
  try {
    await prisma.promptUsage.create({ data: usageData(userId, info) });
  } catch (err) {
    console.error("Gagal mencatat pemakaian kuota:", err?.message);
  }
}

/**
 * historyEntry — Menyusun argumen prisma.chatHistory.create untuk satu pesan (pertanyaan atau jawaban).
 * Dipakai oleh: saveExchange() di file ini.
 * Parameter (satu objek):
 *  - role: "USER" (pertanyaan) atau "AI" (jawaban); content: isi pesan; createdAt: waktu.
 *  - chatId, userId: relasi ke tabel Chat & User (`connect` = hubungkan ke baris yang sudah ada).
 * Mengembalikan: objek { data: {...} }.
 */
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
/**
 * saveExchange — Menyimpan satu tanya-jawab ke riwayat dan mencatat pemakaian kuota.
 * Dipakai oleh: completeAnswer() di lib/chat/streamChat.js dan answerJson() di lib/chat/jsonChat.js.
 * Parameter (satu objek):
 *  - existingChat: percakapan yang sudah ada (null = buat percakapan baru).
 *  - userId, message (pertanyaan), answer (jawaban final termasuk catatan guardrail), usage (info model & token).
 * Alur:
 *  1. Belum ada percakapan → buat Chat baru dengan judul = 30 karakter pertama pertanyaan.
 *  2. Siapkan waktu tanya & waktu jawab (jawab = tanya + 1 ms agar urutan selalu benar).
 *  3. Secara paralel (Promise.all): catat PromptUsage, simpan pesan USER, simpan pesan AI, perbarui updatedAt Chat.
 * Mengembalikan: Promise berisi objek Chat, atau null bila Chat tidak didapat.
 */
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
/**
 * cooldownReasonOf — Mengubah hasil classifyModelError menjadi teks alasan cooldown.
 * Dipakai oleh: coolDown() di file ini, lib/chat/streamChat.js (attemptModel), lib/chat/jsonChat.js.
 * Parameter:
 *  - info: hasil classifyModelError ({ kind, daily?, ... }).
 * Mengembalikan: "limit_daily" bila limit harian, selain itu nilai info.kind (mis. "limit", "timeout").
 */
export const cooldownReasonOf = (info) => (info.daily ? "limit_daily" : info.kind);

// Model gagal → dijeda di memori instance ini + tabel ModelStatus (dibaca instance lain lewat
// syncCooldowns). Tidak pernah menunda/menggagalkan jawaban.
/**
 * coolDown — Mengistirahatkan model yang baru gagal, di memori dan di database.
 * Dipakai oleh: attemptModel() di lib/chat/streamChat.js dan invokeGeminiChain() di lib/chat/jsonChat.js.
 * Parameter:
 *  - c: entri rantai model yang gagal ({ model, provider, ... }).
 *  - info: hasil classifyModelError (berisi cooldownMs, quotaModel?, dst.).
 * Alur:
 *  1. cooldownMs 0 → tidak perlu istirahat, selesai.
 *  2. Jika pesan error menyebut model lain (quotaModel) yang ada di MODE_CONFIG → model itu ikut diistirahatkan.
 *  3. Untuk setiap model: markCooldown (memori) + saveModelStatus dengan force (database).
 * Mengembalikan: tidak ada.
 * Catatan: saveModelStatus sengaja TIDAK ditunggu (tanpa await) agar jawaban tidak tertunda.
 */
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

/**
 * persistAvailable — Menandai di database bahwa model baru saja berhasil menjawab (cooldown dihapus).
 * Dipakai oleh: completeAnswer() di lib/chat/streamChat.js.
 * Parameter:
 *  - model, provider: model yang berhasil.
 * Alur: simpan sisa limit terbaru (jika ada, dari header Groq) + cooldownUntil/Reason = null.
 *       Tidak di-await dan dibatasi throttle 30 detik di saveModelStatus.
 * Mengembalikan: tidak ada.
 */
export function persistAvailable(model, provider) {
  saveModelStatus(prisma, model, provider, {
    ...rateLimitData(rateLimitSnapshot(model)),
    cooldownUntil: null,
    cooldownReason: null,
  });
}

/**
 * dailyLevelOf — Menghitung tingkat pemakaian harian satu model (untuk peringatan ≥ 70%).
 * Dipakai oleh: modelDailyWarning() di file ini.
 * Parameter:
 *  - c: entri model ({ provider, model }).
 * Alur:
 *  1. Groq → dari snapshot header respons (rateLimitSnapshot).
 *  2. Gemini → hanya bila batas diisi di GEMINI_DAILY_LIMITS; pemakaian dihitung dari database (geminiAnswersToday).
 * Mengembalikan: hasil dailyUsageLevel() atau null.
 */
async function dailyLevelOf(c) {
  if (c.provider === "groq") return dailyUsageLevel({ provider: "groq", snapshot: rateLimitSnapshot(c.model) });
  const limit = geminiDailyLimits().get(c.model);
  if (!limit) return null;
  const used = (await geminiAnswersToday(prisma, [c.model])).get(c.model) || 0;
  return dailyUsageLevel({ provider: "gemini", used, limit });
}

// Peringatan bila kuota harian model yang menjawab (seluruh aplikasi) sudah ≥ 70% terpakai.
// Groq: dari header respons barusan (aktual). Gemini: estimasi, hanya bila GEMINI_DAILY_LIMITS diisi.
/**
 * modelDailyWarning — Membuat data peringatan "kuota harian model hampir habis" untuk event "done".
 * Dipakai oleh: completeAnswer() di lib/chat/streamChat.js.
 * Parameter:
 *  - c: entri model yang barusan menjawab.
 * Mengembalikan: { model, name, percent, source } bila ≥ 70%, selain itu (atau bila error) null.
 */
export async function modelDailyWarning(c) {
  try {
    const level = await dailyLevelOf(c);
    return level?.warning ? { model: c.model, name: modelName(c.model), percent: level.percent, source: level.source } : null;
  } catch {
    return null;
  }
}
