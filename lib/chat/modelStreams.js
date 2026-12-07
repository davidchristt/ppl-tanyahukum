import { ChatGoogleGenerativeAI } from "@langchain/google-genai";
import { HumanMessage, SystemMessage } from "@langchain/core/messages";
import { recordRateLimitHeaders } from "@/lib/modelRouter";

// Pemanggilan model AI. Setiap stream menghasilkan bagian
// { type: "thinking" | "text", text } dan { type: "usage", input, output }.

// Konfigurasi thinking per model Gemini.
// - Gemini 2.5: thinking aktif default; dimatikan dengan budget 0.
// - Gemini 3.x Flash: thinking aktif default; versi "lite" tidak berpikir kecuali diberi budget.
// - Gemini 3.x menolak budget 0 → untuk "tanpa thinking" dipakai default (lite) / level rendah.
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

function groqRequestBody({ model, reasoningEffort, systemPrompt, userContent }) {
  return {
    model,
    stream: true,
    temperature: 0.2,
    max_tokens: 2048,
    ...(reasoningEffort ? { reasoning_effort: reasoningEffort } : {}),
    // Qwen: penalaran dipisah dari jawaban (bukan tag <think> di dalam teks)
    ...(model.startsWith("qwen/") ? { reasoning_format: "parsed" } : {}),
    messages: [
      { role: "system", content: systemPrompt },
      { role: "user", content: userContent },
    ],
  };
}

async function groqHttpError(res) {
  const err = new Error(`Groq ${res.status}: ${(await res.text()).slice(0, 200)}`);
  err.status = res.status;
  const retryAfter = Number(res.headers?.get?.("retry-after"));
  if (Number.isFinite(retryAfter) && retryAfter > 0) err.retryAfterMs = retryAfter * 1000;
  return err;
}

// Baris Server-Sent Events ("data: {...}") dari body respons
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

function parseSseData(line) {
  if (!line.startsWith("data: ") || line.includes("[DONE]")) return null;
  try {
    return JSON.parse(line.slice(6));
  } catch {
    return null;
  }
}

function* groqPayloadParts(payload, thinking) {
  const delta = payload.choices?.[0]?.delta || {};
  // Mode Kilat: penalaran singkat GPT-OSS tidak ditampilkan
  if (delta.reasoning && thinking) yield { type: "thinking", text: delta.reasoning };
  if (delta.content) yield { type: "text", text: delta.content };
  const usage = payload.usage || payload.x_groq?.usage;
  if (usage) yield { type: "usage", input: usage.prompt_tokens ?? null, output: usage.completion_tokens ?? null };
}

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
export function answerTextOf(response) {
  if (typeof response.content === "string") return response.content;
  return contentParts(response.content).filter((p) => p.type === "text").map((p) => p.text).join("");
}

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
export function openModelStream(c, { systemPrompt, userContent, signal }) {
  return c.provider === "groq"
    ? streamGroq({ model: c.model, thinking: c.thinking, reasoningEffort: c.reasoningEffort, systemPrompt, userContent, signal })
    : streamGemini({ model: c.model, thinking: c.thinking, systemPrompt, userContent, signal });
}
