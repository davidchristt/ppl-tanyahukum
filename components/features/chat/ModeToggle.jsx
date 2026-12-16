"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { formatResetTime } from "./LimitNotice";

// Pemilih model & mode jawaban di dalam kotak chat.
// Atas: pilihan model. Bawah: pilihan mode (Kilat / Berpikir).
// Semua memakai API tier gratis. id mode harus sama dengan MODE_CONFIG di app/api/chat/route.js.
// (Catatan tambahan: saat ini daftar mode yang diterima server ada di CHAT_MODES, lib/modelRouter.js —
//  route.js mengimpornya dari sana.)
// Ringkas: tombol kecil di kotak chat → klik → menu pop-up berisi daftar model AI (atas) dan
// mode Kilat/Berpikir (bawah). Model yang kuotanya habis ditandai merah dan tidak bisa dipilih.
// BOLT & BRAIN = gambar ikon (petir & otak) untuk mode Kilat & Berpikir.
const BOLT = <path d="M13 2 3 14h9l-1 8 10-12h-9l1-8z" />;
const BRAIN = (
  <>
    <path d="M9.5 2a2.5 2.5 0 0 1 2.5 2.5v15a2.5 2.5 0 0 1-4.96.44 2.5 2.5 0 0 1-2.96-3.08 3 3 0 0 1-.34-5.58 2.5 2.5 0 0 1 1.32-4.24A2.5 2.5 0 0 1 9.5 2z" />
    <path d="M14.5 2A2.5 2.5 0 0 0 12 4.5v15a2.5 2.5 0 0 0 4.96.44 2.5 2.5 0 0 0 2.96-3.08 3 3 0 0 0 .34-5.58 2.5 2.5 0 0 0-1.32-4.24A2.5 2.5 0 0 0 14.5 2z" />
  </>
);

// `model` = id model di server (lib/modelRouter.js), untuk mencocokkan status dari /api/usage.
// Setiap model punya dua "id mode": modes.fast (Kilat) dan modes.think (Berpikir).
// id mode inilah yang dikirim ke server sebagai `mode` saat bertanya.
export const MODELS = [
  { key: "flash-lite", model: "gemini-3.5-flash-lite", label: "Gemini 3.5 Flash-Lite", short: "3.5 Flash-Lite", provider: "Google", description: "Ringan & paling cepat", modes: { fast: "lite", think: "lite-think" } },
  { key: "flash-36", model: "gemini-3.6-flash", label: "Gemini 3.6 Flash", short: "3.6 Flash", provider: "Google", description: "Seimbang, jawaban lebih lengkap", modes: { fast: "fast", think: "deep" } },
  { key: "flash-35", model: "gemini-3.5-flash", label: "Gemini 3.5 Flash", short: "3.5 Flash", provider: "Google", description: "Model Gemini terbaru", modes: { fast: "next-fast", think: "next" } },
  { key: "gptoss", model: "openai/gpt-oss-120b", label: "GPT-OSS 120B", short: "GPT-OSS", provider: "Groq", description: "Open-source besar, sangat cepat", modes: { fast: "gptoss-fast", think: "gptoss" } },
  { key: "qwen", model: "qwen/qwen3.8-27b", label: "Qwen 3.8", short: "Qwen 3.8", provider: "Groq", description: "Open-source, respons tercepat", modes: { fast: "qwen", think: "qwen-think" } },
];

// ── Status model (habis / hampir habis) dari /api/usage ─────────────────────
// Di-cache sebentar agar membuka menu berulang kali tidak terus memanggil API. Gagal / belum
// login → tanpa status (menu tetap berfungsi seperti biasa).
// data = { byModel: Map(model → status), order: [id mode sesuai urutan Ragas] }
const STATUS_TTL_MS = 15_000;
// Cache di level modul (dibagi semua ModeToggle di halaman):
// at = kapan terakhir diambil, data = hasilnya, pending = Promise yang sedang berjalan (agar tidak dobel request)
let statusCache = { at: 0, data: null, pending: null };

