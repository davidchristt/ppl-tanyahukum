import prisma from "@/lib/prisma";
import {
  MODE_CONFIG, buildModelChain, classifyModelError, cooldownOf, withStreamTimeouts, STREAM_TIMEOUTS, FALLBACK_REASON_TEXT,
} from "@/lib/modelRouter";
import { createRequestSecrets, createOutputGuard, secretEnvValues, BLOCKED_REQUEST_MESSAGE, BLOCKED_OUTPUT_MESSAGE } from "@/lib/aiSecurity";
import { assessEvidence } from "@/lib/legalGuardrails";
import { buildSystemPrompt, buildUserContent, PROMPT_FINGERPRINTS } from "@/lib/chatPrompt";
import { syncCooldowns } from "@/lib/modelStatus";
import { retrieveDocuments, summarizeSources, docTitlesOf } from "@/lib/chat/retrieval";
import { openModelStream } from "@/lib/chat/modelStreams";
import { recordUsage, saveExchange, cooldownReasonOf, coolDown, persistAvailable, modelDailyWarning } from "@/lib/chat/persistence";
import { QUOTA_ERROR_MESSAGE, GENERIC_ERROR_MESSAGE, quotaAfterAnswer, guardrailNotes } from "@/lib/chat/common";

// ==========================================================
// MODE STREAMING (transparansi proses)
// Mengirim event NDJSON (satu JSON per baris) secara bertahap:
//   { type: "step", step: "search" | "think" | "write", state: "active" | "done" }
//   { type: "sources", count, docs: [{ title, page }] }   ← dokumen yang benar-benar dibaca AI
//   { type: "model", model, provider, mode, fallback }    ← model yang sedang dicoba
//   { type: "fallback", fromLabel, toLabel, reason, restarted } ← model berganti otomatis
//   { type: "reset" }                                     ← jawaban diulang dari awal
//   { type: "thinking", text }                            ← ringkasan proses berpikir model
//   { type: "text", text }                                ← potongan jawaban
//   { type: "done", chatId, answer, durationMs, blocked? }
//   { type: "error", error, limitReached? }
//
// Alur: runStream → (blocked? selesai) → searchDocuments → runModelChain (attemptModel per model)
//       → finishStream (simpan riwayat & kirim "done").
// Objek `run` membawa parameter request, fungsi `send`, waktu mulai, dan status pembatalan.
// ==========================================================

// Pengirim event NDJSON; berhenti diam-diam bila klien memutus koneksi
function createSender(controller) {
  const encoder = new TextEncoder();
  let closed = false;
  const send = (event) => {
    if (closed) return;
    try {
      controller.enqueue(encoder.encode(JSON.stringify(event) + "\n"));
    } catch {
      closed = true; // klien memutus koneksi
    }
  };
  send.close = () => {
    if (closed) return;
    closed = true;
    try { controller.close(); } catch {}
  };
  return send;
}

const elapsed = (run) => Date.now() - run.startedAt;

// 0. Permintaan membocorkan instruksi/kredensial: dijawab dengan pesan tetap.
//    AI tidak dipanggil, tidak ada yang disimpan, kuota tidak terpakai.
function sendBlockedRequest(run) {
  console.warn("[AI-SECURITY] Permintaan informasi internal diblok:", run.attack.reason);
  run.send({ type: "text", text: BLOCKED_REQUEST_MESSAGE });
  run.send({ type: "done", chatId: run.existingChat?.id ?? null, answer: BLOCKED_REQUEST_MESSAGE, model: null, mode: run.mode, blocked: true, durationMs: elapsed(run) });
}

// 1. Cari dokumen
async function searchDocuments(run) {
  run.send({ type: "step", step: "search", state: "active" });
  const { matches, retrievedCount, filteredCount } = await retrieveDocuments(run.message);
  if (run.isCancelled()) return null; // dihentikan sebelum AI dipanggil → tidak ada yang disimpan
  const { uniqueCount, docs } = summarizeSources(matches);
  run.send({ type: "sources", count: retrievedCount, used: matches.length, filtered: filteredCount, uniqueCount, docs });
  run.send({ type: "step", step: "search", state: "done" });
  return matches;
}

// Bahan bersama semua percobaan model: kekuatan dokumen, judul dokumen, penanda acak & penjaga output
function prepareAnswer(matches) {
  const { boundary, canary } = createRequestSecrets();
  return {
    matches,
    evidence: assessEvidence(matches),
    docTitles: docTitlesOf(matches),
    boundary,
    canary,
    guard: createOutputGuard({ canary, fingerprints: PROMPT_FINGERPRINTS, secrets: secretEnvValues() }),
  };
}

// Alasan model pilihan dilewati sejak awal: sedang cooldown, atau tidak tersedia (mis. tanpa key Groq)
function skippedReason(chain, mode) {
  if (!chain.some((c) => c.mode === mode && c.coolingDown)) return "unavailable";
  return cooldownOf(MODE_CONFIG[mode].model)?.reason === "limit_daily" ? "cooldown_daily" : "cooldown";
}

