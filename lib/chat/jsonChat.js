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

// Coba model Gemini satu per satu sampai ada yang menjawab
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
