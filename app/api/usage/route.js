// =====================================================================
// Endpoint: /api/usage
// Method  : GET (data pemakaian kuota & status model AI milik user yang login)
// Ringkasan: dipakai halaman Profil › Penggunaan dan tombol pilihan mode chat
//            untuk menampilkan paket, sisa kuota harian, dan model AI yang tersedia.
// =====================================================================
import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { getSession } from "@/lib/auth";
import { rateLimit } from "@/lib/rateLimit";
import { MODE_CONFIG, modelName, cooldownOf, rateLimitSnapshot, dailyUsageLevel, geminiDailyLimits, modePriority } from "@/lib/modelRouter";
import { loadModelStatuses, geminiAnswersToday } from "@/lib/modelStatus";
import {
  effectivePlan, dailyLimitFor, downgradeIfExpired, startOfQuotaDay, nextQuotaReset,
  PRO_DURATION_DAYS, PRO_PRICE,
} from "@/lib/subscription";

// Halaman Penggunaan (Profil › Penggunaan). Hanya data milik pengguna yang login.
// - "aktual"  : dihitung dari database TanyaHukum (PromptUsage, Transaction, User).
// - "estimasi": status ketersediaan model dari sisi server (cooldown & header batas Groq),
//               berlaku untuk seluruh aplikasi dan hanya dari instance server yang menjawab.
const DAY_MS = 24 * 60 * 60 * 1000;

// Daftar model AI unik ({ model, provider }) yang diambil dari konfigurasi mode chat.
// new Map(...) dipakai untuk membuang model yang tercantum dua kali.
const MODELS = [...new Map(Object.values(MODE_CONFIG).map((c) => [c.model, c.provider])).entries()]
  .map(([model, provider]) => ({ model, provider }));

// Tabel ModelStatus (dibagi antar instance) diutamakan; memori instance ini sebagai cadangan.
// Cooldown yang berakhir paling akhir dipakai, beserta alasannya.
/**
 * [helper] cooldownState — mencari tahu apakah sebuah model AI sedang "istirahat" (cooldown)
 *   karena terkena batas pemakaian dari penyedianya.
 * Dipanggil oleh: availabilityOf() di file ini.
 * Input: model (nama model), row (baris tabel ModelStatus untuk model itu), now (waktu sekarang).
 * Alur:
 *  1. Ambil cooldown dari memori server ini (cooldownOf) dan dari database (row.cooldownUntil).
 *  2. Pilih waktu berakhir yang paling lama di antara keduanya.
 * Balasan: { until: Date|null, reason: string|null }.
 */
function cooldownState(model, row, now) {
  const memCooldown = cooldownOf(model, now.getTime());
  const dbCooldownUntil = row?.cooldownUntil && new Date(row.cooldownUntil) > now ? new Date(row.cooldownUntil) : null;
  const until = [dbCooldownUntil, memCooldown && new Date(memCooldown.until)].filter(Boolean).sort((a, b) => b - a)[0];
  if (!until) return { until: null, reason: null };
  const fromMemory = memCooldown && memCooldown.until === until.getTime();
  return { until, reason: (fromMemory ? memCooldown.reason : row?.cooldownReason) || null };
}

// Sisa batas Groq terbaru: memori instance ini bila lebih baru dari tabel ModelStatus
/**
 * [helper] rateLimitState — mengambil info sisa batas request/token terbaru untuk model.
 * Dipanggil oleh: availabilityOf() di file ini.
 * Input: model, row (baris tabel ModelStatus).
 * Alur:
 *  1. Bandingkan data di memori server (rateLimitSnapshot) dengan data di database.
 *  2. Pakai yang paling baru (berdasarkan observedAt).
 * Balasan: objek { limitRequests, remainingRequests, limitTokens, remainingTokens,
 *   resetTokens, observedAt } atau null bila belum pernah tercatat.
 */