/**
 * fetchModelStatus — mengambil status ketersediaan semua model AI dari server (dengan cache 15 detik).
 * Dipakai oleh: ModeToggle (useEffect pengambil status, file ini).
 * Request: GET /api/usage (cache: "no-store" agar browser tidak memakai salinan lama).
 * Balasan server yang dipakai: { availability: [{ model, status, cooldownReason, cooldownUntil, daily }], fallbackOrder: [...] }.
 * Alur:
 *  1. Jika tidak dipaksa (force) dan cache masih segar (< 15 detik), kembalikan data cache.
 *  2. Jika belum ada request yang berjalan, kirim request baru dan simpan Promise-nya di pending.
 *  3. Ubah balasan menjadi { byModel: Map(id model → status), order: urutan id mode cadangan }.
 *  4. Gagal / belum login → null (menu tetap jalan tanpa tanda status).
 *  5. Kembalikan Promise pending (pemanggil kedua ikut menunggu request yang sama).
 */
function fetchModelStatus({ force = false } = {}) {
  if (!force && statusCache.data && Date.now() - statusCache.at < STATUS_TTL_MS) return Promise.resolve(statusCache.data);
  if (!statusCache.pending) {
    statusCache.pending = fetch("/api/usage", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => {
        const data = json?.availability
          ? { byModel: new Map(json.availability.map((a) => [a.model, a])), order: json.fallbackOrder || [] }
          : null;
        statusCache = { at: Date.now(), data, pending: null };
        return data;
      })
      .catch(() => {
        statusCache.pending = null;
        return null;
      });
  }
  return statusCache.pending;
}

// Terjemahan kode alasan (cooldownReason dari server) → teks yang dibaca pengguna di menu
const LIMIT_TEXT = {
  limit_daily: "Kuota harian habis",
  limit: "Kena limit",
  auth: "Akses ditolak penyedia",
  transient: "Sedang gangguan",
  timeout: "Sedang gangguan",
  not_configured: "Tidak aktif di server",
};
// Untuk pemberitahuan pindah otomatis: "<model> kena limit, diganti ke <model lain>."
const SWITCH_REASON = { limit_daily: "kena limit harian", limit: "kena limit", not_configured: "tidak aktif di server" };

// → { tone: "limited" | "near", text } atau null
/**
 * modelStatusInfo — mengubah status mentah satu model menjadi label peringatan untuk ditampilkan.
 * Dipakai oleh: ModeToggle (tanda titik di tombol & keterangan di tiap baris model).
 * Alur:
 *  1. Tidak ada status → null (tidak ada peringatan).
 *  2. status "dibatasi" → tone "limited" (merah) + alasan + kapan tersedia lagi.
 *  3. Kuota harian hampir habis (daily.warning) → tone "near" (kuning) + persen terpakai.
 *  4. Selain itu → null.
 */
function modelStatusInfo(st) {
  if (!st) return null;
  if (st.status === "dibatasi") {
    const label = LIMIT_TEXT[st.cooldownReason] || "Sementara tidak tersedia";
    return { tone: "limited", text: st.cooldownUntil ? `${label} · tersedia lagi ${formatResetTime(st.cooldownUntil)}` : label };
  }
  if (st.daily?.warning) {
    return { tone: "near", text: `Hampir habis · ${st.daily.source === "estimasi" ? "±" : ""}${st.daily.percent}% kuota harian terpakai` };
  }
  return null;
}

// Dua jenis mode jawaban. key "fast"/"think" dipakai untuk memilih id di MODELS[...].modes
export const MODES = [
  { key: "fast", label: "Kilat", description: "Langsung menjawab", icon: BOLT },
  { key: "think", label: "Berpikir", description: "Berpikir dulu, prosesnya bisa dilihat", icon: BRAIN },
];

export const DEFAULT_MODE = "lite"; // Gemini 3.5 Flash-Lite · Kilat
// Semua id mode yang sah (gabungan modes.fast & modes.think dari setiap model); dipakai ChatArea untuk validasi
export const MODE_IDS = MODELS.flatMap((m) => Object.values(m.modes));

