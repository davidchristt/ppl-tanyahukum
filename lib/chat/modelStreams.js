import { ChatGoogleGenerativeAI } from "@langchain/google-genai";
import { HumanMessage, SystemMessage } from "@langchain/core/messages";
import { recordRateLimitHeaders } from "@/lib/modelRouter";

// Pemanggilan model AI. Setiap stream menghasilkan bagian
// { type: "thinking" | "text", text } dan { type: "usage", input, output }.
//
// PENJELASAN UNTUK PEMULA — ini bagian "G" (Generation) dari RAG: prompt yang sudah disusun dikirim
// ke model AI, lalu jawaban diterima SEDIKIT DEMI SEDIKIT (streaming) agar pengguna bisa melihat
// teks muncul langsung. Dua penyedia: Gemini (lewat library LangChain) dan Groq (lewat fetch biasa).
// Arti bagian yang dihasilkan:
//   thinking → potongan penalaran model (ditampilkan di panel "berpikir")
//   text     → potongan jawaban
//   usage    → jumlah token masuk (input) & keluar (output), dicatat untuk halaman Penggunaan
// Fungsi `async function*` = "async generator": mengeluarkan nilai satu per satu dengan `yield`,
// dan pemanggil membacanya dengan `for await (... of ...)`.

// Konfigurasi thinking per model Gemini.
// - Gemini 2.5: thinking aktif default; dimatikan dengan budget 0.
// - Gemini 3.x Flash: thinking aktif default; versi "lite" tidak berpikir kecuali diberi budget.
// - Gemini 3.x menolak budget 0 → untuk "tanpa thinking" dipakai default (lite) / level rendah.
/**
 * thinkingConfigFor — Menentukan pengaturan "berpikir" (thinking) yang cocok untuk model Gemini tertentu.
 * Dipakai oleh: streamGemini() di file ini.
 * Parameter:
 *  - model: id model Gemini.
 *  - thinking: true = mode Berpikir, false = mode Kilat.
 * Alur:
 *  1. Mode Kilat: Gemini 2.5 → budget 0; versi lite → tanpa pengaturan (default sudah tidak berpikir);
 *     lainnya → thinkingLevel "low".
 *  2. Mode Berpikir: tampilkan penalaran (includeThoughts); versi lite 3.x diberi budget 1024 token.
 * Mengembalikan: objek thinkingConfig, atau undefined.
 */
function thinkingConfigFor(model, thinking) {
  const isGemini25 = model.startsWith("gemini-2.5");
  const isLite = model.includes("lite");
  if (!thinking) {
    if (isGemini25) return { thinkingBudget: 0 };
    return isLite ? undefined : { thinkingLevel: "low" };
  }
  if (isGemini25 || !isLite) return { includeThoughts: true };
  return { includeThoughts: true, thinkingBudget: 1024 };
}

// ── Groq (API kompatibel OpenAI) ─────────────────────────────────────────────

/**
 * groqRequestBody — Menyusun isi (body) request HTTP ke API Groq.
 * Dipakai oleh: streamGroq() di file ini.
 * Parameter (satu objek):
 *  - model, reasoningEffort: dari MODE_CONFIG (lib/modelRouter.js).
 *  - systemPrompt, userContent: hasil lib/chatPrompt.js.
 * Mengembalikan: objek body. temperature 0.2 = jawaban lebih konsisten/tidak "kreatif";
 *                max_tokens 2048 = panjang jawaban maksimal.
 */
function groqRequestBody({ model, reasoningEffort, systemPrompt, userContent }) {
  return {
    model,
    stream: true,
    temperature: 0.2,
    max_tokens: 2048,
    // Pola `...(syarat ? {...} : {})` = tambahkan properti hanya bila syaratnya terpenuhi
    ...(reasoningEffort ? { reasoning_effort: reasoningEffort } : {}),
    // Qwen: penalaran dipisah dari jawaban (bukan tag <think> di dalam teks)
    ...(model.startsWith("qwen/") ? { reasoning_format: "parsed" } : {}),
    messages: [
      { role: "system", content: systemPrompt },
      { role: "user", content: userContent },
    ],
  };
}

/**
 * groqHttpError — Membuat objek Error yang rapi dari respons Groq yang gagal (status bukan 2xx).
 * Dipakai oleh: streamGroq() di file ini.
 * Parameter:
 *  - res: objek Response dari fetch.
 * Alur:
 *  1. Pesan = "Groq <status>: <200 karakter pertama isi respons>"; simpan err.status.
 *  2. Jika ada header retry-after (detik) → simpan err.retryAfterMs (dipakai classifyModelError untuk cooldown).
 * Mengembalikan: Promise berisi Error (untuk dilempar pemanggil).
 */
