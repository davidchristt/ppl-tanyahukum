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
//
// PENJELASAN UNTUK PEMULA:
// - NDJSON = "Newline Delimited JSON": setiap baris adalah satu objek JSON. Browser membaca baris
//   demi baris selagi server masih bekerja, jadi pengguna melihat progres secara langsung.
// - Arti setiap event (dibaca frontend, lihat lib/client/chat.js):
//   step     → indikator tahap di UI: "search" (mencari dokumen), "think" (AI berpikir), "write" (AI menulis);
//              state "active" = sedang berjalan, "done" = selesai.
//   sources  → ringkasan dokumen yang ditemukan. Field tambahan: used (jumlah potongan dipakai setelah dibersihkan),
//              filtered (jumlah potongan sampah/duplikat yang dibuang), uniqueCount (jumlah dokumen unik).
//   model    → model yang sedang dicoba; fallback true = bukan model pilihan pengguna; contextChunks = jumlah potongan di prompt.
//   fallback → pemberitahuan pindah model, mis. "Gemini 3.6 Flash kena limit, diganti ke Qwen 3.8".
//   reset    → frontend harus MENGHAPUS teks jawaban yang sudah tampil (jawaban diulang / diganti pesan blokir).
//   thinking → potongan penalaran model (hanya mode Berpikir).
//   text     → potongan jawaban; frontend menyambungnya satu per satu.
//   done     → selesai. Berisi chatId, jawaban final, model, mode, questionType, evidence, unverifiedCitations,
//              quota (sisa kuota pengguna), modelWarning, durationMs; blocked true bila diblok keamanan.
//   error    → gagal; error = pesan untuk ditampilkan.
// - Posisi dalam alur RAG: file ini adalah "dirigen" yang memanggil semua langkah:
//   pertanyaan → retrieval.js (Voyage + Pinecone) → chatPrompt.js (prompt) → modelStreams.js (Gemini/Groq)
//   → stream NDJSON ke browser → persistence.js (simpan riwayat & kuota).

// Pengirim event NDJSON; berhenti diam-diam bila klien memutus koneksi
/**
 * createSender — Membuat fungsi `send(event)` untuk mengirim satu event NDJSON ke browser.
 * Dipakai oleh: streamChatResponse() di file ini (hasilnya disimpan sebagai run.send).
 * Parameter:
 *  - controller: pengendali ReadableStream (untuk memasukkan data ke stream).
 * Alur:
 *  - send(event): ubah objek ke teks JSON + "\n", ubah ke byte, masukkan ke stream. Jika gagal
 *    (browser sudah menutup koneksi) → tandai closed, kiriman berikutnya diabaikan.
 *  - send.close(): menutup stream sekali saja (error saat menutup diabaikan).
 * Mengembalikan: fungsi send (dengan properti close).
 */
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

/**
 * elapsed — Menghitung lama proses (ms) sejak request dimulai; dikirim sebagai durationMs di event "done".
 * Dipakai oleh: sendBlockedRequest(), sendBlockedOutput(), completeAnswer() di file ini.
 * Parameter: run (berisi startedAt). Mengembalikan: angka milidetik.
 */
const elapsed = (run) => Date.now() - run.startedAt;

// 0. Permintaan membocorkan instruksi/kredensial: dijawab dengan pesan tetap.
//    AI tidak dipanggil, tidak ada yang disimpan, kuota tidak terpakai.
/**
 * sendBlockedRequest — Membalas permintaan berbahaya dengan pesan tetap tanpa memanggil AI.
 * Dipakai oleh: runStream() di file ini (bila run.attack.block bernilai true).
 * Parameter: run. Alur: kirim event "text" berisi BLOCKED_REQUEST_MESSAGE lalu "done" dengan blocked: true.
 * Mengembalikan: tidak ada.
 */
function sendBlockedRequest(run) {
  console.warn("[AI-SECURITY] Permintaan informasi internal diblok:", run.attack.reason);
  run.send({ type: "text", text: BLOCKED_REQUEST_MESSAGE });
  run.send({ type: "done", chatId: run.existingChat?.id ?? null, answer: BLOCKED_REQUEST_MESSAGE, model: null, mode: run.mode, blocked: true, durationMs: elapsed(run) });
}