function initialFallback(chain, mode) {
  if (chain[0].mode === mode) return null;
  return { label: MODE_CONFIG[mode].label, kind: skippedReason(chain, mode), emitted: false };
}

function announceFallback(send, previous, c) {
  if (!previous) return;
  if (previous.emitted) send({ type: "reset" });
  send({ type: "fallback", fromLabel: previous.label, toLabel: c.label, reason: FALLBACK_REASON_TEXT[previous.kind] || FALLBACK_REASON_TEXT.unknown, restarted: previous.emitted });
}

function buildPrompts(run, c, prep) {
  // Groq: konteks dibatasi ke potongan teratas agar muat dalam batas token gratis
  const usedMatches = c.maxChunks ? prep.matches.slice(0, c.maxChunks) : prep.matches;
  const systemPrompt = buildSystemPrompt({
    preferences: run.preferences, boundary: prep.boundary, canary: prep.canary, questionType: run.questionType,
    evidence: prep.evidence, attackFlags: run.attack.flags, hasPersonalContext: !!run.user.personalContext,
  });
  const userContent = buildUserContent({ matches: usedMatches, personalContext: run.user.personalContext, message: run.message, boundary: prep.boundary });
  return { usedMatches, systemPrompt, userContent };
}

// Satu potongan dari model. Mengembalikan "blocked" bila penjaga output menemukan kebocoran.
function handlePart(run, part, prep, state, progress) {
  if (part.type === "usage") {
    state.usage = part;
    return null;
  }
  progress.emitted = true;
  if (part.type === "thinking") {
    run.send({ type: "thinking", text: part.text });
    return null;
  }
  if (!state.writing) {
    state.writing = true;
    run.send({ type: "step", step: "think", state: "done" });
    run.send({ type: "step", step: "write", state: "active" });
  }
  const r = prep.guard.push(part.text);
  if (r.blocked) {
    state.blockedOutput = r.blocked;
    return "blocked";
  }
  if (r.emit) run.send({ type: "text", text: r.emit });
  return null;
}

// Sisa teks yang ditahan penjaga output; jawaban tanpa teks = gagal → model berikutnya
function flushGuard(run, c, prep, state) {
  const r = prep.guard.flush();
  if (r.blocked) state.blockedOutput = r.blocked;
  else if (r.emit) run.send({ type: "text", text: r.emit });
  if (!state.blockedOutput && !prep.guard.text.trim()) {
    throw Object.assign(new Error(`Model ${c.model} selesai tanpa teks jawaban`), { emptyResponse: true });
  }
}

async function consumeModelStream(run, c, prompts, attempt, prep, state, progress) {
  const parts = openModelStream(c, { systemPrompt: prompts.systemPrompt, userContent: prompts.userContent, signal: attempt.controller.signal });
  for await (const part of withStreamTimeouts(parts, { ...STREAM_TIMEOUTS, onTimeout: attempt.stop })) {
    if (run.isCancelled()) break;
    if (handlePart(run, part, prep, state, progress) === "blocked") {
      attempt.stop();
      break;
    }
  }
  if (!run.isCancelled() && !state.blockedOutput) flushGuard(run, c, prep, state);
}

// Satu percobaan model → "done" (berhasil / dihentikan saat menjawab), "next" (coba model
// berikutnya) atau "stop" (dihentikan pengguna / error yang tidak perlu fallback).
async function attemptModel(run, c, prep, state) {
  const prompts = buildPrompts(run, c, prep);
  run.send({ type: "model", model: c.model, provider: c.provider, mode: c.mode, fallback: c.mode !== run.mode, contextChunks: prompts.usedMatches.length });

  // Setiap percobaan punya pembatal sendiri (timeout), tetap ikut berhenti bila pengguna menekan Stop
  const controller = new AbortController();
  const attempt = { controller, stop: () => controller.abort() };
  run.abortController.signal.addEventListener("abort", attempt.stop);
  prep.guard.reset();
  state.usage = null;
  const progress = { emitted: false };
  try {
    await consumeModelStream(run, c, prompts, attempt, prep, state, progress);
    return "done";
  } catch (llmError) {
    if (run.isCancelled()) return "stop"; // dihentikan pengguna, bukan error
    const info = classifyModelError(llmError, { provider: c.provider });
    console.error(`LLM Stream Error (${c.model}) [${cooldownReasonOf(info)}]:`, llmError?.message);
    coolDown(c, info);
    state.lastError = info;
    state.previous = { label: c.label, kind: cooldownReasonOf(info), emitted: progress.emitted };
    return info.fallback ? "next" : "stop";
  } finally {
    run.abortController.signal.removeEventListener("abort", attempt.stop);
  }
}

// 2. AI berpikir & menulis. Model dicoba sesuai rantai prioritas (hasil Ragas). Jika gagal
//    (kuota/token habis, server sibuk, timeout, dll.), pindah ke model berikutnya dan
//    pengguna diberi tahu; bila gagal di tengah jawaban, jawaban diulang dari awal.
async function runModelChain(run, prep) {
  const chain = buildModelChain(run.mode);
  const state = { writing: false, used: null, usage: null, blockedOutput: null, lastError: null, previous: initialFallback(chain, run.mode) };
  for (const c of chain) {
    announceFallback(run.send, state.previous, c);
    const outcome = await attemptModel(run, c, prep, state);
    if (outcome === "done") state.used = c;
    if (outcome !== "next") break;
  }
  return state;
}

