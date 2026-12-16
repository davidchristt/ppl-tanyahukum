"use client";

import { useEffect, useRef, useState } from "react";
import { LEGAL_DOCS, LEGAL_PATHS, EFFECTIVE_DATE } from "./legalContent";
import { Block } from "./LegalDocument";
import { requiresConsent, storedTermsStatus, saveTermsStatus } from "@/lib/client/termsConsent";

// Layar persetujuan untuk akun baru: muncul setelah mendaftar (sebelum tur pengenalan) dan
// tidak bisa ditutup sampai kedua dokumen dicentang lalu tombol "Setuju & Lanjutkan" ditekan.
// Akun lama (dibuat sebelum fitur ini) tidak melihatnya. createdAt diambil dari profil terbaru
// (AppShell memuatnya dari server); selama belum ada, layar belum diputuskan.

// Dua tab di layar persetujuan; "type" cocok dengan kunci di LEGAL_DOCS.
const TABS = [
  { type: "terms", label: "Syarat dan Ketentuan" },
  { type: "privacy", label: "Kebijakan Privasi" },
];

/**
 * DocumentView — menampilkan versi Bahasa Indonesia sebuah dokumen legal (tanpa FAQ).
 * Dipakai oleh: TermsConsentGate (file ini), sesuai tab yang dipilih.
 * Props:
 *  - type: "terms" atau "privacy".
 * State: tidak ada.
 * Alur:
 *  1. Ambil LEGAL_DOCS[type].id (selalu bahasa Indonesia).
 *  2. Tampilkan judul, tanggal berlaku, kotak ringkasan, lalu semua bab (tiap blok lewat <Block>).
 */
function DocumentView({ type }) {
  const doc = LEGAL_DOCS[type].id;
  return (
    <article className="space-y-6 text-[14px] text-slate-700 dark:text-slate-300">
      <div>
        <h3 className="text-lg font-bold text-slate-900 dark:text-white">{doc.title}</h3>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">Berlaku sejak {EFFECTIVE_DATE.id}</p>
      </div>
      <div className="rounded-xl bg-blue-50 dark:bg-blue-500/10 border border-blue-100 dark:border-blue-500/20 px-4 py-3">
        <p className="text-xs font-semibold uppercase tracking-wide text-blue-700 dark:text-blue-300 mb-2">Ringkasan</p>
        <ul className="space-y-1.5 pl-5 list-disc marker:text-blue-500">
          {doc.summary.map((s, i) => (
            <li key={i}><Block block={s} /></li>
          ))}
        </ul>
      </div>
      {doc.sections.map((section) => (
        <section key={section.id} className="space-y-3">
          <h4 className="font-semibold text-slate-900 dark:text-white">{section.title}</h4>
          {section.body.map((block, i) => (
            <Block key={i} block={block} />
          ))}
        </section>
      ))}
    </article>
  );
}

/**
 * ConsentCheck — satu kotak centang (checkbox) persetujuan beserta teksnya.
 * Dipakai oleh: TermsConsentGate (file ini), dua kali (S&K dan Kebijakan Privasi).
 * Props:
 *  - checked: sedang dicentang atau tidak.
 *  - onChange: fungsi yang menerima true/false saat kotak diklik.
 *  - label: teks pernyataan di samping kotak.
 * State: tidak ada.
 * Alur:
 *  1. Render <input type="checkbox">; saat berubah, kirim e.target.checked ke onChange.
 */
function ConsentCheck({ checked, onChange, label }) {
  return (
    <label className="flex items-start gap-3 cursor-pointer select-none">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="mt-0.5 h-4 w-4 shrink-0 rounded border-gray-300 text-blue-600 focus:ring-blue-500"
      />
      <span className="text-sm text-slate-700 dark:text-slate-300">{label}</span>
    </label>
  );
}

/**
 * TermsConsentGate — layar penuh yang memaksa akun baru menyetujui S&K dan Kebijakan Privasi.
 * Dipakai oleh: components/layout/AppShell.jsx (hanya saat bukan mode admin).
 * Props:
 *  - user: data user login dari AppShell (butuh id, role, createdAt). null = belum login.
 * State:
 *  - open: true = layar persetujuan ditampilkan.
 *  - tab: dokumen yang sedang dibaca, "terms" atau "privacy".
 *  - agreed: status centang { terms: true/false, privacy: true/false }.
 * Alur:
 *  1. Setiap id/role/createdAt user berubah, tentukan apakah layar perlu dibuka.
 *  2. Pengguna membaca dokumen lewat dua tab dan mencentang kedua kotak.
 *  3. Klik "Setuju & Lanjutkan" → simpan status "accepted" di localStorage lalu tutup layar.
 * Catatan: status disimpan per akun di localStorage lewat helper di lib/client/termsConsent.js
 *   (requiresConsent, storedTermsStatus, saveTermsStatus). Tidak dikirim ke server.
 */
