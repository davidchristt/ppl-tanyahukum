"use client";
// File ini berisi UsagePanel: isi tab "Penggunaan" di pop-up Profil. Menampilkan paket
// (Basic/Pro), kuota pertanyaan hari ini, model AI yang paling sering dipakai 30 hari
// terakhir, dan status ketersediaan tiap model. Semua data diambil dari GET /api/usage.
// File ini dipecah menjadi beberapa komponen kecil (Bar, Section, PlanSection, dst.).

import { useCallback, useEffect, useState } from "react";
import { formatResetTime } from "@/components/features/chat/LimitNotice";

// Alat format bawaan JavaScript (Intl) dengan gaya Indonesia ("id-ID").
// Dibuat sekali di luar komponen supaya tidak dibuat ulang setiap render.
const dateFmt = new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "long", year: "numeric" }); // contoh: "16 Desember 2026"
const timeFmt = new Intl.DateTimeFormat("id-ID", { hour: "2-digit", minute: "2-digit" }); // contoh: "14.05"
const numFmt = new Intl.NumberFormat("id-ID"); // contoh: 12345 → "12.345"
const compactFmt = new Intl.NumberFormat("id-ID", { notation: "compact", maximumFractionDigits: 1 }); // contoh: 12500 → "12,5 rb"
/**
 * fmtDate — mengubah teks tanggal ISO menjadi tanggal berbahasa Indonesia.
 * Dipakai oleh: PlanSection di file ini.
 * Alur:
 *  1. Jika iso kosong, kembalikan "—"; jika ada, format dengan dateFmt.
 */
const fmtDate = (iso) => (iso ? dateFmt.format(new Date(iso)) : "—");
/**
 * fmtTime — mengubah teks waktu ISO menjadi jam:menit.
 * Dipakai oleh: RefreshButton di file ini ("Diperbarui 14.05").
 * Alur:
 *  1. Jika iso kosong, kembalikan "—"; jika ada, format dengan timeFmt.
 */
const fmtTime = (iso) => (iso ? timeFmt.format(new Date(iso)) : "—");

/**
 * untilText — membuat teks sisa waktu sampai suatu saat, mis. "3 jam 20 menit lagi".
 * Dipakai oleh: QuotaSection di file ini (keterangan "Direset ...").
 * Alur:
 *  1. Hitung selisih milidetik antara waktu tujuan dan sekarang.
 *  2. Jika sudah lewat / 0, kembalikan "sebentar lagi".
 *  3. Ubah ke jam (3.600.000 ms) dan menit (60.000 ms); jika jam 0 tampilkan menit saja.
 * Catatan: tanda _ pada 3_600_000 hanya pemisah angka agar mudah dibaca (sama dengan 3600000).
 */
function untilText(iso) {
  const ms = new Date(iso).getTime() - Date.now();
  if (ms <= 0) return "sebentar lagi";
  const h = Math.floor(ms / 3_600_000);
  const m = Math.round((ms % 3_600_000) / 60_000);
  return h > 0 ? `${h} jam ${m} menit lagi` : `${m} menit lagi`;
}

/**
 * Bar — batang progres horizontal (seperti bar loading) untuk menunjukkan persentase.
 * Dipakai oleh: QuotaSection, ModelSection, dan AvailabilitySection di file ini.
 * Props:
 *  - pct: persentase terisi (0–100).
 *  - tone: warna batang: "blue" (default), "red", "amber", atau "green".
 * State: tidak ada.
 * Alur:
 *  1. Pilih kelas warna Tailwind sesuai tone.
 *  2. Gambar wadah abu-abu, lalu batang berwarna selebar pct%.
 * Catatan: lebar dibatasi maksimal 100%, dan bila pct > 0 minimal 2% supaya batang kecil tetap terlihat.
 */
