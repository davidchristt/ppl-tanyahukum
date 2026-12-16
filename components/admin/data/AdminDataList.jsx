"use client";
// AdminDataList.jsx — isi utama halaman admin "Pusat Data Hukum" (URL "/admin/data").
// Pola CRUD List/Item/Modal: file ini = List (ambil data, cari, filter, paginasi, panggil API),
// AdminDataItem = satu baris tabel, AdminDataModal = form tambah/edit, AdminDocDetailModal = detail.
// API: /api/admin/regulations (GET, POST) dan /api/admin/regulations/{id} (PATCH, DELETE).
// Berbeda dengan AdminUserList, pencarian & paginasi di sini dilakukan oleh SERVER (lewat query string).

import { useState, useEffect } from "react";
import { createPortal } from "react-dom";
import AdminDataItem from "./AdminDataItem";
import AdminDataModal from "./AdminDataModal";
import AdminDocDetailModal from "./AdminDocDetailModal";

// Pilihan filter kategori. "Semua" = tanpa filter (tidak dikirim ke server).
const CATEGORIES = [
  "Semua",
  "Administrasi Negara",
  "Ketenagakerjaan",
  "Perdata",
  "Pidana",
  "Pemerintahan",
  "Peraturan Presiden"
];

/**
 * [AdminDataList] — Tabel dokumen hukum dengan pencarian, filter kategori, paginasi, dan CRUD.
 * Dipakai oleh: app/admin/data/page.js (URL "/admin/data").
 * Props: tidak ada (data diambil sendiri dari API).
 * State:
 *  - data: dokumen di halaman yang sedang tampil (sudah diformat).
 *  - isModalOpen: true = popup AdminDataModal terbuka.
 *  - editingItem: dokumen yang sedang diedit; null = mode tambah.
 *  - isLoading: true selama data diambil.
 *  - itemToDelete: dokumen yang menunggu konfirmasi hapus (null = popup tertutup).
 *  - viewingItem: dokumen yang sedang dilihat detailnya (null = popup tertutup).
 *  - mounted: true setelah tampil di browser (syarat aman createPortal).
 *  - searchQuery: teks yang sedang diketik di kotak cari.
 *  - debouncedSearch: salinan searchQuery yang baru diperbarui 0,5 detik setelah admin berhenti mengetik.
 *  - selectedCategory: kategori filter yang dipilih.
 *  - currentPage: halaman tabel yang sedang dilihat.
 *  - totalPages: jumlah halaman total menurut server (meta.totalPages).
 * Alur:
 *  1. Ketik di kotak cari → tunggu 500 ms (debounce) → debouncedSearch berubah → halaman kembali ke 1.
 *  2. Setiap currentPage / debouncedSearch / selectedCategory berubah → fetchRegulations.
 *  3. Tambah/Edit → AdminDataModal → handleSave. Hapus → konfirmasi → executeDelete. Klik baris → detail.
 */