function rateLimitState(model, row) {
  const mem = rateLimitSnapshot(model);
  const rowObserved = row?.observedAt ? new Date(row.observedAt).getTime() : 0;
  if (mem && mem.observedAt > rowObserved) return mem;
  if (!row?.observedAt) return null;
  return {
    limitRequests: row.limitRequests, remainingRequests: row.remainingRequests,
    limitTokens: row.limitTokens, remainingTokens: row.remainingTokens,
    resetTokens: row.resetTokens, observedAt: rowObserved,
  };
}

/**
 * [helper] availabilityOf — menyusun status ketersediaan satu model AI ("tersedia" / "dibatasi").
 * Dipanggil oleh: GET di file ini (untuk setiap model di MODELS).
 * Input: { model, provider } dan { row, now, geminiToday, geminiLimits }.
 * Alur:
 *  1. Model Groq tanpa GROQ_API_KEY di server → langsung "dibatasi" (not_configured).
 *  2. Hitung cooldown (cooldownState) dan sisa batas (rateLimitState).
 *  3. Hitung level pemakaian harian (dailyUsageLevel).
 * Balasan: objek { model, name, provider, status, cooldownUntil, cooldownReason, rateLimit, daily }.
 */
function availabilityOf({ model, provider }, { row, now, geminiToday, geminiLimits }) {
  const name = modelName(model);
  // Model Groq tanpa GROQ_API_KEY di server ini tidak pernah dipanggil → dikunci di menu
  if (provider === "groq" && !process.env.GROQ_API_KEY) {
    return { model, name, provider, status: "dibatasi", cooldownUntil: null, cooldownReason: "not_configured", rateLimit: null, daily: null };
  }
  const { until, reason } = cooldownState(model, row, now);
  const rate = rateLimitState(model, row);
  return {
    model,
    name,
    provider,
    status: until ? "dibatasi" : "tersedia",
    cooldownUntil: until ? until.toISOString() : null,
    cooldownReason: reason,
    rateLimit: provider === "groq" && rate ? { ...rate, observedAt: new Date(rate.observedAt).toISOString() } : null,
    // Pemakaian harian seluruh aplikasi; warning = ≥ 70% (Groq aktual, Gemini estimasi bila batasnya diisi di env)
    daily: dailyUsageLevel({ provider, snapshot: rate, used: geminiToday.get(model) ?? 0, limit: geminiLimits.get(model), now: now.getTime() }),
  };
}

// Model dengan pemakaian hari ini & 30 hari terakhir (token dari laporan penyedia)
/**
 * [helper] modelUsage — merangkum pemakaian satu model oleh user (hari ini & 30 hari).
 * Dipanggil oleh: GET di file ini.
 * Input: { model, provider }, today (Map model → jumlah hari ini), month (Map model → hasil groupBy 30 hari).
 * Balasan: { model, name, provider, today, last30Days, inputTokens, outputTokens }.
 */
function modelUsage({ model, provider }, today, month) {
  const m = month.get(model);
  return {
    model,
    name: modelName(model),
    provider,
    today: today.get(model) || 0,
    last30Days: m?._count._all || 0,
    inputTokens: m?._sum.inputTokens ?? 0,
    outputTokens: m?._sum.outputTokens ?? 0,
  };
}

/**
 * [GET /api/usage] — mengirim ringkasan paket, kuota harian, pemakaian per model, dan
 *   ketersediaan model AI untuk user yang sedang login.
 * Dipanggil oleh: components/features/profile/UsagePanel.jsx dan
 *   components/features/chat/ModeToggle.jsx (keduanya fetch("/api/usage")).
 * Input: tidak ada (identitas user diambil dari cookie login).
 * Alur:
 *  1. Cek sesi login → 401.
 *  2. Rate limit: maks. 30 request per menit per user → 429.
 *  3. Jalankan beberapa query sekaligus (Promise.all): data User, jumlah PromptUsage hari ini
 *     per model (groupBy), jumlah & token 30 hari terakhir per model, transaksi sukses terakhir,
 *     status model (ModelStatus), dan jumlah jawaban Gemini hari ini.
 *  4. User tidak ada → 404. Bila PRO sudah habis masa berlakunya → diturunkan ke FREE.
 *  5. Hitung kuota terpakai/sisa dan susun data per model.
 * Balasan: 200 { generatedAt, plan, quota, models, untracked, availability, fallbackOrder };
 *   401 / 404 / 429 / 500 { error }.
 * Keamanan: hanya data milik user di token yang dibaca.
 */