// id mode → { model, mode } (mis. "deep" → Gemini 2.5 Flash · Berpikir)
/**
 * describeMode — mencari model & jenis mode yang sesuai dengan sebuah id mode.
 * Dipakai oleh: ModeToggle, modeLabel, isThinkingMode (file ini) dan ProcessPanel.jsx.
 * Alur:
 *  1. Cek setiap kombinasi model × mode; jika model.modes[mode.key] sama dengan id → kembalikan { model, mode }.
 *  2. Tidak ketemu → null.
 * Catatan: contoh di komentar atas ("Gemini 2.5 Flash") sudah lama; menurut MODELS sekarang
 *  "deep" = Gemini 3.6 Flash · Berpikir.
 */
export function describeMode(id) {
  for (const model of MODELS) {
    for (const mode of MODES) {
      if (model.modes[mode.key] === id) return { model, mode };
    }
  }
  return null;
}
/**
 * modeLabel — membuat label lengkap dari id mode, mis. "Gemini 3.6 Flash · Berpikir" (id tak dikenal → id itu sendiri).
 * Dipakai oleh: ModeToggle (teks pemberitahuan pindah model otomatis).
 */
export const modeLabel = (id) => {
  const d = describeMode(id);
  return d ? `${d.model.label} · ${d.mode.label}` : id;
};
/**
 * isThinkingMode — true bila id mode termasuk jenis "Berpikir".
 * Dipakai oleh: ProcessPanel.jsx (keterangan "dengan/tanpa proses berpikir").
 */
export const isThinkingMode = (id) => describeMode(id)?.mode.key === "think";

/**
 * Icon — komponen React kecil: pembungkus <svg> standar; isi gambarnya dikirim lewat children.
 * Dipakai oleh: ModeToggle dan Check (file ini).
 * Props: children = bentuk SVG (path/polyline), className = ukuran & warna.
 */
const Icon = ({ children, className = "w-4 h-4" }) => (
  <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {children}
  </svg>
);

/** Check — ikon centang biru untuk model yang sedang dipilih. Dipakai oleh: ModeToggle. */
const Check = () => (
  <Icon className="w-4 h-4 shrink-0 text-blue-600 dark:text-blue-400">
    <polyline points="20 6 9 17 4 12" />
  </Icon>
);

// Lebar menu pop-up dalam piksel
const MENU_WIDTH = 288;

// refreshKey: naik setiap kali ada model yang baru gagal/berganti → status diambil ulang tanpa cache.
// onAutoSwitch({ from, to, reason }): dipanggil saat pilihan dipindah otomatis karena modelnya habis.
/**
 * ModeToggle — komponen React: tombol + menu pop-up untuk memilih model AI dan mode jawaban.
 * Dipakai oleh: components/features/chat/ChatArea.jsx (di dalam kotak chat, layar awal & bawah percakapan)
 * Props:
 *  - mode: id mode yang sedang dipilih (mis. "lite").
 *  - onChange: dipanggil dengan id mode baru saat pengguna (atau sistem) mengganti pilihan.
 *  - disabled: tombol tidak bisa diklik (mis. AI sedang menjawab).
 *  - openUpward: lebih suka membuka menu ke atas (dipakai saat kotak chat di bawah layar).
 *  - refreshKey: angka yang naik bila ada model gagal → status diambil ulang tanpa cache.
 *  - onAutoSwitch: (opsional) dipanggil { from, to, reason } saat pilihan dipindah otomatis.
 * State:
 *  - open: menu pop-up sedang terbuka?
 *  - pos: posisi menu di layar { left, top/bottom, maxHeight }; null = belum dihitung.
 *  - status: data status model dari fetchModelStatus ({ byModel, order }) atau null.
 *  - buttonRef / menuRef (useRef): pegangan ke elemen tombol & menu untuk mengukur posisi dan deteksi klik di luar.
 * Alur:
 *  1. Ambil status model saat tampil, saat menu dibuka, dan saat refreshKey berubah.
 *  2. Jika model terpilih ternyata "dibatasi", pindah otomatis ke model cadangan yang masih tersedia.
 *  3. Klik tombol → buka menu; posisi menu dihitung dari letak tombol.
 *  4. Klik model → pickModel; klik mode → pickMode (lalu menu ditutup).
 *  5. Klik di luar menu atau tekan Escape → menu ditutup.
 */
