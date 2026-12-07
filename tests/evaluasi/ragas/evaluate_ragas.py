"""Tahap 2 evaluasi Ragas (v3): menilai jawaban dari generate_answers.mjs.

Metrik sama dengan Eval-2:
  Non-LLM : ROUGE-L, BLEU, String Similarity
  LLM     : Faithfulness, Answer Relevancy, Context Precision, Context Recall,
            Answer Correctness, Factual Correctness

- Metrik konteks hanya bergantung pada retrieval (sama untuk semua model), jadi dihitung
  sekali per pertanyaan: Context Precision@10 (10 potongan teratas, sebanding Eval-2) dan
  Context Recall untuk konteks yang benar-benar dibaca model (Gemini: semua hasil saring,
  Groq: 20 teratas).
- Metrik jawaban dihitung per (pertanyaan, mode) dengan konteks yang dibaca mode itu.
- Hasil disimpan bertahap ke results/scores_v3.json (aman dihentikan & dilanjutkan).

Pemakaian (dari folder tanyahukum/):
  tests/evaluasi/ragas/.venv/Scripts/python tests/evaluasi/ragas/evaluate_ragas.py
"""
import asyncio
import json
import math
import os
import sys
import time
from pathlib import Path

from dotenv import load_dotenv

load_dotenv(".env.local")
load_dotenv(".env")

from langchain_google_genai import ChatGoogleGenerativeAI, GoogleGenerativeAIEmbeddings
from ragas import RunConfig
from ragas.dataset_schema import SingleTurnSample
from ragas.embeddings import LangchainEmbeddingsWrapper
from ragas.llms import LangchainLLMWrapper
from ragas.metrics import (
    AnswerCorrectness,
    BleuScore,
    FactualCorrectness,
    Faithfulness,
    LLMContextPrecisionWithReference,
    LLMContextRecall,
    NonLLMStringSimilarity,
    ResponseRelevancy,
    RougeScore,
)

DIR = Path("tests/evaluasi/ragas")
RESULTS = DIR / "rag_results_v3.json"
OUT = DIR / "results" / "scores_v3.json"
JUDGE_MODEL = os.environ.get("RAGAS_JUDGE_MODEL", "gemini-3.5-flash-lite")
EMBED_MODEL = "models/gemini-embedding-001"
CONCURRENCY = int(os.environ.get("RAGAS_CONCURRENCY", "3"))
PRECISION_K = 10

run_config = RunConfig(timeout=300, max_retries=8, max_wait=90)

# Juri yang sama (model & parameter identik) bisa dijalankan dengan beberapa API key dari
# project berbeda → batas request/menit tier gratis dikalikan jumlah key. Penilaian tidak berubah.
API_KEYS = [k for k in [os.environ.get("GOOGLE_API_KEY"), os.environ.get("GOOGLE_API_KEY_EVAL")] if k]
# RAGAS_ONLY_EVAL_KEY=1 → hanya key evaluasi (mis. kuota harian key utama habis / dipakai aplikasi)
if os.environ.get("RAGAS_ONLY_EVAL_KEY") and os.environ.get("GOOGLE_API_KEY_EVAL"):
    API_KEYS = [os.environ["GOOGLE_API_KEY_EVAL"]]


def build_judge(api_key):
    llm = LangchainLLMWrapper(
        ChatGoogleGenerativeAI(model=JUDGE_MODEL, temperature=0, max_retries=6, google_api_key=api_key),
        run_config=run_config,
    )
    emb = LangchainEmbeddingsWrapper(
        GoogleGenerativeAIEmbeddings(model=EMBED_MODEL, google_api_key=api_key),
        run_config=run_config,
    )
    judge = {
        "context": {
            "context_precision@10": LLMContextPrecisionWithReference(llm=llm),
            "context_recall": LLMContextRecall(llm=llm),
        },
        "answer": {
            "faithfulness": Faithfulness(llm=llm),
            "answer_relevancy": ResponseRelevancy(llm=llm, embeddings=emb),
            "answer_correctness": AnswerCorrectness(llm=llm, embeddings=emb),
            "factual_correctness": FactualCorrectness(llm=llm),
        },
    }
    for m in [*judge["context"].values(), *judge["answer"].values()]:
        m.init(run_config)
    return judge