// Jawaban memuat informasi internal (prompt sistem, kredensial) → diganti, tidak disimpan.
// Model sudah menjawab, jadi kuota tetap terpakai.
async function sendBlockedOutput(run, state, usageInfo) {
  console.warn("[AI-SECURITY] Jawaban diblok:", state.blockedOutput);
  await recordUsage(run.userId, usageInfo);
  run.send({ type: "reset" });
  run.send({ type: "text", text: BLOCKED_OUTPUT_MESSAGE });
  run.send({ type: "step", step: "write", state: "done" });
  run.send({ type: "done", chatId: run.existingChat?.id ?? null, answer: BLOCKED_OUTPUT_MESSAGE, model: state.used.model, mode: state.used.mode, blocked: true, quota: quotaAfterAnswer(run.quota), durationMs: elapsed(run) });
}

// 3. Guardrail setelah jawaban selesai (sumber yang tidak ada di dokumen & catatan konsultasi),
// 4. simpan ke riwayat (sama seperti mode JSON), lalu kirim event "done".
async function completeAnswer(run, prep, state, answer, usageInfo) {
  const notes = guardrailNotes(answer, { questionType: run.questionType, docTitles: prep.docTitles });
  if (notes.text) {
    run.send({ type: "text", text: notes.text });
    answer += notes.text;
  }

  const chatSession = await saveExchange({ existingChat: run.existingChat, userId: run.userId, message: run.message, answer, usage: usageInfo });
  if (!chatSession) {
    run.send({ type: "error", error: "Sesi chat tidak ditemukan" });
    return;
  }
  const { used } = state;
  persistAvailable(used.model, used.provider);
  const modelWarning = await modelDailyWarning(used);

  run.send({ type: "step", step: "write", state: "done" });
  run.send({
    type: "done", chatId: chatSession.id, answer, model: used.model, mode: used.mode,
    questionType: run.questionType, evidence: prep.evidence.level, unverifiedCitations: notes.unverifiedCount,
    quota: quotaAfterAnswer(run.quota), modelWarning,
    durationMs: elapsed(run),
  });
}

async function finishStream(run, prep, state) {
  const answer = prep.guard.text;
  const usageInfo = { model: state.used?.model, mode: state.used?.mode, inputTokens: state.usage?.input, outputTokens: state.usage?.output };

  // Dihentikan pengguna (tombol Stop): tidak ada yang disimpan ke riwayat,
  // sehingga pertanyaan bisa diedit & dikirim ulang tanpa meninggalkan chat setengah jadi.
  // Jika AI sudah sempat menulis jawaban, kuota tetap terpakai (mencegah "Stop sebelum
  // selesai" dipakai untuk bertanya tanpa batas).
  if (run.isCancelled()) {
    if (answer.trim()) await recordUsage(run.userId, usageInfo);
    return;
  }
  if (!state.used) {
    run.send({ type: "error", error: state.lastError?.kind === "limit" ? QUOTA_ERROR_MESSAGE : GENERIC_ERROR_MESSAGE });
    return;
  }
  if (state.blockedOutput) {
    await sendBlockedOutput(run, state, usageInfo);
    return;
  }
  if (!answer.trim()) throw new Error("Jawaban AI kosong");
  await completeAnswer(run, prep, state, answer, usageInfo);
}

async function runStream(run) {
  if (run.attack.block) {
    sendBlockedRequest(run);
    return;
  }
  // Cooldown dari instance lain dibaca bersamaan dengan pencarian dokumen (tidak menambah waktu tunggu)
  const cooldownSync = syncCooldowns(prisma);
  const matches = await searchDocuments(run);
  if (!matches) return;
  const prep = prepareAnswer(matches);

  run.send({ type: "step", step: "think", state: "active" });
  await cooldownSync;
  const state = await runModelChain(run, prep);
  await finishStream(run, prep, state);
}

// request: { message, user, userId, existingChat, mode, preferences, attack, questionType, quota }
export function streamChatResponse(request) {
  // Tombol "Stop" di frontend membatalkan request → stream di-cancel → pemanggilan AI ikut dihentikan
  const abortController = new AbortController();
  let cancelled = false;

  const stream = new ReadableStream({
    async start(controller) {
      const send = createSender(controller);
      const run = { ...request, send, startedAt: Date.now(), abortController, isCancelled: () => cancelled };
      try {
        await runStream(run);
      } catch (error) {
        if (cancelled) return;
        console.error("API Chat Stream Error:", error);
        send({ type: "error", error: GENERIC_ERROR_MESSAGE });
      } finally {
        send.close();
      }
    },
    cancel() {
      cancelled = true;
      abortController.abort();
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      "X-Accel-Buffering": "no",
    },
  });
}
