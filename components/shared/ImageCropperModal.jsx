"use client";

import { useState, useCallback } from "react";
import { createPortal } from "react-dom";
import Cropper from "react-easy-crop";
// File ini berisi modal untuk memotong (crop) foto profil menjadi bentuk bulat/persegi.
// Isinya: helper createImage & getCroppedImg (proses potong gambar pakai <canvas>)
// dan komponen ImageCropperModal (tampilan + tombol Simpan).
// Library "react-easy-crop" menyediakan area geser/zoom gambarnya.

// --- UTILS FOR CROPPING ---
/**
 * createImage — memuat gambar dari URL dan menunggu sampai selesai dimuat.
 * Dipakai oleh: getCroppedImg (di file ini).
 * Alur:
 *  1. Buat objek Image baru.
 *  2. Jika berhasil dimuat ("load") → resolve dengan gambar; jika gagal ("error") → reject.
 *  3. Set crossOrigin "anonymous" agar gambar dari domain lain boleh digambar ke canvas.
 * Catatan: dibungkus Promise supaya bisa dipakai dengan "await".
 */
const createImage = (url) =>
  new Promise((resolve, reject) => {
    const image = new Image();
    image.addEventListener("load", () => resolve(image));
    image.addEventListener("error", (error) => reject(error));
    image.setAttribute("crossOrigin", "anonymous"); 
    image.src = url;
  });

/**
 * getCroppedImg — memotong gambar sesuai area pilihan dan mengembalikannya sebagai Blob JPEG.
 * Dipakai oleh: handleApply di ImageCropperModal (file ini). Diekspor, tapi tidak dipakai file lain.
 * Alur:
 *  1. Muat gambar asli dengan createImage.
 *  2. Buat <canvas> seukuran area potong (pixelCrop.width x height).
 *  3. Gambar hanya bagian yang dipilih ke canvas (ctx.drawImage dengan 9 argumen:
 *     sumber, posisi+ukuran potongan di sumber, posisi+ukuran di canvas).
 *  4. Ubah isi canvas menjadi Blob (file biner) berformat JPEG.
 * Catatan: Blob inilah yang nanti diunggah sebagai foto profil oleh komponen pemanggil.
 */
export async function getCroppedImg(imageSrc, pixelCrop) {
  const image = await createImage(imageSrc);
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");

  if (!ctx) return null;

  canvas.width = pixelCrop.width;
  canvas.height = pixelCrop.height;

  ctx.drawImage(
    image,
    pixelCrop.x,
    pixelCrop.y,
    pixelCrop.width,
    pixelCrop.height,
    0,
    0,
    pixelCrop.width,
    pixelCrop.height
  );

  return new Promise((resolve) => {
    canvas.toBlob((blob) => {
      resolve(blob);
    }, "image/jpeg");
  });
}

// --- MODAL COMPONENT ---
/**
 * ImageCropperModal — pop-up untuk menggeser/zoom foto lalu memotongnya jadi foto profil.
 * Dipakai oleh: components/features/profile/ProfileCard.jsx dan components/admin/profile/AdminProfileCard.jsx.
 * Props:
 *  - imageUrl: alamat gambar yang akan dipotong (biasanya URL sementara dari file yang dipilih).
 *  - onClose: fungsi untuk menutup modal (tombol X / Batal).
 *  - onCropComplete: fungsi yang menerima Blob hasil potongan saat tombol "Simpan Foto" diklik.
 * State:
 *  - crop: posisi geser gambar {x, y} di area crop.
 *  - zoom: tingkat perbesaran (1 sampai 3).
 *  - croppedAreaPixels: area potong dalam satuan piksel (diisi oleh Cropper).
 *  - isProcessing: true saat gambar sedang diproses → tombol nonaktif & spinner tampil.
 * Alur:
 *  1. Pengguna menggeser/zoom gambar di komponen <Cropper>.
 *  2. Cropper melaporkan area potong lewat handleCropComplete.
 *  3. Klik "Simpan Foto" → handleApply memotong gambar → hasil dikirim ke onCropComplete.
 * Catatan: modal dirender lewat createPortal ke <body> agar tampil di atas semua elemen.
 */