JUDGES = [build_judge(k) for k in API_KEYS]
NON_LLM_METRICS = {
    "rouge_l": RougeScore(rouge_type="rougeL", mode="fmeasure"),
    "bleu": BleuScore(),
    "string_similarity": NonLLMStringSimilarity(),
}
for m in NON_LLM_METRICS.values():
    m.init(run_config)


def load_json(path, default):
    return json.loads(path.read_text(encoding="utf-8")) if path.exists() else default


scores = load_json(OUT, {"judge": JUDGE_MODEL, "embeddings": EMBED_MODEL, "context": {}, "answers": {}})
lock = asyncio.Lock()


async def save():
    async with lock:
        OUT.parent.mkdir(parents=True, exist_ok=True)
        OUT.write_text(json.dumps(scores, indent=2, ensure_ascii=False), encoding="utf-8")


def done(bucket, key, name):
    v = scores[bucket].get(key, {}).get(name)
    return v is not None and not (isinstance(v, float) and math.isnan(v))


async def score(sem, bucket, key, name, metric, sample):
    if done(bucket, key, name):
        return
    async with sem:
        for attempt in range(3):
            t0 = time.time()
            try:
                value = float(await metric.single_turn_ascore(sample))
                break
            except Exception as e:  # kuota/parsing → coba lagi setelah jeda
                print(f"  ! {key} {name} percobaan {attempt + 1}: {str(e)[:160]}", flush=True)
                value = float("nan")
                await asyncio.sleep(30 * (attempt + 1))
        scores[bucket].setdefault(key, {})[name] = value
        print(f"  {key:<22} {name:<22} {value:.3f}  ({time.time() - t0:.0f} dtk)", flush=True)
        await save()


async def main():
    data = load_json(RESULTS, {})
    if not data:
        sys.exit(f"{RESULTS} belum ada — jalankan generate_answers.mjs dulu")
    sems = [asyncio.Semaphore(CONCURRENCY) for _ in JUDGES]
    tasks = []
    turn = 0

    def next_judge():
        # Bergantian antar API key (round-robin) per sampel
        nonlocal turn
        i = turn % len(JUDGES)
        turn += 1
        return JUDGES[i], sems[i]

    for qid, r in data.items():
        contexts = r.get("contexts") or []
        if not contexts:
            continue
        # ── Metrik konteks (sekali per pertanyaan) ──
        groq_k = max((a.get("contextChunks") or 0) for a in r["answers"].values() if a.get("provider") == "groq") if any(
            a.get("provider") == "groq" for a in r["answers"].values()) else 20
        ctx_sets = {
            "gemini": contexts,
            "groq": contexts[:groq_k],
        }
        base = dict(user_input=r["user_input"], reference=r["reference"])
        judge, sem = next_judge()
        tasks.append(score(sem, "context", qid, "context_precision@10", judge["context"]["context_precision@10"],
                           SingleTurnSample(**base, retrieved_contexts=contexts[:PRECISION_K])))
        for provider, ctx in ctx_sets.items():
            tasks.append(score(sem, "context", qid, f"context_recall_{provider}", judge["context"]["context_recall"],
                               SingleTurnSample(**base, retrieved_contexts=ctx)))
        # ── Metrik jawaban (per mode) ──
        for mode, a in r["answers"].items():
            if a.get("error") or a.get("fallback") or not a.get("response"):
                continue
            ctx = ctx_sets["groq"] if a.get("provider") == "groq" else ctx_sets["gemini"]
            sample = SingleTurnSample(**base, response=a["response"], retrieved_contexts=ctx)
            key = f"{qid}|{mode}"
            judge, sem = next_judge()
            for name, metric in {**NON_LLM_METRICS, **judge["answer"]}.items():
                tasks.append(score(sem, "answers", key, name, metric, sample))
    print(f"Juri: {JUDGE_MODEL} x {len(JUDGES)} API key | embedding: {EMBED_MODEL} | {len(tasks)} penilaian", flush=True)
    await asyncio.gather(*tasks)
    await save()
    print("Selesai →", OUT)


if __name__ == "__main__":
    asyncio.run(main())