function Bar({ pct, tone = "blue" }) {
  // Objek {...}[tone] = cara singkat memilih satu nilai dari objek berdasarkan kunci `tone`.
  const color = { blue: "bg-blue-600", red: "bg-red-500", amber: "bg-amber-500", green: "bg-emerald-500" }[tone];
  return (
    <div className="h-2 w-full rounded-full bg-gray-100 dark:bg-slate-800 overflow-hidden" role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100}>
      <div className={`h-full rounded-full transition-all duration-500 ${color}`} style={{ width: `${Math.max(pct > 0 ? 2 : 0, Math.min(100, pct))}%` }} />
    </div>
  );
}

/**
 * Section — kotak berbingkai dengan judul di kiri atas dan keterangan kecil di kanan atas.
 * Dipakai oleh: QuotaSection, ModelSection, dan AvailabilitySection di file ini.
 * Props:
 *  - title: judul kotak.
 *  - hint: keterangan kecil di kanan (opsional).
 *  - children: isi kotak (apa pun yang ditulis di antara <Section> ... </Section>).
 * State: tidak ada.
 * Alur:
 *  1. Tampilkan judul dan (bila ada) hint, lalu isi kotak di bawahnya.
 */
function Section({ title, hint, children }) {
  return (
    <section className="rounded-2xl border border-gray-200 dark:border-slate-700 p-5">
      <div className="flex items-baseline justify-between gap-3 mb-4">
        <h4 className="text-sm font-semibold text-gray-900 dark:text-white">{title}</h4>
        {hint && <span className="text-xs text-gray-400 dark:text-slate-500">{hint}</span>}
      </div>
      {children}
    </section>
  );
}

/**
 * PlanSection — kotak info paket langganan (Basic/Pro) beserta tombol upgrade/perpanjang.
 * Dipakai oleh: UsagePanel di file ini.
 * Props:
 *  - plan: data paket dari /api/usage, berisi { tier, name, status, expiresAt, noExpiry, ... }.
 * State: tidak ada.
 * Alur:
 *  1. Tentukan apakah user Pro.
 *  2. Susun teks keterangan: Pro tanpa batas waktu / Pro aktif hingga tanggal X /
 *     Pro sudah berakhir / Basic dengan kuota harian terbatas.
 *  3. Tampilkan tombol "Upgrade ke Pro" atau "Perpanjang" (disembunyikan bila Pro tanpa tanggal berakhir).
 *  4. Tombol mengirim event "open-subscription"; AppShell mendengarnya lalu membuka SubscriptionList.
 */
function PlanSection({ plan }) {
  const pro = plan.tier === "PRO";
  // Ternary bersarang (a ? b : c ? d : e) dibaca seperti if / else if / else.
  const caption = pro
    ? plan.noExpiry ? "Tanpa tanggal berakhir" : `Aktif hingga ${fmtDate(plan.expiresAt)}`
    : plan.status === "berakhir" ? `Pro berakhir ${fmtDate(plan.expiresAt)}` : "Kuota harian terbatas";
  return (
    <section className="rounded-2xl border border-gray-200 dark:border-slate-700 p-5 flex items-center justify-between gap-4">
      <div>
        <p className="text-xs text-gray-500 dark:text-gray-400">Paket</p>
        <p className="text-lg font-bold text-gray-900 dark:text-white">{plan.name}</p>
        <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">{caption}</p>
      </div>
      {(!pro || !plan.noExpiry) && (
        <button
          type="button"
          onClick={() => window.dispatchEvent(new Event("open-subscription"))}
          className="shrink-0 rounded-full bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 transition-colors"
        >
          {pro ? "Perpanjang" : "Upgrade ke Pro"}
        </button>
      )}
    </section>
  );
}

/**
 * QuotaSection — kotak "Pertanyaan hari ini": berapa pertanyaan sudah dipakai dari batas harian.
 * Dipakai oleh: UsagePanel di file ini.
 * Props:
 *  - quota: data kuota dari /api/usage, berisi { used, limit, remaining, resetsAt }.
 *    limit === null berarti tanpa batas (paket Pro).
 * State: tidak ada.
 * Alur:
 *  1. Hitung persentase pemakaian (0 bila tanpa batas).
 *  2. Tampilkan angka "terpakai / batas" (∞ bila tanpa batas).
 *  3. Tampilkan Bar: biru < 70%, kuning ≥ 70%, merah ≥ 90%.
 *  4. Jika ≥ 70%, tampilkan peringatan sisa kuota dan ajakan upgrade.
 */
