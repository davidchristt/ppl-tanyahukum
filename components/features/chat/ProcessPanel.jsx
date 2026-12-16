"use client";

import { useEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import { describeMode, isThinkingMode } from "./ModeToggle";

// ============================================================
// ProcessPanel.jsx — kotak "Proses" yang bisa dibuka-tutup di atas setiap jawaban AI.
// Menampilkan langkah kerja AI (cari dokumen → analisis → susun jawaban), dokumen yang
// ditemukan, model yang dipakai, lama waktu, dan ringkasan "proses berpikir" AI.
// ============================================================

// Panel transparansi proses jawaban AI. Semua isi berasal dari event server yang
// benar-benar terjadi (lihat mode streaming di app/api/chat/route.js) — bukan animasi tebakan.
//
// process = {
//   steps: { search, think, write }  // "pending" | "active" | "done"
//   sources: { count, uniqueCount, docs: [{ title, page }] } | null
//   thinking: string                 // ringkasan proses berpikir dari Gemini
//   done: boolean, durationMs: number | null      // total, diukur server
//   startedAt: number, stepDurations: { search, think, write }  // ms, diukur browser
// }

// 4200 → "4,2 detik"
/**
 * formatSeconds — mengubah milidetik menjadi teks detik bergaya Indonesia (koma desimal).
 * Dipakai oleh: ProcessPanel dan Step (file ini).
 */
const formatSeconds = (ms) => `${(ms / 1000).toFixed(1).replace(".", ",")} detik`;

// Penghitung waktu berjalan selama proses belum selesai
/**
 * useElapsed — custom hook: menghitung sudah berapa milidetik berlalu sejak startedAt.
 * Dipakai oleh: ProcessPanel (file ini) untuk teks "Sedang memproses… 3,4 detik".
 * State:
 *  - now: waktu sekarang, diperbarui setiap 100 ms selama running = true.
 * Alur:
 *  1. Selama running, pasang setInterval yang memperbarui now tiap 100 ms (layar ikut diperbarui).
 *  2. Bila running jadi false / komponen dilepas, hentikan interval (cleanup).
 *  3. Kembalikan now - startedAt (minimal 0), atau null bila startedAt tidak ada.
 */
function useElapsed(startedAt, running) {
  const [now, setNow] = useState(() => Date.now());
  // Effect jalan ulang setiap kali running berubah
  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => setNow(Date.now()), 100);
    // Cleanup: matikan timer agar tidak terus berjalan di belakang layar
    return () => clearInterval(id);
  }, [running]);
  return startedAt ? Math.max(0, now - startedAt) : null;
}

/**
 * shortModeLabel — mengambil nama pendek mode (mis. "Cepat") dari id mode; bila tak dikenal, kembalikan id-nya.
 * Dipakai oleh: ProcessPanel (file ini). Memakai describeMode dari ModeToggle.jsx.
 */
const shortModeLabel = (id) => describeMode(id)?.mode.label || id;

// Teks untuk tiap langkah: "active" saat sedang berjalan, "done" setelah selesai
const STEP_LABELS = {
  search: { active: "Mencari dokumen hukum yang relevan…", done: "Menelusuri database dokumen hukum" },
  think: { active: "Menganalisis dokumen…", done: "Menganalisis dokumen" },
  write: { active: "Menyusun jawaban…", done: "Menyusun jawaban" },
};

/**
 * shortTitle — memendekkan judul dokumen dengan membuang awalan "Regulasi ... -".
 * Dipakai oleh: ProcessPanel (daftar dokumen teratas). Bila hasilnya kosong, judul asli dipakai.
 */
const shortTitle = (title) => title.replace(/^Regulasi\s+[^-]+-\s*/i, "").trim() || title;

// Perilaku panel (seperti dropdown):
// - Jawaban baru: terbuka selama AI mencari & menganalisis, lalu otomatis menutup
//   begitu teks jawaban mulai muncul. Panel tidak pernah hilang — cukup klik untuk membuka.
// - Jika user sudah membuka/menutup manual selama proses, pilihannya dihormati.
// - Jawaban dari riwayat (proses sudah selesai saat dimuat): tertutup.
/**
 * ProcessPanel — komponen React: panel "Proses" untuk satu jawaban AI.
 * Dipakai oleh: components/features/chat/ChatArea.jsx (di atas setiap jawaban yang punya msg.process)
 * Props:
 *  - process: objek data proses (bentuknya dijelaskan di komentar atas file), diisi ChatArea
 *    dari event stream server atau dari cache localStorage (lib/client/processCache.js).
 * State:
 *  - open: panel sedang terbuka? Awalnya terbuka bila proses belum selesai.
 *  - showThinking: teks "proses berpikir AI" sedang ditampilkan?
 *  - userToggled (useRef, bukan state): sudah pernah diklik pengguna? Bila ya, panel tidak
 *    ditutup otomatis. Pakai useRef karena perubahannya tidak perlu menggambar ulang layar.
 * Alur:
 *  1. Saat AI mulai menulis jawaban (answering), panel ditutup otomatis — kecuali pengguna sudah mengklik.
 *  2. Tombol header menampilkan status (spinner/centang), durasi, dan mode.
 *  3. Bila terbuka, tampilkan info model lalu 3 langkah (Step): cari, analisis, tulis.
 */