// 1. Cari dokumen
/**
 * searchDocuments — Langkah 1 alur streaming: mencari dokumen hukum dan memberi tahu browser.
 * Dipakai oleh: runStream() di file ini.
 * Posisi dalam alur RAG: pertanyaan → embedding Voyage → Pinecone.
 * Parameter: run (berisi message, send, isCancelled).
 * Alur:
 *  1. Kirim step search "active".
 *  2. Cari dokumen (retrieveDocuments). Jika pengguna sudah menekan Stop → kembalikan null.
 *  3. Kirim event "sources" (ringkasan dokumen) dan step search "done".
 * Mengembalikan: Promise berisi array potongan dokumen (matches) atau null bila dibatalkan.
 */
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
/**
 * prepareAnswer — Menyiapkan bahan yang sama untuk semua percobaan model (agar tidak dihitung ulang saat fallback).
 * Dipakai oleh: runStream() di file ini.
 * Parameter:
 *  - matches: potongan dokumen hasil pencarian.
 * Alur: buat boundary & canary, nilai kekuatan dokumen (assessEvidence), kumpulkan judul dokumen,
 *       dan buat penjaga output (createOutputGuard).
 * Mengembalikan: objek `prep` { matches, evidence, docTitles, boundary, canary, guard }.
 */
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
/**
 * skippedReason — Menjelaskan kenapa model pilihan pengguna tidak dicoba pertama kali.
 * Dipakai oleh: initialFallback() di file ini.
 * Parameter:
 *  - chain: rantai model dari buildModelChain; mode: mode pilihan pengguna.
 * Alur: model pilihan tidak ada di rantai sebagai "coolingDown" → "unavailable" (mis. tanpa GROQ_API_KEY);
 *       ada dan sedang cooldown karena limit harian → "cooldown_daily"; selain itu → "cooldown".
 * Mengembalikan: kunci alasan untuk FALLBACK_REASON_TEXT (lib/modelRouter.js).
 */
function skippedReason(chain, mode) {
  if (!chain.some((c) => c.mode === mode && c.coolingDown)) return "unavailable";
  return cooldownOf(MODE_CONFIG[mode].model)?.reason === "limit_daily" ? "cooldown_daily" : "cooldown";
}

/**
 * initialFallback — Menyiapkan pemberitahuan fallback awal bila model pertama di rantai BUKAN pilihan pengguna.
 * Dipakai oleh: runModelChain() di file ini (nilai awal state.previous).
 * Parameter: chain, mode (sama seperti skippedReason).
 * Mengembalikan: null bila model pilihan dicoba pertama; selain itu { label, kind, emitted: false }.
 */
function initialFallback(chain, mode) {
  if (chain[0].mode === mode) return null;
  return { label: MODE_CONFIG[mode].label, kind: skippedReason(chain, mode), emitted: false };
}

/**
 * announceFallback — Mengirim event "fallback" (dan "reset" bila perlu) sebelum mencoba model berikutnya.
 * Dipakai oleh: runModelChain() di file ini.
 * Parameter:
 *  - send: fungsi pengirim event; previous: info model sebelumnya yang gagal/dilewati (null = tidak ada);
 *  - c: model yang akan dicoba sekarang.
 * Alur: tidak ada previous → diam. Model sebelumnya sempat menulis (emitted) → kirim "reset" dulu agar
 *       teks setengah jadi dihapus di browser, lalu kirim "fallback" berisi label lama, label baru, alasan.
 * Mengembalikan: tidak ada.
 */
function announceFallback(send, previous, c) {
  if (!previous) return;
  if (previous.emitted) send({ type: "reset" });
  send({ type: "fallback", fromLabel: previous.label, toLabel: c.label, reason: FALLBACK_REASON_TEXT[previous.kind] || FALLBACK_REASON_TEXT.unknown, restarted: previous.emitted });
}