function QuotaSection({ quota }) {
  const unlimited = quota.limit === null;
  // !quota.limit juga mencegah pembagian dengan 0 bila limit bernilai 0.
  const pct = unlimited || !quota.limit ? 0 : (quota.used / quota.limit) * 100;
  return (
    <Section title="Pertanyaan hari ini" hint={`Direset ${untilText(quota.resetsAt)}`}>
      <div className="flex items-baseline justify-between mb-2">
        <span className="text-2xl font-bold text-gray-900 dark:text-white tabular-nums">
          {numFmt.format(quota.used)}
          <span className="text-base font-medium text-gray-400"> / {unlimited ? "∞" : numFmt.format(quota.limit)}</span>
        </span>
        <span className="text-sm text-gray-500 dark:text-gray-400">
          {unlimited ? "Tanpa batas" : `${Math.round(pct)}% terpakai`}
        </span>
      </div>
      {!unlimited && <Bar pct={pct} tone={pct >= 90 ? "red" : pct >= 70 ? "amber" : "blue"} />}
      {!unlimited && pct >= 70 && (
        <p role="status" className="mt-3 text-sm text-amber-700 dark:text-amber-400">
          {quota.remaining > 0 ? `Tinggal ${numFmt.format(quota.remaining)} pertanyaan hari ini.` : "Kuota hari ini sudah habis."} Upgrade ke Pro untuk tanpa batas.
        </p>
      )}
    </Section>
  );
}

/**
 * ModelSection — kotak "Model yang Anda pakai": jumlah pertanyaan per model AI selama 30 hari terakhir.
 * Dipakai oleh: UsagePanel di file ini.
 * Props:
 *  - models: daftar model dari /api/usage; tiap item punya { model, name, last30Days, inputTokens, outputTokens, ... }.
 *  - untracked: { today, last30Days } = jumlah pertanyaan lama yang tidak tercatat modelnya.
 * State: tidak ada.
 * Alur:
 *  1. Buang model yang tidak dipakai (0 pertanyaan), lalu urutkan dari yang paling sering.
 *  2. Jumlahkan semua pertanyaan untuk menghitung porsi tiap model.
 *  3. Tampilkan nama model, jumlah pertanyaan, jumlah token, dan Bar porsinya.
 *  4. Jika ada pertanyaan tanpa data model, tampilkan catatan kecil di bawah.
 */
function ModelSection({ models, untracked }) {
  // filter = saring; sort((a, b) => b - a) = urutkan dari besar ke kecil.
  const rows = models.filter((m) => m.last30Days > 0).sort((a, b) => b.last30Days - a.last30Days);
  // reduce = menjumlahkan semua last30Days menjadi satu angka (n dimulai dari 0).
  const total = rows.reduce((n, m) => n + m.last30Days, 0);
  return (
    <Section title="Model yang Anda pakai" hint="30 hari terakhir">
      {rows.length === 0 ? (
        <p className="text-sm text-gray-500 dark:text-gray-400">Belum ada data.</p>
      ) : (
        <ul className="space-y-4">
          {rows.map((m) => (
            <li key={m.model}>
              <div className="flex items-baseline justify-between gap-3 mb-1.5 text-sm">
                <span className="font-medium text-gray-900 dark:text-white">{m.name}</span>
                <span className="text-gray-500 dark:text-gray-400 tabular-nums">
                  {numFmt.format(m.last30Days)} pertanyaan · {compactFmt.format(m.inputTokens + m.outputTokens)} token
                </span>
              </div>
              <Bar pct={(m.last30Days / total) * 100} />
            </li>
          ))}
        </ul>
      )}
      {untracked.last30Days > 0 && (
        <p className="mt-4 text-xs text-gray-400 dark:text-slate-500">+{numFmt.format(untracked.last30Days)} pertanyaan lama tanpa data model</p>
      )}
    </Section>
  );
}