export default function ImageCropperModal({ imageUrl, onClose, onCropComplete }) {
  const [crop, setCrop] = useState({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const [croppedAreaPixels, setCroppedAreaPixels] = useState(null);
  const [isProcessing, setIsProcessing] = useState(false);

  /**
   * handleCropComplete — menyimpan area potong (dalam piksel) setiap kali pengguna selesai menggeser/zoom.
   * Dipakai oleh: prop onCropComplete milik <Cropper> di bawah.
   * Alur:
   *  1. Terima croppedAreaPixels dari Cropper dan simpan ke state.
   * Catatan: useCallback dengan [] membuat fungsi ini tidak dibuat ulang setiap render.
   */
  const handleCropComplete = useCallback((croppedArea, croppedAreaPixels) => {
    setCroppedAreaPixels(croppedAreaPixels);
  }, []);

  /**
   * handleApply — memotong gambar lalu mengirim hasilnya ke komponen induk.
   * Dipakai oleh: tombol "Simpan Foto".
   * Alur:
   *  1. Jika belum ada area potong, berhenti.
   *  2. Nyalakan isProcessing, panggil getCroppedImg.
   *  3. Kirim Blob hasil ke onCropComplete; jika error tampilkan alert.
   *  4. Apa pun hasilnya (finally), matikan isProcessing.
   */
  const handleApply = async () => {
    if (!croppedAreaPixels) return;
    setIsProcessing(true);
    try {
      const croppedBlob = await getCroppedImg(imageUrl, croppedAreaPixels);
      onCropComplete(croppedBlob);
    } catch (e) {
      console.error(e);
      alert("Terjadi kesalahan saat memotong gambar.");
    } finally {
      setIsProcessing(false);
    }
  };

  const modalContent = (
    <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-slate-900/60 backdrop-blur-md animate-fadeIn p-4">
      <div className="bg-white rounded-[2.5rem] shadow-2xl w-full max-w-[500px] overflow-hidden transform transition-all animate-slideUp flex flex-col">
        <div className="bg-gray-50/50 px-8 py-6 border-b border-gray-100 flex items-center justify-between">
          <h2 className="text-xl font-black text-gray-900 tracking-tight">Sesuaikan Foto Profil</h2>
          <button onClick={onClose} className="p-2.5 hover:bg-gray-100 rounded-xl transition" disabled={isProcessing}>
            <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" className="text-gray-400"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
          </button>
        </div>
        
        <div className="p-8 space-y-6">
          <div className="relative w-full h-[300px] rounded-2xl overflow-hidden bg-gray-100">
            {/* Area crop dari library react-easy-crop. aspect 1 = persegi, cropShape round = tampil bulat. */}
            <Cropper
              image={imageUrl}
              crop={crop}
              zoom={zoom}
              aspect={1}
              cropShape="round"
              showGrid={false}
              onCropChange={setCrop}
              onZoomChange={setZoom}
              onCropComplete={handleCropComplete}
            />
          </div>
          
          <div className="space-y-2">
            <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest">Zoom</label>
            <input
              type="range"
              value={zoom}
              min={1}
              max={3}
              step={0.1}
              aria-labelledby="Zoom"
              onChange={(e) => setZoom(Number(e.target.value))}
              className="w-full accent-blue-600 h-1.5 bg-gray-200 rounded-lg appearance-none cursor-pointer"
            />
          </div>

          <div className="flex gap-3 pt-2">
            <button 
              onClick={onClose} 
              disabled={isProcessing}
              className="flex-1 bg-gray-50 text-gray-400 font-bold py-3.5 rounded-xl hover:bg-gray-100 transition active:scale-95 text-[10px] uppercase tracking-widest"
            >
              Batal
            </button>
            <button 
              onClick={handleApply} 
              disabled={isProcessing}
              className="flex-1 bg-blue-600 text-white font-bold py-3.5 rounded-xl border border-blue-600 hover:bg-blue-700 transition active:scale-95 text-[10px] uppercase tracking-widest flex justify-center items-center gap-2"
            >
              {isProcessing ? (
                <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin"></div>
              ) : (
                "Simpan Foto"
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );

  return createPortal(modalContent, document.body);
}