export default function AdminDataList() {
  const [data, setData] = useState([]);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [itemToDelete, setItemToDelete] = useState(null);
  const [viewingItem, setViewingItem] = useState(null);
  const [mounted, setMounted] = useState(false);

  const [searchQuery, setSearchQuery] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("Semua");
  const [currentPage, setCurrentPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);

  // Tandai sudah di browser (sekali saat muncul); cleanup mengembalikan ke false.
  useEffect(() => {
    setMounted(true);
    return () => setMounted(false);
  }, []);

  // DEBOUNCE: setiap searchQuery berubah, pasang timer 500 ms. Jika admin mengetik lagi sebelum
  // 500 ms, cleanup (clearTimeout) membatalkan timer lama. Hasilnya: request ke server hanya dikirim
  // setelah admin berhenti mengetik, bukan setiap huruf.
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchQuery);
    }, 500);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  // Kata kunci atau kategori berubah → kembali ke halaman 1 (hasil pencarian baru dimulai dari awal).
  useEffect(() => {
    setCurrentPage(1);
  }, [debouncedSearch, selectedCategory]);

  /**
   * [getAuthHeaders] — Membuat header JSON + Authorization "Bearer <id user>" untuk request admin.
   * Dipakai oleh: fetchRegulations, executeDelete, handleSave (file ini).
   * Catatan: izin admin sebenarnya dicek server lewat cookie "token" (credentials: 'include').
   */
  const getAuthHeaders = () => {
    const userDataString = localStorage.getItem("user");
    let userId = "";
    if (userDataString) {
      const userData = JSON.parse(userDataString);
      userId = userData.id || "";
    }
    return {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${userId}`
    };
  };

  /**
   * [fetchRegulations] — (READ) Mengambil satu halaman daftar dokumen dari server.
   * Dipakai oleh: useEffect di bawahnya (saat halaman/cari/kategori berubah) dan handleSave.
   * Alur:
   *  1. Susun query string dengan URLSearchParams: page, search (bila ada), category (bila bukan "Semua").
   *  2. GET /api/admin/regulations?page=..&search=..&category=.. (tanpa body). Server memakai 10 data per halaman.
   *  3. Balasan: { data: [regulasi...], meta: { totalData, currentPage, dataPerPage, totalPages } }.
   *  4. Ubah nama field ke versi tampilan (title → dokumen, description → deskripsi, kategori kosong → "Umum"),
   *     simpan ke data, dan simpan totalPages.
   */
  const fetchRegulations = async () => {
    setIsLoading(true);
    try {
      const params = new URLSearchParams();
      params.append("page", currentPage);
      if (debouncedSearch) params.append("search", debouncedSearch);
      if (selectedCategory !== "Semua") params.append("category", selectedCategory);

      const response = await fetch(`/api/admin/regulations?${params.toString()}`, {
        headers: getAuthHeaders(),
        credentials: 'include'
      });

      if (response.ok) {
        const result = await response.json();
        if (result.data) {
          const formattedData = result.data.map(item => ({
            id: item.id,
            dokumen: item.title,
            deskripsi: item.description,
            fileUrl: item.fileUrl,
            category: item.category || "Umum",
            createdAt: item.createdAt,
            viewCount: item.viewCount || 0,
            fileSize: item.fileSize || null,
            fileName: item.fileName || null
          }));
          setData(formattedData);
          setTotalPages(result.meta?.totalPages || 1);
        } else {
          setData([]);
        }
      }
    } catch (error) {
      console.error("Gagal mengambil data dokumen:", error);
    } finally {
      setIsLoading(false);
    }
  };

  // Ambil ulang data setiap halaman, kata kunci (versi debounce), atau kategori berubah.
  // Juga jalan sekali saat komponen pertama kali muncul.
  useEffect(() => {
    fetchRegulations();
  }, [currentPage, debouncedSearch, selectedCategory]);

  /**
   * [executeDelete] — (DELETE) Menghapus dokumen setelah admin klik "Ya, Hapus".
   * Dipakai oleh: tombol "Ya, Hapus" di popup konfirmasi (file ini).
   * Alur:
   *  1. Simpan salinan data lama, langsung buang dokumen dari tabel (optimistic update), tutup popup.
   *  2. DELETE /api/admin/regulations/{id} (tanpa body). Balasan sukses: { message: "Dokumen berhasil dihapus" }.
   *  3. Jika gagal → kembalikan data lama (rollback).
   */
  const executeDelete = async () => {
    if (!itemToDelete) return;
    const id = itemToDelete.id;
    const previousData = [...data];
    setData(data.filter((item) => item.id !== id));
    setItemToDelete(null);
    try {
      const response = await fetch(`/api/admin/regulations/${id}`, {
        method: "DELETE",
        headers: getAuthHeaders(),
        credentials: 'include'
      });
      if (!response.ok) throw new Error("Gagal menghapus di server");
    } catch (error) {
      console.error(error);
      setData(previousData);
    }
  };

  /**
   * [handleEdit] — Membuka AdminDataModal dalam mode edit untuk dokumen tertentu.
   * Dipakai oleh: AdminDataItem (prop onEdit) dan AdminDocDetailModal (prop onEdit).
   */
  const handleEdit = (item) => {
    setEditingItem(item);
    setIsModalOpen(true);
  };

  /**
   * [handleSave] — (CREATE / UPDATE) Menyimpan metadata dokumen ke database.
   * Dipakai oleh: AdminDataModal (prop onSave), setelah file (jika baru) sudah diunggah oleh modal itu.
   * Alur:
   *  1. Tentukan fileUrl (dari hasil upload/data lama; cadangan: URL Supabase dari nama dokumen).
   *  2. Susun body { title, description, fileUrl, category, fileSize, fileName }.
   *  3. Ada editingItem → PATCH /api/admin/regulations/{id}; tidak ada → POST /api/admin/regulations.
   *  4. Balasan sukses: objek regulasi (200 PATCH / 201 POST). Jika ok → muat ulang tabel.
   *  5. Popup selalu ditutup di akhir (handleCloseModal), berhasil atau gagal.
   * Catatan: bila server menolak (mis. 400), tidak ada pesan error yang ditampilkan ke admin.
   */
  const handleSave = async (savedItem) => {
    // Gunakan fileUrl dari hasil upload (atau yang sudah ada), fallback ke dummy jika entah kenapa kosong
    const fileUrl = savedItem.fileUrl || `https://orueivtvfcdgfqpkqddw.supabase.co/storage/v1/object/public/legal-documents/${encodeURIComponent(savedItem.dokumen)}`;
    const payload = {
      title: savedItem.title,
      description: savedItem.deskripsi,
      fileUrl: fileUrl,
      category: savedItem.kategori,
      fileSize: savedItem.fileSize || null,
      fileName: savedItem.fileName || null
    };

    try {
      const url = editingItem ? `/api/admin/regulations/${editingItem.id}` : '/api/admin/regulations';
      const method = editingItem ? "PATCH" : "POST";
      const response = await fetch(url, {
        method,
        headers: getAuthHeaders(),
        credentials: 'include',
        body: JSON.stringify(payload)
      });
      if (response.ok) fetchRegulations();
    } catch (error) {
      console.error("Error saat save:", error);
    }
    handleCloseModal();
  };

  /**
   * [handleCloseModal] — Menutup popup tambah/edit dan mengosongkan dokumen yang sedang diedit.
   * Dipakai oleh: AdminDataModal (prop onClose) dan handleSave.
   */
  const handleCloseModal = () => {
    setIsModalOpen(false);
    setEditingItem(null);
  };

  return (
    <div className="bg-white dark:bg-slate-900 rounded-[2.5rem] p-8 shadow-sm border border-gray-100 dark:border-slate-800 min-h-[600px] flex flex-col group transition-all duration-300 hover:shadow-md relative overflow-hidden transition-colors">
      
      {/* HEADER SECTION */}
      <div className="mb-10">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-6 mb-8">
          <div>
            <h2 className="text-3xl font-black text-gray-900 dark:text-white tracking-tight flex items-center gap-3 transition-colors">
              <div className="w-2 h-8 bg-blue-600 rounded-full" />
              Pusat Data Hukum
            </h2>
            <p className="text-sm text-gray-500 dark:text-gray-400 mt-1 font-medium transition-colors">Administrasi regulasi dan metadata dokumen nasional.</p>
          </div>
          
          <button 
            onClick={() => {
              setEditingItem(null);
              setIsModalOpen(true);
            }} 
            className="bg-blue-600 text-white px-8 py-4 rounded-[1.25rem] font-bold hover:bg-blue-700 transition shadow-xl shadow-blue-200 dark:shadow-blue-900/20 flex items-center justify-center gap-3 shrink-0 active:scale-95 transition-all"
          >
            <span className="text-xl">+</span>
            <span>Tambah Dokumen</span>
          </button>
        </div>

        {/* SEARCH & FILTERS */}
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4 bg-gray-50/50 dark:bg-slate-800/50 p-4 rounded-[2rem] border border-gray-100 dark:border-slate-800 transition-colors">
          <div className="relative md:col-span-3">
            <input 
              type="text" 
              placeholder="Cari regulasi atau metadata..." 
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-2xl py-3.5 pl-12 pr-4 text-sm font-bold text-gray-900 dark:text-white focus:ring-4 focus:ring-blue-500/10 outline-none transition shadow-sm transition-colors"
            />
            <div className="absolute inset-y-0 left-4 flex items-center pointer-events-none">
              <img src="/icons/search.svg" alt="Search" className="w-5 h-5 opacity-40 transition-all" />
            </div>
          </div>

          <select 
            value={selectedCategory}
            onChange={(e) => setSelectedCategory(e.target.value)}
            className="bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-2xl py-3.5 px-4 text-sm font-bold text-gray-900 dark:text-white focus:ring-4 focus:ring-blue-500/10 outline-none shadow-sm cursor-pointer transition-colors"
          >
            {CATEGORIES.map(cat => (
              <option key={cat} value={cat} className="dark:bg-slate-900">{cat}</option>
            ))}
          </select>
        </div>
      </div>

      {/* PRODUCTION TABLE */}
      <div className="flex-1 overflow-x-auto custom-scrollbar -mx-8 px-8">
        <table className="w-full border-separate border-spacing-y-3">
          <thead className="sticky top-0 z-20 bg-white/80 dark:bg-slate-900/80 backdrop-blur-md transition-colors">
            <tr className="text-left">
              <th className="pb-4 px-6 text-[11px] font-black text-gray-400 dark:text-gray-500 uppercase tracking-widest transition-colors">Informasi Dokumen</th>
              <th className="pb-4 px-4 text-[11px] font-black text-gray-400 dark:text-gray-500 uppercase tracking-widest transition-colors">Metadata & Kategori</th>
              <th className="pb-4 px-4 text-[11px] font-black text-gray-400 dark:text-gray-500 uppercase tracking-widest text-center transition-colors">Ukuran & Views</th>
              <th className="pb-4 px-4 text-[11px] font-black text-gray-400 dark:text-gray-500 uppercase tracking-widest text-center transition-colors">Tgl Unggah</th>
              <th className="pb-4 px-6"></th>
            </tr>
          </thead>
          <tbody>
            {isLoading ? (
              <tr>
                <td colSpan="5" className="py-20 text-center">
                   <div className="flex flex-col items-center gap-4">
                      <div className="w-10 h-10 border-4 border-blue-100 dark:border-blue-900/20 border-t-blue-600 rounded-full animate-spin transition-colors" />
                      <p className="text-sm font-bold text-gray-400 dark:text-gray-500 animate-pulse transition-colors">Menghubungkan ke database hukum...</p>
                   </div>
                </td>
              </tr>
            ) : data.length === 0 ? (
              <tr>
                <td colSpan="5" className="py-20 text-center">
                   <div className="border-2 border-dashed border-gray-100 dark:border-slate-800 rounded-[2rem] p-12 inline-block transition-colors">
                      <p className="text-sm font-bold text-gray-400 dark:text-gray-500 italic transition-colors">Dokumen tidak ditemukan dalam database.</p>
                   </div>
                </td>
              </tr>
            ) : (
              data.map((item, index) => (
                <AdminDataItem 
                  key={item.id} 
                  index={index + (currentPage - 1) * 10} 
                  item={item} 
                  onDelete={() => setItemToDelete(item)} 
                  onEdit={() => handleEdit(item)}
                  onView={() => setViewingItem(item)}
                />
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* PAGINATION FOOTER */}
      {!isLoading && totalPages > 1 && (
        <div className="mt-8 pt-8 border-t border-gray-50 dark:border-slate-800 flex items-center justify-between transition-colors">
          <p className="text-xs font-bold text-gray-400 dark:text-gray-500 transition-colors">
            Halaman <span className="text-gray-900 dark:text-white font-black">{currentPage}</span> dari <span className="text-gray-900 dark:text-white font-black">{totalPages}</span>
          </p>

          <div className="flex items-center gap-2">
            <button 
              onClick={() => setCurrentPage(prev => Math.max(1, prev - 1))}
              disabled={currentPage === 1}
              className="p-2.5 rounded-xl border border-gray-100 dark:border-slate-800 hover:bg-gray-50 dark:hover:bg-slate-800 disabled:opacity-30 disabled:cursor-not-allowed transition-all"
            >
              <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" className="text-gray-400 dark:text-gray-500"><polyline points="15 18 9 12 15 6"></polyline></svg>
            </button>
            <button 
              onClick={() => setCurrentPage(prev => Math.min(totalPages, prev + 1))}
              disabled={currentPage === totalPages}
              className="p-2.5 rounded-xl border border-gray-100 dark:border-slate-800 hover:bg-gray-50 dark:hover:bg-slate-800 disabled:opacity-30 disabled:cursor-not-allowed transition-all"
            >
              <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" className="text-gray-400 dark:text-gray-500"><polyline points="9 18 15 12 9 6"></polyline></svg>
            </button>
          </div>
        </div>
      )}

      {/* Popup tambah/edit dokumen. */}
      {mounted && isModalOpen && createPortal(
        <AdminDataModal onClose={handleCloseModal} onSave={handleSave} initialData={editingItem} />,
        document.body
      )}

      {/* DOCUMENT DETAIL MODAL */}
      {/* AdminDocDetailModal sudah memakai createPortal sendiri. Tombol Edit/Hapus di dalamnya
          menutup detail dulu, lalu membuka form edit atau konfirmasi hapus untuk dokumen yang sama. */}
      {mounted && viewingItem && (
        <AdminDocDetailModal
          item={viewingItem}
          onClose={() => setViewingItem(null)}
          onEdit={() => { setViewingItem(null); handleEdit(viewingItem); }}
          onDelete={() => { setViewingItem(null); setItemToDelete(viewingItem); }}
        />
      )}

      {/* DELETE CONFIRMATION MODAL */}
      {mounted && itemToDelete && createPortal(
        <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-slate-900/20 backdrop-blur-md animate-fadeIn p-4 transition-colors">
          <div className="bg-white dark:bg-slate-900 p-10 rounded-[2.5rem] shadow-[0_32px_64px_-12px_rgba(0,0,0,0.3)] w-full max-w-[450px] text-center transform transition-all animate-slideUp border border-gray-100 dark:border-slate-800 transition-colors">
            <div className="w-20 h-20 bg-red-50 dark:bg-red-900/10 rounded-[2rem] flex items-center justify-center mx-auto mb-6 border border-red-100 dark:border-red-900/30 transition-colors">
              <img src="/icons/hapus.svg" alt="Warning" className="w-10 h-10 opacity-80" />
            </div>
            <h2 className="text-2xl font-black text-gray-900 dark:text-white mb-3 tracking-tight transition-colors">Hapus Dokumen?</h2>
            <p className="text-sm text-gray-500 dark:text-gray-400 mb-10 leading-relaxed font-medium px-4 transition-colors">
              Apakah Anda yakin ingin menghapus dokumen <br />
              <span className="font-bold text-gray-900 dark:text-white">"{itemToDelete.dokumen}"</span>?<br />
              Tindakan ini permanen dan tidak dapat dibatalkan.
            </p>
            <div className="flex gap-4">
              <button
                onClick={() => setItemToDelete(null)}
                className="flex-1 bg-gray-50 dark:bg-slate-800 text-gray-400 dark:text-gray-500 font-bold py-4 rounded-[1.25rem] hover:bg-gray-100 dark:hover:bg-slate-700 transition active:scale-95 text-xs uppercase tracking-widest transition-colors"
              >
                Batalkan
              </button>
              <button
                onClick={executeDelete}
                className="flex-1 bg-red-500 text-white font-bold py-4 rounded-[1.25rem] hover:bg-red-600 transition shadow-xl shadow-red-200 dark:shadow-red-900/20 active:scale-95 text-xs uppercase tracking-widest transition-all"
              >
                Ya, Hapus
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}