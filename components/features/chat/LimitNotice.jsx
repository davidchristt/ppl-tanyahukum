// Peringatan batas pemakaian (≥ 70%):
// - ModelLimitNotice: kuota harian model yang baru menjawab hampir habis (seluruh aplikasi),
//   ditampilkan di atas jawaban bersama pemberitahuan fallback.
// - QuotaWarning: kuota pertanyaan harian pengguna hampir habis, di atas kotak pertanyaan.

/**
 * WarnIcon — komponen React kecil: ikon segitiga peringatan (SVG).
 * Dipakai oleh: ModelLimitNotice, ModelSwitchNotice, QuotaWarning (file ini).
 */
const WarnIcon = () => (
  <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="mt-0.5 shrink-0" aria-hidden="true">
    <path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
    <line x1="12" y1="9" x2="12" y2="13" />
    <line x1="12" y1="17" x2="12.01" y2="17" />
  </svg>
);

/**
 * formatResetTime — mengubah waktu (teks ISO, mis. "2026-12-16T00:00:00Z") menjadi teks ramah dibaca.
 * Dipakai oleh: QuotaWarning (file ini), components/features/chat/ModeToggle.jsx,
 *  components/features/profile/UsagePanel.jsx
 * Alur:
 *  1. Jika kosong → "".
 *  2. Jika waktunya hari ini → hanya jam, mis. "14.30".
 *  3. Jika besok → "besok 14.30".
 *  4. Selain itu → tanggal + bulan + jam, mis. "20 Des 14.30" (format Indonesia).
 */
export const formatResetTime = (iso) => {
  if (!iso) return "";
  const d = new Date(iso);
  const time = d.toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" });
  const today = new Date();
  const tomorrow = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1);
  if (d.toDateString() === today.toDateString()) return time;
  if (d.toDateString() === tomorrow.toDateString()) return `besok ${time}`;
  return d.toLocaleString("id-ID", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
};

/**
 * ModelLimitNotice — komponen React: peringatan "Kuota harian model X hampir habis (N% terpakai)".
 * Dipakai oleh: components/features/chat/ChatArea.jsx (di atas jawaban, bila msg.process.modelWarning ada)
 * Props:
 *  - warning: { name, percent, source } — nama model, persen kuota terpakai,
 *    dan sumber angka (bila "estimasi", angka diberi tanda "±").
 * State: tidak ada.
 */
export function ModelLimitNotice({ warning }) {
  return (
    <p
      role="status"
      className="mb-3 flex items-start gap-2 rounded-lg border border-amber-200 dark:border-amber-500/30 bg-amber-50 dark:bg-amber-900/20 px-3 py-2 text-[13px] text-amber-800 dark:text-amber-300"
    >
      <WarnIcon />
      <span>
        Kuota harian <strong>{warning.name}</strong> hampir habis ({warning.source === "estimasi" ? "±" : ""}{warning.percent}% terpakai).
      </span>
    </p>
  );
}

// Pilihan model dipindah otomatis karena model yang dipilih sedang habis (di atas kotak pertanyaan)
/**
 * ModelSwitchNotice — komponen React: kotak "model X kena limit, diganti ke model Y" + tombol tutup.
 * Dipakai oleh: components/features/chat/ChatArea.jsx (state modelSwitch, diisi oleh ModeToggle lewat onAutoSwitch)
 * Props:
 *  - change: { from, to, reason } — model lama, model pengganti, dan alasan (bawaan "kena limit").
 *  - onClose: fungsi untuk menyembunyikan pemberitahuan (tombol X).
 *  - className: class CSS lebar/posisi, bawaan "max-w-5xl mx-auto".
 * State: tidak ada.
 */
export function ModelSwitchNotice({ change, onClose, className = "max-w-5xl mx-auto" }) {
  return (
    <div
      role="status"
      className={`${className} w-full mb-2 flex items-start gap-2 rounded-xl border border-amber-200 dark:border-amber-500/30 bg-amber-50 dark:bg-amber-900/20 px-3 py-2 text-[13px] text-left text-amber-800 dark:text-amber-300`}
    >
      <WarnIcon />
      <span className="flex-1">
        <strong>{change.from}</strong> {change.reason || "kena limit"}, diganti ke <strong>{change.to}</strong>.
      </span>
      <button type="button" onClick={onClose} aria-label="Tutup pemberitahuan model" className="shrink-0 rounded p-0.5 hover:bg-amber-100 dark:hover:bg-amber-800/40">
        <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
          <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
        </svg>
      </button>
    </div>
  );
}

/**
 * QuotaWarning — komponen React: peringatan kuota pertanyaan harian pengguna hampir/sudah habis.
 * Dipakai oleh: components/features/chat/ChatArea.jsx (di atas kotak pertanyaan)
 * Props:
 *  - quota: { used, limit, remaining, resetsAt } — terpakai, batas, sisa, dan kapan kuota pulih.
 *  - onUpgrade: (opsional) fungsi membuka halaman/jendela upgrade; bila ada, link "Upgrade ke Pro" muncul.
 *  - onClose: fungsi untuk menyembunyikan peringatan (tombol X).
 *  - className: class CSS lebar/posisi, bawaan "max-w-5xl mx-auto".
 * State: tidak ada.
 * Alur:
 *  1. Hitung empty (sisa ≤ 0).
 *  2. Tampilkan kalimat "sudah habis" atau "tinggal N dari M", lalu waktu pulih.
 */
export function QuotaWarning({ quota, onUpgrade, onClose, className = "max-w-5xl mx-auto" }) {
  // empty = kuota sudah habis sama sekali
  const empty = quota.remaining <= 0;
  return (
    <div
      role="status"
      className={`${className} w-full mb-2 flex items-start gap-2 rounded-xl border border-amber-200 dark:border-amber-500/30 bg-amber-50 dark:bg-amber-900/20 px-3 py-2 text-[13px] text-left text-amber-800 dark:text-amber-300`}
    >
      <WarnIcon />
      <span className="flex-1">
        {empty
          ? <>Kuota pertanyaan hari ini sudah habis ({quota.used} dari {quota.limit}).</>
          : <>Kuota hari ini tinggal <strong>{quota.remaining} dari {quota.limit}</strong> pertanyaan.</>}{" "}
        Pulih {formatResetTime(quota.resetsAt)}.{" "}
        {onUpgrade && (
          <button type="button" onClick={onUpgrade} className="font-semibold underline underline-offset-2 hover:text-amber-900 dark:hover:text-amber-200">
            Upgrade ke Pro
          </button>
        )}
      </span>
      <button type="button" onClick={onClose} aria-label="Tutup peringatan kuota" className="shrink-0 rounded p-0.5 hover:bg-amber-100 dark:hover:bg-amber-800/40">
        <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
          <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
        </svg>
      </button>
    </div>
  );
}