export default function TermsConsentGate({ user }) {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState("terms");
  const [agreed, setAgreed] = useState({ terms: false, privacy: false });
  // useRef ke area dokumen yang bisa di-scroll, agar bisa digulir ke atas lewat kode.
  const scrollRef = useRef(null);

  // Memutuskan apakah layar persetujuan dibuka.
  // Dependensi [user?.id, user?.role, user?.createdAt]: hanya dicek ulang bila nilai-nilai ini berubah
  // (bukan setiap objek user diganti), supaya tidak berjalan berlebihan.
  useEffect(() => {
    // Tidak perlu layar jika: belum login, akun admin, atau status sudah tersimpan ("accepted"/"exempt").
    if (!user?.id || user.role === "ADMIN" || storedTermsStatus(user.id)) {
      setOpen(false);
      return;
    }
    if (!user.createdAt) return; // tunggu profil terbaru dari server
    // Akun dibuat setelah tanggal batas → wajib setuju (buka layar).
    // Akun lama → tandai "exempt" (dibebaskan) agar tidak dicek lagi.
    if (requiresConsent(user.createdAt)) setOpen(true);
    else saveTermsStatus(user.id, "exempt");
  }, [user?.id, user?.role, user?.createdAt]);

  // Setiap tab berganti, gulir area dokumen kembali ke paling atas.
  useEffect(() => {
    scrollRef.current?.scrollTo({ top: 0 });
  }, [tab]);

  if (!open) return null;

  // Tombol lanjut hanya aktif jika KEDUA kotak dicentang.
  const canContinue = agreed.terms && agreed.privacy;
  /**
   * accept — menyimpan persetujuan dan menutup layar.
   * Dipakai oleh: tombol "Setuju & Lanjutkan".
   * Alur:
   *  1. Jika belum mencentang keduanya → berhenti.
   *  2. saveTermsStatus(user.id, "accepted") → simpan di localStorage & kirim event "terms-change".
   *  3. Tutup layar (open = false).
   */
  const accept = () => {
    if (!canContinue) return;
    saveTermsStatus(user.id, "accepted");
    setOpen(false);
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="terms-consent-title"
        className="w-full max-w-3xl max-h-[92vh] flex flex-col rounded-3xl bg-white dark:bg-slate-900 shadow-2xl border border-gray-100 dark:border-slate-800 overflow-hidden"
      >
        <div className="px-6 pt-6 pb-4 border-b border-gray-100 dark:border-slate-800">
          <h2 id="terms-consent-title" className="text-xl font-bold text-slate-900 dark:text-white">
            Sebelum mulai, baca dan setujui dulu ya
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            Mohon baca Syarat dan Ketentuan serta Kebijakan Privasi TanyaHukum. Anda perlu menyetujui keduanya untuk memakai aplikasi.
          </p>
          <div role="tablist" className="mt-4 flex gap-2">
            {TABS.map((t) => (
              <button
                key={t.type}
                type="button"
                role="tab"
                aria-selected={tab === t.type}
                onClick={() => setTab(t.type)}
                className={`px-4 py-2 rounded-xl text-sm font-semibold transition-colors ${
                  tab === t.type
                    ? "bg-blue-600 text-white"
                    : "bg-gray-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-gray-200 dark:hover:bg-slate-700"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        <div ref={scrollRef} className="flex-1 min-h-0 overflow-y-auto px-6 py-5">
          <DocumentView type={tab} />
          <p className="mt-6 text-xs text-slate-500 dark:text-slate-400">
            Versi lengkap (termasuk FAQ dan Bahasa Inggris):{" "}
            <a href={LEGAL_PATHS[tab]} target="_blank" rel="noopener noreferrer" className="text-blue-600 dark:text-blue-400 underline">
              buka di tab baru
            </a>
          </p>
        </div>

        <div className="px-6 py-5 border-t border-gray-100 dark:border-slate-800 space-y-3 bg-gray-50/60 dark:bg-slate-900">
          {/* setAgreed((a) => ({ ...a, terms: v })): salin status lama (a), lalu ubah satu kunci saja. */}
          <ConsentCheck
            checked={agreed.terms}
            onChange={(v) => setAgreed((a) => ({ ...a, terms: v }))}
            label="Saya telah membaca dan menyetujui Syarat dan Ketentuan."
          />
          <ConsentCheck
            checked={agreed.privacy}
            onChange={(v) => setAgreed((a) => ({ ...a, privacy: v }))}
            label="Saya telah membaca dan menyetujui Kebijakan Privasi, termasuk pemrosesan pertanyaan saya oleh penyedia AI."
          />
          <button
            type="button"
            onClick={accept}
            disabled={!canContinue}
            className="w-full mt-1 py-3 rounded-2xl font-bold text-white bg-blue-600 hover:bg-blue-700 disabled:bg-gray-300 dark:disabled:bg-slate-700 disabled:cursor-not-allowed transition-colors"
          >
            Setuju & Lanjutkan
          </button>
          {!canContinue && (
            <p className="text-xs text-center text-slate-500 dark:text-slate-400">Centang kedua pernyataan di atas untuk melanjutkan.</p>
          )}
        </div>
      </div>
    </div>
  );
}
