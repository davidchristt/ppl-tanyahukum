"use client";
// AdminDataModal.jsx — popup form TAMBAH / EDIT dokumen hukum di panel admin.
// Kiri: area unggah file (klik atau drag & drop). Kanan: judul, kategori, deskripsi.
// Proses simpan 2 langkah: (1) unggah file ke /api/admin/regulations/upload,
// (2) kirim metadata ke induk lewat onSave (yang memanggil /api/admin/regulations).

import { useState, useRef, useEffect } from "react";
import { createPortal } from "react-dom";

/**
 * [AdminDataModal] — Form unggah/ubah dokumen hukum.
 * Dipakai oleh: AdminDataList.jsx (popup tambah & edit).
 * Props:
 *  - onClose: fungsi menutup popup.
 *  - onSave: fungsi async dari AdminDataList (handleSave) yang menerima
 *    { title, dokumen, deskripsi, kategori, fileSize, fileName, fileUrl }.
 *  - initialData: dokumen lama untuk mode edit; null = mode tambah.
 * State:
 *  - formData: isi form { title, category, description }.
 *  - selectedFile: file yang dipilih (objek File asli), atau objek palsu { name, size: 0, isExisting: true }
 *    yang menandakan "pakai file lama" di mode edit.
 *  - isUploading: true selama proses unggah/simpan (tombol nonaktif + spinner).
 *  - errors: pesan error validasi { dokumen, title, description }.
 *  - mounted: true setelah tampil di browser (syarat aman createPortal).
 * Ref:
 *  - fileInputRef: "pegangan" ke <input type="file"> yang tersembunyi, supaya bisa di-klik lewat kode.
 * Alur:
 *  1. Mode edit → isi form dari initialData dan tandai file lama sebagai isExisting.
 *  2. Pilih/drop file → handleFileChange (judul otomatis dari nama file bila judul kosong).
 *  3. Tombol simpan → handleSubmit (validasi → unggah bila file baru → onSave).
 */