async function groqHttpError(res) {
  const err = new Error(`Groq ${res.status}: ${(await res.text()).slice(0, 200)}`);
  err.status = res.status;
  const retryAfter = Number(res.headers?.get?.("retry-after"));
  if (Number.isFinite(retryAfter) && retryAfter > 0) err.retryAfterMs = retryAfter * 1000;
  return err;
}

// Baris Server-Sent Events ("data: {...}") dari body respons
/**
 * readSseLines — Membaca body respons streaming lalu memecahnya per baris teks.
 * Dipakai oleh: streamGroq() di file ini.
 * Parameter:
 *  - body: ReadableStream dari respons fetch.
 * Alur:
 *  1. Baca potongan byte, ubah ke teks (TextDecoder), tambahkan ke buffer.
 *  2. Pecah buffer per "\n"; baris terakhir mungkin belum lengkap → disimpan untuk putaran berikutnya.
 *  3. Keluarkan (yield) baris-baris yang sudah lengkap.
 * Mengembalikan: async generator berisi string per baris.
 */
async function* readSseLines(body) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  while (true) {
    const { value, done } = await reader.read();
    if (done) return;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop();
    yield* lines;
  }
}

/**
 * parseSseData — Mengubah satu baris SSE "data: {...}" menjadi objek JavaScript.
 * Dipakai oleh: streamGroq() di file ini.
 * Parameter:
 *  - line: satu baris teks.
 * Mengembalikan: objek hasil JSON.parse, atau null untuk baris bukan data, penanda akhir "[DONE]", atau JSON rusak.
 */
function parseSseData(line) {
  if (!line.startsWith("data: ") || line.includes("[DONE]")) return null;
  try {
    return JSON.parse(line.slice(6));
  } catch {
    return null;
  }
}

/**
 * groqPayloadParts — Mengubah satu paket data Groq menjadi bagian standar { type, ... }.
 * Dipakai oleh: streamGroq() di file ini.
 * Parameter:
 *  - payload: objek hasil parseSseData.
 *  - thinking: true jika mode Berpikir (penalaran ditampilkan).
 * Alur: delta.reasoning → "thinking" (hanya mode Berpikir), delta.content → "text", usage → "usage".
 * Mengembalikan: generator (biasa, bukan async) berisi 0–3 bagian.
 */
function* groqPayloadParts(payload, thinking) {
  const delta = payload.choices?.[0]?.delta || {};
  // Mode Kilat: penalaran singkat GPT-OSS tidak ditampilkan
  if (delta.reasoning && thinking) yield { type: "thinking", text: delta.reasoning };
  if (delta.content) yield { type: "text", text: delta.content };
  const usage = payload.usage || payload.x_groq?.usage;
  if (usage) yield { type: "usage", input: usage.prompt_tokens ?? null, output: usage.completion_tokens ?? null };
}

/**
 * streamGroq — Memanggil model di Groq secara streaming.
 * Dipakai oleh: openModelStream() di file ini.
 * Parameter (satu objek):
 *  - model, thinking, reasoningEffort: dari entri rantai model.
 *  - systemPrompt, userContent: isi prompt.
 *  - signal: sinyal pembatalan (AbortController) — dipakai bila pengguna menekan Stop atau timeout.
 * Alur:
 *  1. Kirim POST ke endpoint Groq (format kompatibel OpenAI) dengan GROQ_API_KEY.
 *  2. Catat header sisa limit (recordRateLimitHeaders), bahkan bila respons gagal.
 *  3. Gagal → lempar error (groqHttpError).
 *  4. Baca baris SSE satu per satu → ubah ke bagian thinking/text/usage → yield.
 * Mengembalikan: async generator bagian jawaban.
 */