export default function ModeToggle({ mode, onChange, disabled = false, openUpward = false, refreshKey = 0, onAutoSwitch }) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState(null);
  const buttonRef = useRef(null);
  const menuRef = useRef(null);
  // current = { model, mode } untuk pilihan sekarang; bila id tidak dikenal, pakai DEFAULT_MODE
  const current = describeMode(mode) || describeMode(DEFAULT_MODE);
  const [status, setStatus] = useState(null);

  // Status diambil saat halaman dibuka (untuk tanda di tombol), setiap kali menu dibuka, dan
  // setelah ada fallback (refreshKey)
  // lastRefreshKey mengingat refreshKey sebelumnya, untuk tahu apakah refreshKey baru saja berubah
  const lastRefreshKey = useRef(refreshKey);
  // Jalan saat pertama tampil, setiap open berubah, dan setiap refreshKey berubah
  useEffect(() => {
    // alive = penanda komponen masih aktif; mencegah setStatus setelah effect dibersihkan
    let alive = true;
    // force = true hanya bila refreshKey berubah → abaikan cache
    const force = lastRefreshKey.current !== refreshKey;
    lastRefreshKey.current = refreshKey;
    fetchModelStatus({ force }).then((s) => alive && s && setStatus(s));
    return () => { alive = false; };
  }, [open, refreshKey]);
  /** statusOf — ambil status mentah satu model dari data status (undefined bila belum ada). Dipakai di file ini. */
  const statusOf = (model) => status?.byModel.get(model.model);
  /** isLimited — true bila model sedang "dibatasi" (habis/gangguan) sehingga tidak boleh dipilih. Dipakai di file ini. */
  const isLimited = (model) => statusOf(model)?.status === "dibatasi";
  // Info peringatan untuk model yang sedang dipilih (untuk titik merah/kuning di tombol)
  const currentInfo = modelStatusInfo(statusOf(current.model));

  // Model terpilih sedang habis → pindah ke model terbaik yang masih tersedia (urutan Ragas,
  // jenis mode Kilat/Berpikir sama). Bila semua habis, pilihan dibiarkan (server memberi pesan kuota).
  // Jalan saat status atau mode berubah
  useEffect(() => {
    // Model terpilih masih aman (atau status belum ada) → tidak perlu pindah
    if (!status || !isLimited(current.model)) return;
    // Cari id mode pertama di urutan cadangan yang jenis modenya sama dan modelnya tidak dibatasi
    const candidate = status.order
      .map((id) => describeMode(id))
      .find((d) => d && d.mode.key === current.mode.key && !isLimited(d.model));
    if (!candidate) return;
    const next = candidate.model.modes[current.mode.key];
    onChange(next);
    onAutoSwitch?.({ from: current.model.label, to: modeLabel(next), reason: SWITCH_REASON[statusOf(current.model)?.cooldownReason] || "sedang gangguan" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, mode]);

  /**
   * pickModel — handler klik salah satu model di menu.
   * Dipakai oleh: tombol-tombol model di menu (onClick).
   * Alur:
   *  1. Model sedang dibatasi → abaikan.
   *  2. Panggil onChange dengan id mode model itu, dengan jenis mode (Kilat/Berpikir) yang sama seperti sekarang.
   *  Menu tetap terbuka (agar pengguna bisa sekalian memilih mode).
   */
  const pickModel = (model) => {
    if (isLimited(model)) return; // model yang habis tidak bisa dipilih
    onChange(model.modes[current.mode.key]);
  };
  /**
   * pickMode — handler klik mode Kilat/Berpikir di menu.
   * Dipakai oleh: tombol-tombol mode di menu (onClick).
   * Alur:
   *  1. Panggil onChange dengan id mode dari model yang sedang dipilih untuk jenis mode m.
   *  2. Tutup menu.
   */
  const pickMode = (m) => {
    onChange(current.model.modes[m.key]);
    setOpen(false);
  };

  // Hitung posisi menu dari tombol (menu di-render lewat portal agar tidak terpotong)
  // Jalan saat menu dibuka/ditutup atau openUpward berubah
  useLayoutEffect(() => {
    if (!open || !buttonRef.current) return;
    /**
     * place — menghitung posisi menu (kiri/atas/bawah dan tinggi maksimum) berdasarkan letak tombol.
     * Dipakai oleh: effect ini — dipanggil sekali, lalu setiap layar di-resize atau di-scroll.
     * Alur:
     *  1. Ambil kotak posisi tombol (getBoundingClientRect).
     *  2. Hitung left agar menu tidak keluar sisi kiri/kanan layar (jarak 8px).
     *  3. Bandingkan ruang di atas & bawah tombol → putuskan menu membuka ke atas (up) atau ke bawah.
     *  4. Simpan posisi ke state pos.
     */
    const place = () => {
      const r = buttonRef.current.getBoundingClientRect();
      const left = Math.min(Math.max(8, r.right - MENU_WIDTH), window.innerWidth - MENU_WIDTH - 8);
      // Buka ke arah yang ruangnya cukup; tinggi menu dibatasi agar tidak keluar layar
      const spaceAbove = r.top - 16;
      const spaceBelow = window.innerHeight - r.bottom - 16;
      const needed = menuRef.current?.scrollHeight || 480;
      const up = openUpward ? spaceAbove >= Math.min(needed, 240) || spaceAbove >= spaceBelow : spaceBelow < needed && spaceAbove > spaceBelow;
      const maxHeight = Math.max(160, up ? spaceAbove : spaceBelow);
      setPos(up ? { left, bottom: window.innerHeight - r.top + 8, maxHeight } : { left, top: r.bottom + 8, maxHeight });
    };
    place();
    // Hitung ulang saat ukuran jendela berubah atau ada elemen yang di-scroll (true = tangkap scroll di elemen mana pun)
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    // Cleanup: lepas pendengar saat menu ditutup
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [open, openUpward]);

  // Tutup saat klik di luar atau tekan Escape
  useEffect(() => {
    if (!open) return;
    // Klik (mousedown) di luar menu DAN di luar tombol → tutup menu
    const onDown = (e) => {
      if (!menuRef.current?.contains(e.target) && !buttonRef.current?.contains(e.target)) setOpen(false);
    };
    const onKey = (e) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        disabled={disabled}
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="dialog"
        aria-expanded={open}
        title={`${current.model.label} · ${current.mode.label}`}
        className="shrink-0 self-center flex items-center gap-1.5 px-2.5 py-1.5 mr-1 rounded-lg text-xs font-semibold text-gray-600 dark:text-slate-300 hover:bg-gray-100 dark:hover:bg-slate-700/60 transition-colors disabled:opacity-50"
      >
        <Icon className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400">{current.mode.icon}</Icon>
        {currentInfo && (
          <>
            <span aria-hidden="true" className={`w-1.5 h-1.5 rounded-full ${currentInfo.tone === "limited" ? "bg-red-500" : "bg-amber-500"}`} />
            <span className="sr-only">{currentInfo.text}</span>
          </>
        )}
        <span className="hidden sm:inline">{current.model.short}</span>
        <span className="hidden sm:inline text-gray-400 dark:text-slate-500 font-medium">· {current.mode.label}</span>
        <Icon className={`w-3.5 h-3.5 text-gray-400 transition-transform ${open ? "rotate-180" : ""}`}>
          <polyline points="6 9 12 15 18 9" />
        </Icon>
      </button>

      {/* Menu pop-up: hanya tampil bila terbuka & posisinya sudah dihitung; dirender lewat
          createPortal langsung ke <body> agar tidak terpotong oleh kotak chat */}
      {open && pos && createPortal(
        <div
          ref={menuRef}
          role="dialog"
          aria-label="Pilih model dan mode"
          style={{ position: "fixed", width: MENU_WIDTH, overflowY: "auto", ...pos }}
          className="z-[9999] p-1.5 rounded-2xl bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 shadow-2xl"
        >
          {/* ── Atas: pilihan model ── */}
          <p className="px-2.5 pt-1.5 pb-1 text-[11px] font-semibold uppercase tracking-wide text-gray-400 dark:text-slate-500">Model</p>
          <div role="listbox" aria-label="Model">
            {MODELS.map((m) => {
              const active = m.key === current.model.key;
              // Model yang habis tidak bisa dipilih sampai kuotanya pulih
              const info = modelStatusInfo(statusOf(m));
              const locked = info?.tone === "limited";
              return (
                <button
                  key={m.key}
                  type="button"
                  role="option"
                  aria-selected={active}
                  aria-disabled={locked}
                  disabled={locked}
                  onClick={() => pickModel(m)}
                  title={locked ? `Tidak bisa dipilih: ${info.text}` : m.description}
                  className={`w-full flex items-center gap-2 px-2.5 py-2 rounded-xl text-left transition-colors ${
                    locked ? "cursor-not-allowed" : active ? "bg-blue-50 dark:bg-blue-500/10" : "hover:bg-gray-50 dark:hover:bg-slate-700/50"
                  }`}
                >
                  <span className={`flex flex-col min-w-0 ${info?.tone === "limited" ? "opacity-60" : ""}`}>
                    <span className="flex items-center gap-2">
                      <span className="text-sm font-semibold text-gray-900 dark:text-white">{m.label}</span>
                      <span className="px-1.5 py-0.5 rounded-md text-[10px] font-medium bg-gray-100 dark:bg-slate-700 text-gray-500 dark:text-slate-300">
                        {m.provider}
                      </span>
                    </span>
                    {info && (
                      <span className={`flex items-center gap-1.5 mt-0.5 text-[11px] leading-snug ${info.tone === "limited" ? "text-red-600 dark:text-red-400" : "text-amber-600 dark:text-amber-400"}`}>
                        <span aria-hidden="true" className={`w-1.5 h-1.5 rounded-full shrink-0 ${info.tone === "limited" ? "bg-red-500" : "bg-amber-500"}`} />
                        {info.text}
                      </span>
                    )}
                  </span>
                  <span className="ml-auto">{active && <Check />}</span>
                </button>
              );
            })}
          </div>

          {/* ── Bawah: pilihan mode ── */}
          <div className="mt-1.5 pt-1.5 border-t border-gray-100 dark:border-slate-700">
            <p className="px-2.5 pt-1 pb-1.5 text-[11px] font-semibold uppercase tracking-wide text-gray-400 dark:text-slate-500">Mode</p>
            <div role="radiogroup" aria-label="Mode" className="grid grid-cols-2 gap-1.5 px-1 pb-1">
              {MODES.map((m) => {
                const active = m.key === current.mode.key;
                return (
                  <button
                    key={m.key}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => pickMode(m)}
                    className={`flex flex-col items-start gap-0.5 px-2.5 py-2 rounded-xl border text-left transition-colors ${
                      active
                        ? "border-blue-500 bg-blue-50 dark:bg-blue-500/10 dark:border-blue-400"
                        : "border-gray-200 dark:border-slate-700 hover:bg-gray-50 dark:hover:bg-slate-700/50"
                    }`}
                  >
                    <span className="flex items-center gap-1.5 text-sm font-semibold text-gray-900 dark:text-white">
                      <Icon className="w-4 h-4 text-blue-600 dark:text-blue-400">{m.icon}</Icon>
                      {m.label}
                    </span>
                    <span className="text-[11px] leading-snug text-gray-500 dark:text-slate-400">{m.description}</span>
                  </button>
                );
              })}
            </div>
            {current.model.provider === "Groq" && (
              <p className="px-2.5 pb-1 text-[10.5px] text-gray-400 dark:text-slate-500">
                Model Groq membaca 20 potongan dokumen teratas (batas tier gratis).
              </p>
            )}
          </div>
        </div>,
        document.body
      )}
    </>
  );
}