// Batas Groq berlaku per menit: data lebih dari 1 menit dianggap sudah pulih.
const FRESH_MS = 60_000;

/**
 * AvailabilitySection — kotak "Status model": apakah tiap model AI sedang tersedia, hampir habis, atau kena limit.
 * Dipakai oleh: UsagePanel di file ini.
 * Props:
 *  - availability: daftar status dari /api/usage; tiap item punya { model, name, status, cooldownReason,
 *    cooldownUntil, daily: { warning, percent, source }, rateLimit: { observedAt, limitTokens, remainingTokens, ... } }.
 * State: tidak ada.
 * Alur (untuk setiap model):
 *  1. limited = status bukan "tersedia" (titik merah).
 *  2. near = masih tersedia tapi kuota harian seluruh aplikasi ≥ 70% (titik kuning).
 *  3. fresh = data sisa token Groq dicatat kurang dari 1 menit lalu → hitung "kapasitas menit ini".
 *  4. Tampilkan teks status yang sesuai dan Bar (kuota harian bila near, atau kapasitas bila fresh).
 * Catatan: status ini milik bersama semua pengguna, bukan hanya user yang login.
 */
function AvailabilitySection({ availability }) {
  return (
    <Section title="Status model" hint="Dipakai bersama semua pengguna">
      <ul className="space-y-3">
        {availability.map((a) => {
          const limited = a.status !== "tersedia";
          // Kuota harian seluruh aplikasi ≥ 70% (Groq aktual, Gemini estimasi bila batasnya diisi di env)
          const near = !limited && a.daily?.warning;
          const rate = a.rateLimit;
          const fresh = rate?.observedAt && Date.now() - new Date(rate.observedAt).getTime() < FRESH_MS && rate.limitTokens;
          const capacity = fresh ? (rate.remainingTokens / rate.limitTokens) * 100 : null;
          return (
            <li key={a.model}>
              <div className="flex items-center justify-between gap-3 text-sm">
                <span className="flex items-center gap-2 text-gray-900 dark:text-white">
                  <span className={`h-2 w-2 rounded-full ${limited ? "bg-red-500" : near ? "bg-amber-500" : "bg-emerald-500"}`} aria-hidden="true" />
                  {a.name}
                </span>
                <span className={`text-xs ${limited ? "text-red-600 dark:text-red-400" : near ? "text-amber-600 dark:text-amber-400" : "text-gray-500 dark:text-gray-400"}`}>
                  {limited
                    ? a.cooldownReason === "not_configured" ? "Tidak aktif di server"
                      : `${a.cooldownReason === "limit_daily" ? "Kuota harian habis" : "Kena limit"}, pulih ${formatResetTime(a.cooldownUntil)}`
                    : near ? `Hampir habis · ${a.daily.source === "estimasi" ? "±" : ""}${a.daily.percent}% kuota harian`
                      : capacity !== null ? `Kapasitas menit ini ${Math.round(capacity)}%` : "Tersedia"}
                </span>
              </div>
              {near ? (
                <div className="mt-1.5 pl-4">
                  <Bar pct={a.daily.percent} tone={a.daily.percent >= 90 ? "red" : "amber"} />
                </div>
              ) : capacity !== null && !limited && (
                <div className="mt-1.5 pl-4">
                  <Bar pct={capacity} tone={capacity < 20 ? "amber" : "green"} />
                </div>
              )}
            </li>
          );
        })}
      </ul>
      <p className="mt-4 text-xs text-gray-400 dark:text-slate-500">Jika model penuh, jawaban otomatis pindah ke model lain.</p>
    </Section>
  );
}

