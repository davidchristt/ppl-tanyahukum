"use client";

import { useLayoutEffect, useRef } from "react";

// Kotak pertanyaan yang tumbuh ke bawah mengikuti isi (seperti ChatGPT/Claude).
// Enter = kirim, Shift+Enter = baris baru. Saat mengetik dengan IME, Enter tidak mengirim.
// (File ini hanya berisi kotak teks; tombol kirim/stop berada di ChatArea.jsx.)
const MAX_HEIGHT = 208; // ±8 baris, sesudahnya menggulir di dalam kotak

/**
 * ChatInput — komponen React: kotak teks (textarea) untuk mengetik pertanyaan.
 * Dipakai oleh: components/features/chat/ChatArea.jsx (layar awal & bagian bawah percakapan)
 * Props:
 *  - value: isi teks saat ini (disimpan sebagai state di ChatArea).
 *  - onChange: dipanggil dengan teks baru setiap kali pengguna mengetik.
 *  - onSubmit: dipanggil saat pengguna menekan Enter (tanpa Shift).
 *  - disabled: bila true, Enter tidak mengirim (mis. AI sedang menjawab).
 *  - placeholder: teks abu-abu saat kotak kosong (juga dipakai sebagai aria-label).
 *  - className: class CSS tambahan untuk pembungkus.
 * State: tidak ada useState; memakai useRef untuk mengakses elemen textarea langsung.
 * Alur:
 *  1. Setiap value berubah → fit() menyesuaikan tinggi kotak dengan isi (maks MAX_HEIGHT).
 *  2. Saat lebar kotak berubah → ResizeObserver memanggil fit() lagi.
 *  3. Enter → kirim; Shift+Enter → baris baru.
 */
export default function ChatInput({ value, onChange, onSubmit, disabled, placeholder, className = "" }) {
  // ref = "pegangan" ke elemen <textarea> asli di halaman (ref.current)
  const ref = useRef(null);

  /**
   * fit — mengatur tinggi textarea agar pas dengan isi teksnya.
   * Dipakai oleh: useLayoutEffect di bawah (saat value berubah & saat lebar berubah).
   * Alur:
   *  1. Reset tinggi ke "auto" supaya bisa diukur ulang.
   *  2. Jika kosong → biarkan satu baris, sembunyikan scrollbar.
   *  3. Jika ada isi → tinggi = scrollHeight (tinggi isi) tapi tidak lebih dari MAX_HEIGHT;
   *     bila isi lebih tinggi dari batas, tampilkan scrollbar di dalam kotak.
   */
  const fit = () => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    // Kosong → satu baris. scrollHeight ikut menghitung placeholder, yang di kotak sempit (HP) bisa
    // terlipat banyak baris dan mendorong tombol keluar layar.
    if (!el.value) { el.style.overflowY = "hidden"; return; }
    const next = Math.min(el.scrollHeight, MAX_HEIGHT);
    el.style.height = `${next}px`;
    el.style.overflowY = el.scrollHeight > MAX_HEIGHT ? "auto" : "hidden";
  };

  // useLayoutEffect = seperti useEffect, tapi dijalankan sebelum layar digambar (tidak "berkedip").
  // [value] → jalankan fit setiap kali isi teks berubah.
  useLayoutEffect(fit, [value]);

  // Ukur ulang saat lebar kotak berubah (mis. sidebar dibuka/ditutup di HP), bukan hanya saat teks berubah
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    let width = el.clientWidth;
    const ro = new ResizeObserver(() => {
      if (el.clientWidth === width) return; // perubahan tinggi dari fit() sendiri diabaikan
      width = el.clientWidth;
      fit();
    });
    ro.observe(el);
    // Cleanup: berhenti mengamati saat komponen dilepas. [] → effect ini hanya dipasang sekali.
    return () => ro.disconnect();
  }, []);

  // Padding di pembungkus (bukan di textarea) agar saat menggulir, teks terpotong di dalam
  // ruang kosong, bukan tepat di garis tepi kotak.
  return (
    <div className={`w-full min-w-0 flex ${className}`}>
      <textarea
        ref={ref}
        rows={1}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={placeholder}
        className="w-full resize-none bg-transparent outline-none p-0 leading-6 dark:text-white sidebar-scroll"
        onKeyDown={(e) => {
          // Enter tanpa Shift dan bukan saat mengetik dengan IME (isComposing) → kirim pertanyaan
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            if (!disabled) onSubmit();
          }
        }}
      />
    </div>
  );
}
