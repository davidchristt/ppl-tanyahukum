"""Tahap 3: merangkum results/scores_v3.json menjadi tabel (Markdown + JSON).

Pemakaian (dari folder tanyahukum/):
  tests/evaluasi/ragas/.venv/Scripts/python tests/evaluasi/ragas/summarize.py
"""
import json
import math
from pathlib import Path

DIR = Path("tests/evaluasi/ragas")
scores = json.loads((DIR / "results" / "scores_v3.json").read_text(encoding="utf-8"))
rag = json.loads((DIR / "rag_results_v3.json").read_text(encoding="utf-8"))
questions = {q["id"]: q for q in json.loads((DIR / "test_questions_v3.json").read_text(encoding="utf-8"))}

MODE_NAMES = {
    "lite": "Gemini 3.5 Flash-Lite · Kilat",
    "lite-think": "Gemini 3.5 Flash-Lite · Berpikir",
    "fast": "Gemini 3.6 Flash · Kilat",
    "deep": "Gemini 3.6 Flash · Berpikir",
    "next-fast": "Gemini 3.5 Flash · Kilat",
    "next": "Gemini 3.5 Flash · Berpikir",
    "gptoss-fast": "GPT-OSS 120B · Kilat",
    "gptoss": "GPT-OSS 120B · Berpikir",
    "qwen": "Qwen 3.8 · Kilat",
    "qwen-think": "Qwen 3.8 · Berpikir",
}
ANSWER_METRICS = ["faithfulness", "answer_relevancy", "answer_correctness", "factual_correctness", "rouge_l", "bleu", "string_similarity"]
LABELS = {
    "faithfulness": "Faithfulness", "answer_relevancy": "Answer Relevancy", "answer_correctness": "Answer Correctness",
    "factual_correctness": "Factual Correctness", "rouge_l": "ROUGE-L", "bleu": "BLEU", "string_similarity": "String Sim.",
    "context_precision@10": "Context Precision@10", "context_recall_gemini": "Context Recall (Gemini, semua potongan)",
    "context_recall_groq": "Context Recall (Groq, 20 teratas)",
}


def mean(values):
    vals = [v for v in values if v is not None and not (isinstance(v, float) and math.isnan(v))]
    return (sum(vals) / len(vals), len(vals)) if vals else (None, 0)


fmt = lambda v: "-" if v is None else f"{v:.3f}"

# ── Per mode ──
modes = sorted({k.split("|")[1] for k in scores["answers"]}, key=lambda m: list(MODE_NAMES).index(m) if m in MODE_NAMES else 99)
summary = {"judge": scores.get("judge"), "modes": {}, "context": {}, "per_domain": {}, "per_difficulty": {}}
for mode in modes:
    rows = {k: v for k, v in scores["answers"].items() if k.endswith("|" + mode)}
    m = {}
    for metric in ANSWER_METRICS:
        avg, n = mean([r.get(metric) for r in rows.values()])
        m[metric] = avg
    m["n"] = len(rows)
    times = [rag[k.split("|")[0]]["answers"][mode].get("totalMs") for k in rows]
    m["avg_time_s"] = mean([t / 1000 for t in times if t])[0]
    llm = [m[x] for x in ["faithfulness", "answer_relevancy", "answer_correctness", "factual_correctness"] if m[x] is not None]
    m["llm_avg"] = sum(llm) / len(llm) if llm else None
    summary["modes"][mode] = m

for metric in ["context_precision@10", "context_recall_gemini", "context_recall_groq"]:
    summary["context"][metric] = mean([v.get(metric) for v in scores["context"].values()])[0]

for group in ["domain", "difficulty"]:
    out = summary["per_domain" if group == "domain" else "per_difficulty"]
    for mode in modes:
        buckets = {}
        for k, v in scores["answers"].items():
            qid, md = k.split("|")
            if md != mode:
                continue
            g = questions[qid][group]
            buckets.setdefault(g, []).append(v.get("answer_correctness"))
        out[mode] = {g: mean(vals)[0] for g, vals in buckets.items()}

(DIR / "results" / "summary_v3.json").write_text(json.dumps(summary, indent=2, ensure_ascii=False), encoding="utf-8")

# ── Markdown ──
lines = ["### Skor per model (rata-rata 10 pertanyaan)", "",
         "| Model · Mode | n | " + " | ".join(LABELS[x] for x in ANSWER_METRICS) + " | Rata-rata 4 metrik LLM | Waktu rata-rata |",
         "|---|---|" + "---|" * (len(ANSWER_METRICS) + 2)]
for mode in modes:
    m = summary["modes"][mode]
    t = "-" if m["avg_time_s"] is None else f"{m['avg_time_s']:.1f} dtk"
    lines.append(f"| {MODE_NAMES.get(mode, mode)} | {m['n']} | " + " | ".join(fmt(m[x]) for x in ANSWER_METRICS)
                 + f" | **{fmt(m['llm_avg'])}** | {t} |")
lines += ["", "### Skor retrieval (sama untuk semua model)", "", "| Metrik | Skor |", "|---|---|"]
for k, v in summary["context"].items():
    lines.append(f"| {LABELS[k]} | {fmt(v)} |")
lines += ["", "### Answer Correctness per domain", "", "| Model · Mode | " + " | ".join(sorted({d for x in summary['per_domain'].values() for d in x})) + " |"]
doms = sorted({d for x in summary["per_domain"].values() for d in x})
lines.append("|---|" + "---|" * len(doms))
for mode in modes:
    lines.append(f"| {MODE_NAMES.get(mode, mode)} | " + " | ".join(fmt(summary['per_domain'][mode].get(d)) for d in doms) + " |")
diffs = [d for d in ["easy", "medium", "hard"] if any(d in x for x in summary["per_difficulty"].values())]
lines += ["", "### Answer Correctness per tingkat kesulitan", "", "| Model · Mode | " + " | ".join(diffs) + " |", "|---|" + "---|" * len(diffs)]
for mode in modes:
    lines.append(f"| {MODE_NAMES.get(mode, mode)} | " + " | ".join(fmt(summary['per_difficulty'][mode].get(d)) for d in diffs) + " |")
lines += ["", "### Per pertanyaan (Answer Correctness)", "", "| ID | " + " | ".join(MODE_NAMES.get(m, m) for m in modes) + " | CP@10 | CR Gemini | CR Groq |",
          "|---|" + "---|" * (len(modes) + 3)]
for qid in questions:
    ctx = scores["context"].get(qid, {})
    lines.append(f"| {qid} | " + " | ".join(fmt(scores['answers'].get(f'{qid}|{m}', {}).get('answer_correctness')) for m in modes)
                 + f" | {fmt(ctx.get('context_precision@10'))} | {fmt(ctx.get('context_recall_gemini'))} | {fmt(ctx.get('context_recall_groq'))} |")
(DIR / "results" / "summary_v3.md").write_text("\n".join(lines) + "\n", encoding="utf-8")
print("\n".join(lines))
