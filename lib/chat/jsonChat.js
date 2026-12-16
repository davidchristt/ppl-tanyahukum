import { NextResponse } from "next/server";
import { HumanMessage, SystemMessage } from "@langchain/core/messages";
import prisma from "@/lib/prisma";
import { buildModelChain, classifyModelError } from "@/lib/modelRouter";
import { createRequestSecrets, scanOutput, secretEnvValues, BLOCKED_REQUEST_MESSAGE, BLOCKED_OUTPUT_MESSAGE } from "@/lib/aiSecurity";
import { assessEvidence } from "@/lib/legalGuardrails";
import { buildSystemPrompt, buildUserContent, PROMPT_FINGERPRINTS } from "@/lib/chatPrompt";
import { syncCooldowns } from "@/lib/modelStatus";
import { retrieveDocuments, docTitlesOf } from "@/lib/chat/retrieval";
import { createLlm, answerTextOf } from "@/lib/chat/modelStreams";
import { recordUsage, saveExchange, cooldownReasonOf, coolDown } from "@/lib/chat/persistence";
import { QUOTA_ERROR_MESSAGE, quotaAfterAnswer, guardrailNotes } from "@/lib/chat/common";

// Mode JSON (tanpa { stream: true }): hanya model Gemini (tanpa streaming), urutan sesuai
// prioritas, dengan cadangan. Error yang dilempar ditangani handler POST (500).
//
// PENJELASAN UNTUK PEMULA: ini versi "sekali jadi" dari streamChat.js. Jawaban AI ditunggu sampai
// selesai, lalu dikirim sekaligus sebagai satu JSON. Dipakai bila request ke /api/chat TIDAK membawa
// { stream: true } (frontend utama memakai mode streaming). Alur RAG-nya sama:
// pertanyaan → Voyage → Pinecone → prompt → Gemini (Groq tidak dipakai di sini) → simpan riwayat & kuota.

// Coba model Gemini satu per satu sampai ada yang menjawab
/**
 * invokeGeminiChain — Mencoba model-model Gemini secara berurutan sampai ada yang berhasil menjawab.
 * Dipakai oleh: answerJson() di file ini.
 * Posisi dalam alur RAG: langkah "prompt → model Gemini" (beserta fallback).
 * Parameter:
 *  - mode: id mode pilihan pengguna.
 *  - promptMessages: [SystemMessage, HumanMessage] yang sudah disusun.
 * Alur:
 *  1. Salin cooldown dari database (syncCooldowns), lalu susun rantai model dan ambil yang Gemini saja.
 *  2. Untuk tiap model: panggil invoke() (tunggu jawaban utuh). Jawaban kosong dianggap error.
 *  3. Berhasil → langsung kembalikan. Gagal → golongkan error, istirahatkan model (coolDown),
 *     lanjut ke model berikutnya kecuali error tidak boleh fallback.
 * Mengembalikan: { response, answer, used } bila berhasil, atau { lastError } bila semua gagal.
 */
async function invokeGeminiChain(mode, promptMessages) {
  await syncCooldowns(prisma);
  const chain = buildModelChain(mode).filter((c) => c.provider === "gemini");
  let lastError;
  for (const c of chain) {
    try {
      const response = await createLlm(c.model).invoke(promptMessages);
      const answer = answerTextOf(response);
      if (!answer.trim()) throw Object.assign(new Error(`Model ${c.model} selesai tanpa teks jawaban`), { emptyResponse: true });
      return { response, answer, used: c };
    } catch (llmError) {
      const info = classifyModelError(llmError, { provider: c.provider });
      console.error(`LLM Error (${c.model}) [${cooldownReasonOf(info)}]:`, llmError?.message);
      coolDown(c, info);
      lastError = info;
      if (!info.fallback) break;
    }
  }
  return { lastError };
}

// request: { message, user, userId, existingChat, mode, preferences, attack, questionType, quota }
/**
 * answerJson — Menjawab pertanyaan hukum dan mengembalikan hasilnya sebagai satu respons JSON.
 * Dipakai oleh: app/api/chat/route.js (POST tanpa { stream: true }).
 * Parameter (satu objek, disiapkan app/api/chat/route.js):
 *  - message: pertanyaan; user: data user (dipakai personalContext); userId; existingChat: percakapan lama/null.
 *  - mode: mode model; preferences: gaya jawaban; attack: hasil detectPromptAttack;
 *  - questionType: "umum"/"spesifik"; quota: { used, limit } sebelum pertanyaan ini.
 * Alur:
 *  1. Permintaan berbahaya (attack.block) → balas pesan tetap, AI tidak dipanggil.
 *  2. Cari dokumen (retrieveDocuments), buat kode acak (createRequestSecrets), susun prompt.
 *  3. Panggil Gemini berurutan (invokeGeminiChain). Semua gagal: limit → 429, lainnya → lempar error (jadi 500).
 *  4. Periksa jawaban dengan scanOutput; bocor → catat kuota & balas pesan blokir (tidak disimpan ke riwayat).
 *  5. Tempel catatan guardrail, simpan riwayat & kuota (saveExchange).
 * Mengembalikan: NextResponse JSON { answer, chatId, quota } (atau { answer, chatId, blocked } / { error }).
 */
export async function answerJson({ message, user, userId, existingChat, mode, preferences, attack, questionType, quota }) {
  if (attack.block) {
    console.warn("[AI-SECURITY] Permintaan informasi internal diblok:", attack.reason);
    return NextResponse.json({ answer: BLOCKED_REQUEST_MESSAGE, chatId: existingChat?.id ?? null, blocked: true });
  }

  const { matches } = await retrieveDocuments(message);
  const { boundary, canary } = createRequestSecrets();
  const promptMessages = [
    new SystemMessage(buildSystemPrompt({
      preferences, boundary, canary, questionType, evidence: assessEvidence(matches),
      attackFlags: attack.flags, hasPersonalContext: !!user.personalContext,
    })),
    new HumanMessage(buildUserContent({ matches, personalContext: user.personalContext, message, boundary })),
  ];

  const { response, answer: text, used, lastError } = await invokeGeminiChain(mode, promptMessages);
  if (!used) {
    if (lastError?.kind === "limit") return NextResponse.json({ error: QUOTA_ERROR_MESSAGE }, { status: 429 });
    throw new Error("Semua model gagal menjawab");
  }

  const usageInfo = {
    model: used.model, mode: used.mode,
    inputTokens: response.usage_metadata?.input_tokens, outputTokens: response.usage_metadata?.output_tokens,
  };

  if (scanOutput(text, { canary, fingerprints: PROMPT_FINGERPRINTS, secrets: secretEnvValues() })) {
    console.warn("[AI-SECURITY] Jawaban diblok (mode JSON)");
    await recordUsage(userId, usageInfo);
    return NextResponse.json({ answer: BLOCKED_OUTPUT_MESSAGE, chatId: existingChat?.id ?? null, blocked: true });
  }
  const answer = text + guardrailNotes(text, { questionType, docTitles: docTitlesOf(matches) }).text;

  // Rekam jejak ke database (setelah AI sukses menjawab)
  const chatSession = await saveExchange({ existingChat, userId, message, answer, usage: usageInfo });
  if (!chatSession) {
    return NextResponse.json({ error: "Sesi chat tidak ditemukan" }, { status: 404 });
  }
  return NextResponse.json({ answer, chatId: chatSession.id, quota: quotaAfterAnswer(quota) });
}