export default function AdminDataModal({ onClose, onSave, initialData }) {
  const [formData, setFormData] = useState({
    title: "",
    category: "Administrasi Negara",
    description: "",
  });
  
  const [selectedFile, setSelectedFile] = useState(null);
  const [isUploading, setIsUploading] = useState(false);
  // useRef = wadah nilai yang tidak memicu render ulang; di sini menyimpan elemen <input type="file">.
  const fileInputRef = useRef(null);
  const [errors, setErrors] = useState({});
  const [mounted, setMounted] = useState(false);

  // Saat muncul (dan saat initialData berubah): tandai mounted dan, bila mode edit, isi form dengan data lama.
  useEffect(() => {
    setMounted(true);
    if (initialData) {
      setFormData({ 
        title: initialData.dokumen || "",
        category: initialData.category || "Administrasi Negara",
        description: initialData.deskripsi || ""
      });
      // Objek "file palsu" penanda file lama dipakai lagi (tidak perlu diunggah ulang).
      setSelectedFile({ name: initialData.dokumen, size: 0, isExisting: true });
    }
    return () => setMounted(false);
  }, [initialData]);

  /**
   * [handleFileChange] — Menyimpan file yang dipilih dan mengisi judul otomatis bila masih kosong.
   * Dipakai oleh: <input type="file"> (onChange) dan handleDrop.
   * Alur:
   *  1. Jika ada file → simpan ke selectedFile.
   *  2. Judul kosong → judul = nama file (setFormData dengan prev => agar memakai isi terbaru).
   *  3. Hapus pesan error "dokumen" bila sebelumnya ada.
   */
  const handleFileChange = (file) => {
    if (file) {
      setSelectedFile(file);
      // Auto-title logic: if current title is empty, use filename
      if (!formData.title.trim()) {
        setFormData(prev => ({ ...prev, title: file.name }));
      }
      if (errors.dokumen) setErrors(prev => ({ ...prev, dokumen: null }));
    }
  };

  /**
   * [handleDrop] — Menangani file yang di-drag lalu dilepas ke area unggah.
   * Dipakai oleh: area unggah (onDrop).
   * Alur:
   *  1. e.preventDefault() mencegah browser membuka file di tab baru.
   *  2. Ambil file pertama dari e.dataTransfer.files lalu teruskan ke handleFileChange.
   */
  const handleDrop = (e) => {
    e.preventDefault();
    const file = e.dataTransfer.files[0];
    handleFileChange(file);
  };

  /**
   * [handleSubmit] — Memvalidasi form, mengunggah file (jika baru), lalu memanggil onSave.
   * Dipakai oleh: tombol "Upload Dokumen Hukum" / "Simpan Perubahan".
   * Alur:
   *  1. Validasi: file, judul, dan deskripsi wajib ada.
   *  2. Default: pakai fileUrl/ukuran lama (mode edit).
   *  3. Jika file BARU (bukan isExisting): POST /api/admin/regulations/upload dengan body FormData
   *     berisi field "file". Balasan sukses: { fileUrl, fileName, fileSize }; gagal: { error }.
   *  4. Panggil onSave({ title, dokumen, deskripsi, kategori, fileSize, fileName, fileUrl }).
   *  5. Error apa pun → alert; finally matikan isUploading.
   * Catatan: teks di form menulis "PDF, DOCX" dan "Max 10 MB", tetapi route upload hanya menerima
   *  PDF dengan batas 50 MB. Di mode edit tanpa ganti file, fileName yang dikirim = judul lama
   *  (karena selectedFile.name diisi dari initialData.dokumen).
   */
  const handleSubmit = async () => {
    const newErrors = {};
    if (!selectedFile) newErrors.dokumen = "File dokumen wajib diunggah";
    if (!formData.title.trim()) newErrors.title = "Judul dokumen wajib diisi";
    if (!formData.description.trim()) newErrors.description = "Deskripsi metadata wajib diisi";

    if (Object.keys(newErrors).length > 0) {
      setErrors(newErrors);
      return;
    }
    
    setIsUploading(true);
    try {
      let uploadedFileUrl = initialData?.fileUrl || "";
      let finalFileSize = selectedFile.size || initialData?.fileSize || 0;
      let finalFileName = selectedFile.name;

      if (!selectedFile.isExisting) {
        const uploadData = new FormData();
        uploadData.append("file", selectedFile);

        const uploadRes = await fetch("/api/admin/regulations/upload", {
          method: "POST",
          body: uploadData,
        });

        const uploadResult = await uploadRes.json();

        if (!uploadRes.ok) {
          throw new Error(uploadResult.error || "Gagal mengunggah file");
        }

        uploadedFileUrl = uploadResult.fileUrl;
        finalFileSize = uploadResult.fileSize;
        finalFileName = uploadResult.fileName;
      }
      
      await onSave({
        title: formData.title,
        dokumen: finalFileName,
        deskripsi: formData.description,
        kategori: formData.category,
        fileSize: finalFileSize,
        fileName: finalFileName,
        fileUrl: uploadedFileUrl,
      });
    } catch (error) {
      console.error("Error during submit:", error);
      alert(error.message || "Gagal menyimpan dokumen");
    } finally {
      setIsUploading(false);
    }
  };

  const modalContent = (
    <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-slate-900/30 backdrop-blur-md animate-fadeIn p-4 transition-colors">
      <div className="bg-white dark:bg-slate-900 rounded-[2.5rem] shadow-[0_32px_64px_-12px_rgba(0,0,0,0.3)] w-full max-w-[850px] overflow-hidden transform transition-all animate-slideUp border border-gray-100 dark:border-slate-800 transition-colors">
        
        {/* HEADER SECTION */}
        <div className="bg-gray-50/50 dark:bg-slate-800/50 px-10 py-8 border-b border-gray-100 dark:border-slate-800 flex items-center justify-between transition-colors">
          <div>
            <h2 className="text-3xl font-black text-gray-900 dark:text-white tracking-tight flex items-center gap-3 transition-colors">
              <div className="w-2 h-8 bg-blue-600 rounded-full" />
              {initialData ? "Kelola Dokumen" : "Tambah Dokumen Hukum"}
            </h2>
            <p className="text-[11px] font-black text-gray-400 dark:text-gray-500 uppercase tracking-widest mt-1 transition-colors">
              Unggah dan kelola regulasi hukum nasional
            </p>
          </div>
          <button onClick={onClose} className="p-3 hover:bg-gray-100 dark:hover:bg-slate-800 rounded-2xl transition-all">
            <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" className="text-gray-400 dark:text-gray-500"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
          </button>
        </div>

        <div className="p-10">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-10">
            
            {/* LEFT SIDE: UPLOAD WORKFLOW */}
            {/* Area unggah: onDragOver + preventDefault wajib agar onDrop bisa terpicu.
                Klik area → fileInputRef.current.click() membuka dialog pilih file dari input tersembunyi. */}
            <div className="space-y-6">
              <div className="space-y-2">
                <label className="text-[10px] font-black text-gray-400 dark:text-gray-500 uppercase tracking-widest ml-1 transition-colors">Sumber Dokumen</label>
                <div 
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={handleDrop}
                  onClick={() => !isUploading && fileInputRef.current.click()}
                  className={`relative w-full aspect-[4/3] border-2 border-dashed rounded-[2rem] flex flex-col items-center justify-center transition-all group ${
                    selectedFile 
                      ? "border-blue-200 dark:border-blue-900/40 bg-blue-50/20 dark:bg-blue-900/10" 
                      : errors.dokumen ? "border-red-200 dark:border-red-900/40 bg-red-50/30 dark:bg-red-900/10" : "border-gray-100 dark:border-slate-800 bg-gray-50/50 dark:bg-slate-800/30 hover:bg-blue-50/30 dark:hover:bg-blue-900/10 hover:border-blue-200 dark:hover:border-blue-900/40"
                  } ${isUploading ? "cursor-wait opacity-50" : "cursor-pointer"} transition-colors`}
                >
                  <input 
                    type="file" 
                    className="hidden" 
                    ref={fileInputRef}
                    onChange={(e) => handleFileChange(e.target.files[0])}
                    accept=".pdf,.doc,.docx"
                  />
                  
                  {selectedFile ? (
                    <div className="text-center p-6 animate-fadeIn">
                       <div className="w-16 h-16 bg-blue-100 dark:bg-blue-900/30 rounded-2xl flex items-center justify-center mx-auto mb-4 border border-blue-200 dark:border-blue-800 shadow-sm transition-colors">
                         <span className="text-[10px] font-black text-blue-600 dark:text-blue-400 uppercase">
                           {selectedFile.name?.split('.').pop() || "DOC"}
                         </span>
                       </div>
                       <p className="text-sm font-black text-gray-900 dark:text-white truncate max-w-[240px] transition-colors">{selectedFile.name}</p>
                       <p className="text-[10px] text-gray-400 dark:text-gray-500 font-bold mt-1 uppercase tracking-widest transition-colors">
                         {selectedFile.name?.endsWith('.pdf') ? 'PDF Document' : selectedFile.name?.endsWith('.docx') ? 'Word Document' : 'Document'}
                         {selectedFile.size > 0 ? ` · ${selectedFile.size < 1024 * 1024 ? (selectedFile.size / 1024).toFixed(1) + ' KB' : (selectedFile.size / 1024 / 1024).toFixed(2) + ' MB'}` : ''}
                       </p>
                       <span className="inline-block mt-4 text-[9px] font-black text-blue-500 dark:text-blue-400 bg-white dark:bg-slate-800 px-3 py-1.5 rounded-lg shadow-sm border border-blue-100 dark:border-blue-900/30 uppercase transition-colors">Ganti File</span>
                    </div>
                  ) : (
                    <div className="text-center animate-fadeIn">
                      <div className="w-16 h-16 bg-gray-100 dark:bg-slate-800 rounded-2xl flex items-center justify-center mx-auto mb-4 border border-gray-100 dark:border-slate-700 group-hover:scale-110 group-hover:bg-blue-100 dark:group-hover:bg-blue-900/30 transition-all">
                        <img src="/icons/upload.svg" alt="Upload" className="w-6 h-6 opacity-40 group-hover:opacity-100 transition-opacity" />
                      </div>
                      <p className="text-xs font-black text-gray-500 dark:text-gray-400 mb-1 transition-colors">Drag & Drop Dokumen</p>
                      <p className="text-[9px] text-gray-400 dark:text-gray-500 font-bold uppercase tracking-widest transition-colors">Klik untuk menelusuri</p>
                    </div>
                  )}
                </div>
                {errors.dokumen && <p className="text-[9px] font-bold text-red-500 ml-1 italic">{errors.dokumen}</p>}
              </div>

              <div className="grid grid-cols-2 gap-3">
                 <div className="bg-gray-50 dark:bg-slate-800/50 p-4 rounded-2xl border border-gray-100 dark:border-slate-800 transition-colors">
                    <p className="text-[9px] font-black text-gray-400 dark:text-gray-500 uppercase tracking-widest mb-1 transition-colors">Format</p>
                    <p className="text-xs font-black text-gray-700 dark:text-gray-300 transition-colors">PDF, DOCX</p>
                 </div>
                 <div className="bg-gray-50 dark:bg-slate-800/50 p-4 rounded-2xl border border-gray-100 dark:border-slate-800 transition-colors">
                    <p className="text-[9px] font-black text-gray-400 dark:text-gray-500 uppercase tracking-widest mb-1 transition-colors">Max Size</p>
                    <p className="text-xs font-black text-gray-700 dark:text-gray-300 transition-colors">10.0 MB</p>
                 </div>
              </div>
            </div>

            {/* RIGHT SIDE: METADATA FORM */}
            <div className="space-y-6">
              <div className="space-y-1.5">
                <label className="text-[10px] font-black text-gray-400 dark:text-gray-500 uppercase tracking-widest ml-1 transition-colors">Judul Dokumen</label>
                <input 
                  type="text" 
                  value={formData.title}
                  onChange={(e) => setFormData({ ...formData, title: e.target.value })}
                  placeholder="Masukkan judul regulasi..."
                  className="w-full bg-gray-50 dark:bg-slate-800 border border-gray-100 dark:border-slate-700 rounded-2xl p-4 text-sm font-black text-gray-900 dark:text-white focus:ring-4 focus:ring-blue-500/10 outline-none transition transition-colors"
                />
                {!formData.title && (
                   <p className="text-[9px] text-blue-500 dark:text-blue-400 font-bold ml-1 italic transition-colors">* Auto-generated title enabled</p>
                )}
                {errors.title && <p className="text-[9px] font-bold text-red-500 ml-1 italic">{errors.title}</p>}
              </div>

              <div className="space-y-1.5">
                <label className="text-[10px] font-black text-gray-400 dark:text-gray-500 uppercase tracking-widest ml-1 transition-colors">Kategori Regulasi</label>
                <select 
                  value={formData.category}
                  onChange={(e) => setFormData({ ...formData, category: e.target.value })}
                  className="w-full bg-gray-50 dark:bg-slate-800 border border-gray-100 dark:border-slate-700 rounded-2xl p-4 text-sm font-black text-gray-900 dark:text-white focus:ring-4 focus:ring-blue-500/10 outline-none cursor-pointer transition-colors"
                >
                  <option value="Administrasi Negara" className="dark:bg-slate-900">Administrasi Negara</option>
                  <option value="Ketenagakerjaan" className="dark:bg-slate-900">Ketenagakerjaan</option>
                  <option value="Perdata" className="dark:bg-slate-900">Perdata</option>
                  <option value="Pidana" className="dark:bg-slate-900">Pidana</option>
                  <option value="Pemerintahan" className="dark:bg-slate-900">Pemerintahan</option>
                  <option value="Peraturan Presiden" className="dark:bg-slate-900">Peraturan Presiden</option>
                </select>
              </div>

              <div className="space-y-1.5">
                <label className="text-[10px] font-black text-gray-400 dark:text-gray-500 uppercase tracking-widest ml-1 transition-colors">Deskripsi & Metadata</label>
                <textarea 
                  value={formData.description}
                  onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                  rows="4"
                  placeholder="Masukkan ringkasan atau detail regulasi..."
                  className="w-full bg-gray-50 dark:bg-slate-800 border border-gray-100 dark:border-slate-700 rounded-2xl p-4 text-sm font-bold text-gray-900 dark:text-white focus:ring-4 focus:ring-blue-500/10 outline-none transition resize-none transition-colors"
                />
                <div className="flex justify-between items-center px-1">
                  {errors.description ? <p className="text-[9px] font-bold text-red-500 italic">{errors.description}</p> : <div />}
                  <p className="text-[9px] text-gray-400 dark:text-gray-500 font-bold uppercase tracking-widest transition-colors">{formData.description.length} Characters</p>
                </div>
              </div>
            </div>

          </div>

          {/* ACTION BUTTONS */}
          <div className="mt-12 flex items-center gap-4 border-t border-gray-100 dark:border-slate-800 pt-8 transition-colors">
            <button 
              onClick={onClose}
              disabled={isUploading}
              className="px-8 py-4 text-[10px] font-black text-gray-400 dark:text-gray-500 uppercase tracking-widest hover:text-gray-900 dark:hover:text-white transition disabled:opacity-30 transition-colors"
            >
              Batalkan
            </button>
            <button 
              onClick={handleSubmit}
              disabled={isUploading}
              className="flex-1 bg-blue-600 text-white font-black py-4 rounded-2xl hover:bg-blue-700 transition shadow-xl shadow-blue-100 dark:shadow-blue-900/20 disabled:opacity-50 disabled:cursor-wait active:scale-95 flex items-center justify-center gap-3 transition-all"
            >
              {isUploading ? (
                <>
                  <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                  <span className="text-[11px] uppercase tracking-widest">Mengunggah...</span>
                </>
              ) : (
                <span className="text-[11px] uppercase tracking-widest">{initialData ? "Simpan Perubahan" : "Upload Dokumen Hukum"}</span>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );

  // Hanya render popup (ke <body>) bila sudah di browser.
  return mounted ? createPortal(modalContent, document.body) : null;
}