async function* streamGroq({ model, thinking, reasoningEffort, systemPrompt, userContent, signal }) {
  const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    signal,
    headers: { Authorization: `Bearer ${process.env.GROQ_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify(groqRequestBody({ model, reasoningEffort, systemPrompt, userContent })),
  });
  // Sisa batas per menit dari header (dipakai halaman Penggunaan sebagai estimasi)
  recordRateLimitHeaders(model, res.headers);
  if (!res.ok) throw await groqHttpError(res);

  for await (const line of readSseLines(res.body)) {
    const payload = parseSseData(line);
    if (payload) yield* groqPayloadParts(payload, thinking);
  }
}

// ── Gemini (LangChain) ───────────────────────────────────────────────────────

/**
 * createLlm — Membuat objek model Gemini (lewat LangChain) yang siap dipanggil.
 * Dipakai oleh: streamGemini() di file ini dan invokeGeminiChain() di lib/chat/jsonChat.js.
 * Parameter:
 *  - model: id model Gemini.
 *  - thinkingConfig: pengaturan berpikir (opsional, dari thinkingConfigFor).
 * Mengembalikan: objek ChatGoogleGenerativeAI (punya method .stream() dan .invoke()).
 */
export function createLlm(model, thinkingConfig) {
  return new ChatGoogleGenerativeAI({
    apiKey: process.env.GOOGLE_API_KEY,
    model,
    temperature: 0.2,
    // Tanpa retry otomatis: jika kuota habis/server sibuk, langsung pindah ke model cadangan
    // (sebelumnya LangChain mengulang ±6 kali → pengguna menunggu ±100 detik).
    maxRetries: 0,
    ...(thinkingConfig ? { thinkingConfig } : {}),
  });
}

// Konten chunk Gemini bisa string atau array bagian ({ type: "thinking" | "text" })
/**
 * contentParts — Menyeragamkan isi potongan Gemini menjadi array { type: "thinking"|"text", text }.
 * Dipakai oleh: answerTextOf() dan streamGemini() di file ini.
 * Parameter:
 *  - content: isi potongan (string, atau array bagian).
 * Alur: string → satu bagian "text"; array → ambil bagian thinking/text saja; bagian berteks kosong dibuang.
 * Mengembalikan: array bagian.
 */
function contentParts(content) {
  if (typeof content === "string") return content ? [{ type: "text", text: content }] : [];
  if (!Array.isArray(content)) return [];
  return content
    .map((p) => {
      if (p?.type === "thinking") return { type: "thinking", text: p.thinking || "" };
      if (p?.type === "text") return { type: "text", text: p.text || "" };
      return null;
    })
    .filter((p) => p && p.text);
}

// Teks jawaban (tanpa penalaran) dari respons Gemini non-streaming
/**
 * answerTextOf — Mengambil teks jawaban saja (tanpa bagian penalaran) dari respons Gemini yang utuh.
 * Dipakai oleh: invokeGeminiChain() di lib/chat/jsonChat.js.
 * Parameter:
 *  - response: hasil llm.invoke().
 * Mengembalikan: string jawaban.
 */
export function answerTextOf(response) {
  if (typeof response.content === "string") return response.content;
  return contentParts(response.content).filter((p) => p.type === "text").map((p) => p.text).join("");
}

/**
 * streamGemini — Memanggil model Gemini secara streaming lewat LangChain.
 * Dipakai oleh: openModelStream() di file ini.
 * Parameter (satu objek):
 *  - model, thinking: dari entri rantai model.
 *  - systemPrompt, userContent: isi prompt (dibungkus SystemMessage & HumanMessage).
 *  - signal: sinyal pembatalan.
 * Alur:
 *  1. Buat objek model (createLlm) dengan pengaturan berpikir yang sesuai.
 *  2. Untuk setiap potongan: keluarkan bagian thinking/text, dan jumlahkan token pemakaian.
 *  3. Setelah selesai, keluarkan satu bagian "usage" berisi total token.
 * Mengembalikan: async generator bagian jawaban.
 */
async function* streamGemini({ model, thinking, systemPrompt, userContent, signal }) {
  const llm = createLlm(model, thinkingConfigFor(model, thinking));
  const chunks = await llm.stream([new SystemMessage(systemPrompt), new HumanMessage(userContent)], { signal });
  // LangChain melaporkan token per potongan sebagai SELISIH dari potongan sebelumnya,
  // jadi totalnya adalah penjumlahan.
  let usage = null;
  for await (const chunk of chunks) {
    yield* contentParts(chunk.content);
    const u = chunk.usage_metadata;
    if (u) {
      usage = {
        input: (usage?.input ?? 0) + (u.input_tokens ?? 0),
        output: (usage?.output ?? 0) + (u.output_tokens ?? 0),
      };
    }
  }
  if (usage) yield { type: "usage", ...usage };
}

// Stream jawaban dari model sesuai penyedianya (entri rantai model dari buildModelChain)
/**
 * openModelStream — Pintu masuk tunggal untuk memanggil model AI apa pun secara streaming.
 * Dipakai oleh: consumeModelStream() di lib/chat/streamChat.js.
 * Posisi dalam alur RAG: langkah "prompt → model Gemini/Groq".
 * Parameter:
 *  - c: satu entri rantai model dari buildModelChain() ({ provider, model, thinking, reasoningEffort, ... }).
 *  - systemPrompt, userContent, signal: diteruskan ke fungsi penyedia.
 * Alur: provider "groq" → streamGroq; selain itu → streamGemini.
 * Mengembalikan: async generator bagian { type: "thinking"|"text"|"usage", ... }.
 */
export function openModelStream(c, { systemPrompt, userContent, signal }) {
  return c.provider === "groq"
    ? streamGroq({ model: c.model, thinking: c.thinking, reasoningEffort: c.reasoningEffort, systemPrompt, userContent, signal })
    : streamGemini({ model: c.model, thinking: c.thinking, systemPrompt, userContent, signal });
}