/**
 * buildPrompts — Menyusun prompt sistem & isi pesan pengguna untuk SATU model tertentu.
 * Dipakai oleh: attemptModel() di file ini.
 * Posisi dalam alur RAG: langkah "Pinecone → prompt".
 * Parameter: run (data request), c (entri model), prep (bahan dari prepareAnswer).
 * Alur: potong jumlah dokumen bila model punya maxChunks (Groq) → buildSystemPrompt → buildUserContent.
 * Mengembalikan: { usedMatches, systemPrompt, userContent }.
 */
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
/**
 * handlePart — Memproses satu bagian yang diterima dari model saat streaming.
 * Dipakai oleh: consumeModelStream() di file ini.
 * Parameter:
 *  - run; part: { type: "thinking"|"text"|"usage", ... }; prep (berisi guard);
 *  - state: status bersama rantai model (writing, usage, blockedOutput, ...);
 *  - progress: { emitted } — apakah model ini sudah mengirim sesuatu ke browser.
 * Alur:
 *  1. "usage" → simpan jumlah token saja.
 *  2. "thinking" → teruskan sebagai event "thinking".
 *  3. "text" pertama → tutup step think & buka step write.
 *  4. Teks dilewatkan ke penjaga output: bocor → kembalikan "blocked"; aman → kirim event "text".
 * Mengembalikan: "blocked" atau null.
 */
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
/**
 * flushGuard — Mengirim sisa teks yang masih ditahan penjaga output setelah model selesai.
 * Dipakai oleh: consumeModelStream() di file ini.
 * Parameter: run, c (model), prep, state.
 * Alur: flush penjaga; bocor → tandai blockedOutput; aman → kirim sisa teks. Jika jawaban kosong sama
 *       sekali → lempar error emptyResponse (classifyModelError → "empty" → coba model berikutnya).
 * Mengembalikan: tidak ada (bisa melempar error).
 */
function flushGuard(run, c, prep, state) {
  const r = prep.guard.flush();
  if (r.blocked) state.blockedOutput = r.blocked;
  else if (r.emit) run.send({ type: "text", text: r.emit });
  if (!state.blockedOutput && !prep.guard.text.trim()) {
    throw Object.assign(new Error(`Model ${c.model} selesai tanpa teks jawaban`), { emptyResponse: true });
  }
}

/**
 * consumeModelStream — Membuka stream model lalu membaca seluruh bagiannya sampai selesai.
 * Dipakai oleh: attemptModel() di file ini.
 * Posisi dalam alur RAG: "model Gemini/Groq → stream NDJSON ke browser".
 * Parameter: run, c (model), prompts, attempt ({ controller, stop }), prep, state, progress.
 * Alur:
 *  1. openModelStream dibungkus withStreamTimeouts (berhenti bila model diam terlalu lama).
 *  2. Setiap bagian → handlePart. Dibatalkan pengguna → berhenti. Diblok penjaga → hentikan request & berhenti.
 *  3. Selesai normal → flushGuard.
 * Mengembalikan: Promise tanpa nilai (error dari model diteruskan ke attemptModel).
 */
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
/**
 * attemptModel — Mencoba menjawab dengan SATU model dari rantai.
 * Dipakai oleh: runModelChain() di file ini.
 * Parameter: run, c (entri model), prep, state.
 * Alur:
 *  1. Susun prompt; kirim event "model".
 *  2. Buat AbortController khusus percobaan ini dan sambungkan ke tombol Stop pengguna.
 *  3. Kosongkan penjaga output & data token (sisa percobaan sebelumnya).
 *  4. Baca stream (consumeModelStream). Sukses → "done".
 *  5. Error: dibatalkan pengguna → "stop"; lainnya → golongkan (classifyModelError), istirahatkan model
 *     (coolDown), simpan info untuk pemberitahuan fallback → "next" atau "stop".
 *  6. finally: lepas sambungan ke tombol Stop.
 * Mengembalikan: Promise<"done"|"next"|"stop">.
 */