/**
 * RefreshButton — tombol "Muat ulang" untuk mengambil ulang data penggunaan.
 * Dipakai oleh: UsagePanel di file ini.
 * Props:
 *  - loading: true = ikon berputar, tombol nonaktif, tulisan "Memuat…".
 *  - onClick: fungsi yang dijalankan saat tombol diklik (UsagePanel memberi fungsi `load`).
 *  - at: waktu data terakhir dibuat server (ISO); ditampilkan sebagai "Diperbarui jam:menit".
 * State: tidak ada.
 * Alur:
 *  1. Tampilkan ikon panah melingkar (berputar saat loading) dan teks sesuai keadaan.
 */
function RefreshButton({ loading, onClick, at }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={loading}
      title="Muat ulang data penggunaan"
      className="inline-flex items-center gap-2 rounded-full border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-1.5 text-sm font-medium text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-slate-700 transition-colors disabled:opacity-60"
    >
      <svg
        xmlns="http://www.w3.org/2000/svg" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor"
        strokeWidth="2.25" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"
        className={loading ? "animate-spin" : ""}
      >
        <path d="M21 12a9 9 0 1 1-2.64-6.36" />
        <polyline points="21 3 21 9 15 9" />
      </svg>
      {loading ? "Memuat…" : at ? `Diperbarui ${fmtTime(at)}` : "Muat ulang"}
    </button>
  );
}

/**
 * UsagePanel — panel utama tab "Penggunaan": mengambil data dari server lalu menyusun semua kotak di atas.
 * Dipakai oleh: components/features/profile/ProfileModal.jsx (saat tab Penggunaan aktif).
 * Props: tidak ada.
 * State:
 *  - data: seluruh balasan /api/usage (null = belum ada data).
 *  - error: pesan kesalahan ("" = tidak ada).
 *  - loading: true selama mengambil data (awalnya true karena langsung memuat).
 * Alur:
 *  1. Saat pertama tampil, panggil load untuk mengambil data.
 *  2. Selama data belum ada, tampilkan "Memuat data penggunaan…".
 *  3. Setelah ada, tampilkan PlanSection, QuotaSection, ModelSection, AvailabilitySection.
 *  4. Tombol RefreshButton memanggil load lagi kapan saja.
 */
export default function UsagePanel() {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  /**
   * load — mengambil data penggunaan terbaru dari server.
   * Dipakai oleh: useEffect di bawah (saat panel pertama tampil) dan RefreshButton (onClick).
   * API: GET /api/usage (cookie login ikut otomatis karena alamatnya sama), cache: "no-store" = selalu ambil data baru.
   *   Balasan: { generatedAt, plan: { tier, name, status, expiresAt, noExpiry, lastPaymentAt, durationDays, price },
   *   quota: { used, limit, remaining, resetsAt }, models: [...], untracked: { today, last30Days },
   *   availability: [...], fallbackOrder: [...] }. Gagal → { error }.
   * Alur:
   *  1. Nyalakan loading dan hapus error lama.
   *  2. Ambil data; jika status bukan OK, lempar Error dengan pesan dari server.
   *  3. Simpan data ke state, atau simpan pesan error bila gagal. Loading dimatikan di finally.
   * Catatan: useCallback(..., []) membuat fungsi ini tetap sama di setiap render, sehingga
   *   aman dijadikan dependensi useEffect di bawah (tidak memicu pengambilan data berulang).
   */
  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/usage", { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Gagal memuat data penggunaan");
      setData(json);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, []);

  // Ambil data sekali saat panel muncul. Karena `load` tidak pernah berubah (useCallback), efek ini tidak jalan ulang.
  useEffect(() => {
    load();
  }, [load]);

  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <RefreshButton loading={loading} onClick={load} at={data?.generatedAt} />
      </div>

      {!data && loading && <p className="text-sm text-gray-500 dark:text-gray-400">Memuat data penggunaan…</p>}
      {error && (
        <p className="rounded-2xl border border-red-200 dark:border-red-500/40 p-4 text-sm text-red-600 dark:text-red-400">{error}</p>
      )}

      {data && (
        <>
          <PlanSection plan={data.plan} />
          <QuotaSection quota={data.quota} />
          <ModelSection models={data.models} untracked={data.untracked} />
          <AvailabilitySection availability={data.availability} />
        </>
      )}
    </div>
  );
}