export async function GET() {
  try {
    const session = await getSession();
    if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (!rateLimit(session.userId, 30, "usage")) {
      return NextResponse.json({ error: "Terlalu banyak permintaan. Coba lagi sebentar." }, { status: 429 });
    }

    const userId = session.userId;
    const now = new Date();
    const dayStart = startOfQuotaDay(now);
    const monthStart = new Date(now.getTime() - 30 * DAY_MS);

    const geminiLimits = geminiDailyLimits();
    const [user, todayByModel, monthByModel, lastPayment, statuses, geminiToday] = await Promise.all([
      prisma.user.findUnique({
        where: { id: userId },
        select: { id: true, tier: true, promptLimit: true, proExpiresAt: true },
      }),
      // groupBy: hitung jumlah pertanyaan hari ini, dikelompokkan per model AI
      prisma.promptUsage.groupBy({
        by: ["model"],
        where: { userId, createdAt: { gte: dayStart } },
        _count: { _all: true },
      }),
      prisma.promptUsage.groupBy({
        by: ["model"],
        where: { userId, createdAt: { gte: monthStart } },
        _count: { _all: true },
        _sum: { inputTokens: true, outputTokens: true },
      }),
      // Pembayaran sukses paling baru (untuk menampilkan "terakhir bayar")
      prisma.transaction.findFirst({
        where: { userId, status: "SUCCESS" },
        orderBy: { updatedAt: "desc" },
        select: { updatedAt: true, amount: true },
      }),
      loadModelStatuses(prisma),
      geminiAnswersToday(prisma, [...geminiLimits.keys()], { now: now.getTime() }),
    ]);

    if (!user) return NextResponse.json({ error: "Pengguna tidak ditemukan" }, { status: 404 });
    await downgradeIfExpired(prisma, user, now);

    const plan = effectivePlan(user, now);
    const limit = dailyLimitFor(user, now);
    const usedToday = todayByModel.reduce((n, r) => n + r._count._all, 0);

    const today = new Map(todayByModel.map((r) => [r.model, r._count._all]));
    const month = new Map(monthByModel.map((r) => [r.model, r]));
    const models = MODELS.map((m) => modelUsage(m, today, month));
    // Pertanyaan sebelum pencatatan model dimulai, atau model yang tidak dikenal lagi
    const known = new Set(MODELS.map((m) => m.model));
    const untracked = {
      today: todayByModel.filter((r) => !known.has(r.model)).reduce((n, r) => n + r._count._all, 0),
      last30Days: monthByModel.filter((r) => !known.has(r.model)).reduce((n, r) => n + r._count._all, 0),
    };

    const availability = MODELS.map((m) => availabilityOf(m, { row: statuses.get(m.model), now, geminiToday, geminiLimits }));

    return NextResponse.json({
      generatedAt: now.toISOString(),
      plan: {
        tier: plan.tier,
        name: plan.tier === "PRO" ? "Pro" : "Basic",
        status: plan.status,
        expiresAt: plan.expiresAt ? plan.expiresAt.toISOString() : null,
        noExpiry: plan.noExpiry,
        lastPaymentAt: lastPayment?.updatedAt?.toISOString() ?? null,
        durationDays: PRO_DURATION_DAYS,
        price: PRO_PRICE,
      },
      quota: {
        used: usedToday,
        limit,
        remaining: limit === null ? null : Math.max(0, limit - usedToday),
        resetsAt: nextQuotaReset(now).toISOString(),
      },
      models,
      untracked,
      availability,
      // Urutan Ragas: menu pilih model memakai ini untuk memindahkan pilihan bila model terpilih habis
      fallbackOrder: modePriority(),
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("API Usage Error:", error?.message);
    return NextResponse.json({ error: "Gagal mengambil data penggunaan" }, { status: 500 });
  }
}