async function attemptModel(run, c, prep, state) {
  const prompts = buildPrompts(run, c, prep);
  run.send({ type: "model", model: c.model, provider: c.provider, mode: c.mode, fallback: c.mode !== run.mode, contextChunks: prompts.usedMatches.length });

  // Setiap percobaan punya pembatal sendiri (timeout), tetap ikut berhenti bila pengguna menekan Stop
  const controller = new AbortController();
  const attempt = { controller, stop: () => controller.abort() };
  // Saat pengguna menekan Stop (abortController utama dibatalkan) → percobaan ini juga dibatalkan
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
/**
 * runModelChain — Langkah 2 alur streaming: mencoba model satu per satu sesuai rantai fallback.
 * Dipakai oleh: runStream() di file ini.
 * Parameter: run, prep.
 * Alur:
 *  1. Susun rantai model (buildModelChain) dan state awal.
 *  2. Untuk tiap model: umumkan fallback (jika ada) → attemptModel.
 *     "done" → catat model yang dipakai (state.used) lalu berhenti; "stop" → berhenti; "next" → lanjut.
 * Mengembalikan: Promise berisi `state` (used, usage, blockedOutput, lastError, ...).
 */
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
/**
 * sendBlockedOutput — Mengganti jawaban yang bocor dengan pesan blokir.
 * Dipakai oleh: finishStream() di file ini.
 * Parameter: run, state, usageInfo (model & token untuk dicatat).
 * Alur: catat kuota (recordUsage) → "reset" (hapus teks di browser) → "text" pesan blokir → step write "done" → "done" (blocked: true).
 * Mengembalikan: Promise tanpa nilai.
 */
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
/**
 * completeAnswer — Menyelesaikan jawaban yang sukses: tambah catatan guardrail, simpan, kirim "done".
 * Dipakai oleh: finishStream() di file ini.
 * Posisi dalam alur RAG: langkah terakhir "simpan riwayat & kuota".
 * Parameter: run, prep, state, answer (teks jawaban), usageInfo.
 * Alur:
 *  1. guardrailNotes → bila ada catatan, kirim sebagai "text" dan tempel ke jawaban.
 *  2. saveExchange (riwayat + kuota). Gagal dapat Chat → event "error".
 *  3. Tandai model tersedia (persistAvailable) dan cek peringatan kuota model (modelDailyWarning).
 *  4. Kirim step write "done" lalu event "done" lengkap.
 * Mengembalikan: Promise tanpa nilai.
 */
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

/**
 * finishStream — Memutuskan akhir cerita setelah rantai model selesai.
 * Dipakai oleh: runStream() di file ini.
 * Parameter: run, prep, state.
 * Alur:
 *  1. Dibatalkan pengguna → catat kuota hanya bila AI sudah menulis; tidak ada yang disimpan ke riwayat.
 *  2. Tidak ada model yang berhasil → event "error" (pesan kuota bila error terakhir "limit").
 *  3. Jawaban bocor → sendBlockedOutput.
 *  4. Jawaban kosong → lempar error (ditangkap streamChatResponse → event "error").
 *  5. Normal → completeAnswer.
 * Mengembalikan: Promise tanpa nilai.
 */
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

/**
 * runStream — Alur lengkap satu pertanyaan mode streaming (dari blokir keamanan sampai "done").
 * Dipakai oleh: streamChatResponse() di file ini.
 * Parameter: run (data request + send + startedAt + abortController + isCancelled).
 * Alur:
 *  0. Permintaan berbahaya → sendBlockedRequest, selesai.
 *  1. Mulai syncCooldowns (TANPA ditunggu dulu) sambil mencari dokumen (searchDocuments).
 *  2. Siapkan bahan jawaban (prepareAnswer), kirim step think "active".
 *  3. Tunggu syncCooldowns selesai, lalu jalankan rantai model (runModelChain).
 *  4. Tutup alur (finishStream).
 * Mengembalikan: Promise tanpa nilai.
 */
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
/**
 * streamChatResponse — Pintu masuk mode streaming: membuat Response berisi stream NDJSON.
 * Dipakai oleh: app/api/chat/route.js (POST dengan { stream: true }).
 * Parameter:
 *  - request: objek yang disiapkan route chat (lihat baris komentar di atas).
 * Alur:
 *  1. Siapkan AbortController & penanda `cancelled` untuk tombol Stop.
 *  2. Buat ReadableStream: saat dimulai (start) → buat `send`, rakit objek `run`, jalankan runStream.
 *     Error tak terduga → event "error" (kecuali sudah dibatalkan). Akhirnya stream selalu ditutup.
 *  3. cancel() dipanggil otomatis saat browser memutus koneksi → tandai cancelled & batalkan pemanggilan AI.
 *  4. Kembalikan Response status 200 dengan header NDJSON tanpa cache/buffering.
 * Mengembalikan: objek Response (langsung, tanpa menunggu AI selesai).
 * Catatan: "X-Accel-Buffering: no" mencegah proxy (mis. Nginx) menahan data, agar potongan langsung sampai.
 */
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