export default function ProcessPanel({ process }) {
  const [open, setOpen] = useState(() => !process.done);
  const [showThinking, setShowThinking] = useState(false);
  const userToggled = useRef(false);

  // answering = jawaban sudah mulai ditulis (atau seluruh proses selesai)
  const answering = process.done || process.steps.write !== "pending";
  // Saat answering berubah jadi true → tutup panel otomatis, kecuali pengguna sudah membuka/menutup sendiri
  useEffect(() => {
    if (answering && !userToggled.current) setOpen(false);
  }, [answering]);

  /**
   * toggle — handler klik tombol header: buka/tutup panel.
   * Dipakai oleh: tombol header panel (onClick).
   * Alur:
   *  1. Catat bahwa pengguna sudah memilih sendiri (userToggled = true).
   *  2. Balik nilai open; "o => !o" memakai nilai terbaru agar aman.
   */
  const toggle = () => {
    userToggled.current = true;
    setOpen((o) => !o);
  };

  // Waktu berjalan (ms) selama proses belum selesai; dipakai di teks "Sedang memproses…"
  const elapsed = useElapsed(process.startedAt, !process.done);
  const durations = process.stepDurations || {};

  return (
    <div className="mb-3 rounded-xl border border-gray-200 dark:border-slate-700/70 bg-gray-50/70 dark:bg-slate-800/40 text-[13px]">
      <button
        type="button"
        onClick={toggle}
        aria-expanded={open}
        title={open ? "Sembunyikan detail proses" : "Lihat detail proses"}
        className="group/proc w-full flex items-center gap-2 px-3.5 py-2.5 text-left rounded-xl text-gray-600 dark:text-slate-300 hover:text-gray-900 dark:hover:text-white hover:bg-gray-100/80 dark:hover:bg-slate-700/40 transition-colors cursor-pointer"
      >
        {process.done ? <CheckIcon /> : <Spinner />}
        <span className="font-medium">
          {process.done
            ? `Proses${process.durationMs ? ` · ${formatSeconds(process.durationMs)}` : ""}${process.mode ? ` · ${shortModeLabel(process.mode)}` : ""}`
            : `Sedang memproses…${elapsed !== null ? ` ${formatSeconds(elapsed)}` : ""}`}
        </span>
        <span className="ml-auto text-xs text-gray-400 dark:text-slate-500 group-hover/proc:text-blue-600 dark:group-hover/proc:text-blue-400 transition-colors">
          {open ? "Sembunyikan" : "Lihat detail"}
        </span>
        <svg
          className={`w-4 h-4 text-gray-400 group-hover/proc:text-blue-600 dark:group-hover/proc:text-blue-400 transition-transform ${open ? "rotate-180" : ""}`}
          viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"
        >
          <polyline points="6 9 12 15 18 9" />
        </svg>
      </button>

      {open && (
        <ol className="px-3.5 pb-3 space-y-2.5">
          {/* Model & mode yang dipakai (transparansi) */}
          {process.model && (
            <li className="text-[12px] text-gray-500 dark:text-slate-400">
              Model: <span className="font-medium text-gray-700 dark:text-slate-300">{process.model}</span>
              {process.mode && <> · Mode {shortModeLabel(process.mode)}{isThinkingMode(process.mode) ? " (dengan proses berpikir)" : " (tanpa proses berpikir)"}</>}
              {process.provider === "groq" && process.contextChunks ? <> · membaca {process.contextChunks} potongan teratas (batas gratis Groq)</> : null}
              {process.fallback && (
                <p className="mt-1 px-2 py-1 rounded-md bg-amber-50 dark:bg-amber-900/20 text-amber-700 dark:text-amber-400">
                  Model pilihan tidak bisa dipakai, diganti ke model cadangan.
                </p>
              )}
            </li>
          )}

          {/* 1. Pencarian dokumen */}
          <Step state={process.steps.search} labels={STEP_LABELS.search} duration={durations.search}>
            {process.sources && (
              <div className="mt-1 text-gray-500 dark:text-slate-400">
                <p>
                  Menemukan {process.sources.count} potongan teks dari {process.sources.uniqueCount} dokumen
                  {process.sources.filtered > 0 ? `; ${process.sources.filtered} potongan tidak berguna (duplikat/tabel kosong) disaring.` : "."}
                  {process.sources.docs.length > 0 && " Dokumen teratas:"}
                </p>
                {process.sources.docs.length > 0 && (
                  <ul className="mt-1 space-y-0.5">
                    {process.sources.docs.map((d) => (
                      <li key={d.title} title={d.title} className="flex gap-1.5">
                        <span className="text-gray-300 dark:text-slate-600">•</span>
                        <span className="min-w-0">
                          {shortTitle(d.title)}
                          {d.page && <span className="text-gray-400 dark:text-slate-500"> · Hal. {d.page}</span>}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </Step>

          {/* 2. Proses berpikir AI */}
          <Step state={process.steps.think} labels={STEP_LABELS.think} duration={durations.think}>
            {process.thinking && (
              <div className="mt-1">
                <button
                  type="button"
                  onClick={() => setShowThinking((s) => !s)}
                  className="text-blue-600 dark:text-blue-400 hover:underline"
                >
                  {showThinking ? "Sembunyikan proses berpikir AI" : "Lihat proses berpikir AI"}
                </button>
                {showThinking && (
                  <div className="mt-1.5 border-l-2 border-gray-200 dark:border-slate-600 pl-3 text-gray-500 dark:text-slate-400 leading-relaxed [&_p]:mb-1.5 [&_strong]:font-semibold [&_strong]:text-gray-600 dark:[&_strong]:text-slate-300">
                    <ReactMarkdown>{process.thinking}</ReactMarkdown>
                    <p className="mt-2 text-[11px] text-gray-400 dark:text-slate-500 italic">
                      Ringkasan otomatis dari model AI (bisa berbahasa Inggris). Ini bukan rujukan hukum.
                    </p>
                  </div>
                )}
              </div>
            )}
          </Step>

          {/* 3. Menyusun jawaban */}
          <Step state={process.steps.write} labels={STEP_LABELS.write} duration={durations.write} />
        </ol>
      )}
    </div>
  );
}

/**
 * Step — komponen React: satu baris langkah proses (ikon status + teks + durasi + isi tambahan).
 * Dipakai oleh: ProcessPanel (file ini), tiga kali (search, think, write).
 * Props:
 *  - state: "pending" (belum mulai) | "active" (sedang berjalan) | "done" (selesai).
 *  - labels: { active, done } — teks yang ditampilkan sesuai state.
 *  - duration: lama langkah dalam ms (ditampilkan bila selesai).
 *  - children: isi tambahan di bawah teks (mis. daftar dokumen); hanya tampil bila tidak pending.
 * State: tidak ada.
 */
function Step({ state = "pending", labels, duration, children }) {
  return (
    <li className="flex gap-2.5">
      <span className="mt-0.5 shrink-0">
        {state === "done" ? <CheckIcon /> : state === "active" ? <Spinner /> : <PendingDot />}
      </span>
      <div className={`min-w-0 flex-1 ${state === "pending" ? "text-gray-400 dark:text-slate-500" : "text-gray-700 dark:text-slate-200"}`}>
        {state === "done" ? labels.done : labels.active}
        {state === "done" && duration != null && (
          <span className="text-gray-400 dark:text-slate-500 tabular-nums"> · {formatSeconds(duration)}</span>
        )}
        {state !== "pending" && children}
      </div>
    </li>
  );
}

/** Spinner — ikon lingkaran berputar (langkah sedang berjalan). Dipakai oleh: ProcessPanel, Step. */
const Spinner = () => (
  <span className="inline-block w-4 h-4 rounded-full border-2 border-blue-200 border-t-blue-600 dark:border-slate-600 dark:border-t-blue-400 animate-spin" aria-hidden="true" />
);

/** CheckIcon — ikon centang hijau (langkah/proses selesai). Dipakai oleh: ProcessPanel, Step. */
const CheckIcon = () => (
  <svg className="w-4 h-4 text-emerald-500" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <polyline points="20 6 9 17 4 12" />
  </svg>
);

/** PendingDot — titik abu-abu kecil (langkah belum dimulai). Dipakai oleh: Step. */
const PendingDot = () => (
  <span className="inline-flex w-4 h-4 items-center justify-center" aria-hidden="true">
    <span className="w-1.5 h-1.5 rounded-full bg-gray-300 dark:bg-slate-600" />
  </span>
);
