"use client";
// AdminActivityList.jsx — kartu "Isu Terkini" di dashboard admin, lengkap dengan CRUD
// (tambah, lihat, edit, hapus) isu hukum yang sedang tren.
// Pola CRUD List/Item/Modal: file ini = List (pegang data & panggil API),
// AdminActivityItem = Item (satu baris), AdminIssueModal = form tambah/edit,
// AdminIssueDetailModal = popup detail. Semua API: /api/admin/trending.

import { useState, useEffect } from "react";
import { createPortal } from "react-dom";
import AdminActivityItem from "./AdminActivityItem";
import AdminIssueModal from "./AdminIssueModal";
import AdminIssueDetailModal from "./AdminIssueDetailModal";

/**
 * [AdminActivityList] — Kartu daftar isu terkini + tombol tambah, beserta semua popup-nya.
 * Dipakai oleh: app/admin/(dashboardAdmin)/page.js (URL "/admin").
 * Props: tidak ada (data diambil sendiri dari API).
 * State:
 *  - data: array isu yang sudah diformat { id, title, desc, location, link, isActive, time }.
 *  - isModalOpen: true = popup "Tambah Isu" terbuka.
 *  - isLoading: true selama daftar isu sedang diambil.
 *  - issueToDelete: isu yang menunggu konfirmasi hapus (null = popup konfirmasi tertutup).
 *  - viewingIssue: isu yang sedang dilihat detailnya (null = popup detail tertutup).
 *  - editingIssue: isu yang sedang diedit (null = popup edit tertutup).
 *  - mounted: true setelah komponen tampil di browser; syarat aman memakai createPortal/document.body.
 * Alur:
 *  1. Saat muncul: mounted = true lalu ambil daftar isu (fetchIssues).
 *  2. Render daftar AdminActivityItem; tiap item bisa dilihat, diedit, atau dihapus.
 *  3. Popup ditampilkan lewat createPortal ke document.body agar berada di atas seluruh halaman
 *     (tidak terpotong oleh kartu yang punya overflow/rounded).
 */
export default function AdminActivityList() {
  const [data, setData] = useState([]);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [issueToDelete, setIssueToDelete] = useState(null);
  const [viewingIssue, setViewingIssue] = useState(null);
  const [editingIssue, setEditingIssue] = useState(null);
  const [mounted, setMounted] = useState(false);

  // Jalan sekali saat komponen muncul ([]). Cleanup mengembalikan mounted ke false saat komponen hilang.
  useEffect(() => {
    setMounted(true);
    fetchIssues();
    return () => setMounted(false);
  }, []);

  /**
   * [getAuthHeaders] — Membuat header HTTP untuk request API admin.
   * Dipakai oleh: fetchIssues, executeDelete, handleAdd, handleEdit (file ini).
   * Alur:
   *  1. Baca "user" dari localStorage dan ambil id-nya.
   *  2. Kembalikan { 'Content-Type': 'application/json', 'Authorization': 'Bearer <id user>' }.
   * Catatan: izin admin sebenarnya dicek middleware.js lewat cookie "token" (credentials: 'include'),
   *  bukan dari header Authorization ini.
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
   * [fetchIssues] — (READ) Mengambil semua isu terkini dari server lalu memformatnya untuk tampilan.
   * Dipakai oleh: useEffect awal, handleAdd, dan handleEdit (untuk memuat ulang setelah berubah).
   * Alur:
   *  1. GET /api/admin/trending (tanpa body).
   *  2. Balasan: array isu mentah dari database { id, title, description, location, newsLink,
   *     isActive, publishDate, createdAt, ... }.
   *  3. Ubah tiap isu ke bentuk tampilan + hitung teks waktu relatif ("3h lalu" = 3 hari,
   *     "2j lalu" = 2 jam, "5m lalu" = 5 menit, atau "Baru saja").
   *  4. Simpan ke state data; finally matikan isLoading.
   */
  const fetchIssues = async () => {
    setIsLoading(true);
    try {
      const response = await fetch('/api/admin/trending', {
        headers: getAuthHeaders(),
        credentials: 'include'
      });
      
      if (response.ok) {
        const result = await response.json();
        const formattedData = result.map(item => {
          const date = new Date(item.publishDate || item.createdAt);
          const now = new Date();
          // Selisih waktu dalam milidetik, lalu dikonversi ke menit, jam, dan hari.
          const diffMs = now - date;
          const diffMins = Math.floor(diffMs / (1000 * 60));
          const diffHours = Math.floor(diffMs / (1000 * 60 * 60));
          const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));
          let timeStr = "Baru saja";
          if (diffDays > 0) timeStr = `${diffDays}h lalu`;
          else if (diffHours > 0) timeStr = `${diffHours}j lalu`;
          else if (diffMins > 0) timeStr = `${diffMins}m lalu`;

          return {
            id: item.id,
            title: item.title,
            desc: item.description,
            location: item.location,
            link: item.newsLink,
            isActive: item.isActive,
            time: timeStr
          };
        });
        setData(formattedData);
      }
    } catch (error) {
      console.error("Gagal mengambil data isu:", error);
    } finally {
      setIsLoading(false);
    }
  };

  /**
   * [executeDelete] — (DELETE) Menghapus isu yang dipilih setelah admin menekan "Ya, Hapus".
   * Dipakai oleh: tombol "Ya, Hapus" di popup konfirmasi hapus (file ini).
   * Alur:
   *  1. Simpan salinan data lama (previousData) untuk jaga-jaga.
   *  2. Langsung buang isu dari tampilan ("optimistic update" = UI diubah duluan sebelum server menjawab)
   *     dan tutup popup konfirmasi.
   *  3. DELETE /api/admin/trending/{id} (tanpa body). Balasan sukses: { message: "Isu terkini berhasil dihapus" }.
   *  4. Jika gagal → kembalikan data lama (rollback) supaya tampilan sesuai isi server.
   */
  const executeDelete = async () => {
    if (!issueToDelete) return;
    const id = issueToDelete.id;
    // [...data] = membuat salinan array (bukan referensi yang sama).
    const previousData = [...data];
    setData(data.filter((item) => item.id !== id));
    setIssueToDelete(null);
    try {
      const response = await fetch(`/api/admin/trending/${id}`, {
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
   * [handleAdd] — (CREATE) Menyimpan isu baru ke server.
   * Dipakai oleh: AdminIssueModal mode tambah (prop onSave).
   * Alur:
   *  1. POST /api/admin/trending dengan body { title, description, newsLink, location }
   *     (nama field form "desc"/"link" diubah ke nama field database).
   *  2. Balasan sukses (201): objek isu baru.
   *  3. Jika ok → muat ulang daftar (fetchIssues) dan tutup popup.
   * Catatan: bila server menolak (mis. link bukan http/https → 400), popup tetap terbuka tanpa pesan.
   */
  const handleAdd = async (newIssue) => {
    try {
      const response = await fetch('/api/admin/trending', {
        method: "POST",
        headers: getAuthHeaders(),
        credentials: 'include',
        body: JSON.stringify({
          title: newIssue.title,
          description: newIssue.desc,
          newsLink: newIssue.link,
          location: newIssue.location,
        })
      });
      if (response.ok) {
        fetchIssues();
        setIsModalOpen(false);
      }
    } catch (error) {
      console.error("Gagal tambah isu:", error);
    }
  };

  /**
   * [handleEdit] — (UPDATE) Menyimpan perubahan isu yang sedang diedit.
   * Dipakai oleh: AdminIssueModal mode edit (prop onSave).
   * Alur:
   *  1. Jika tidak ada isu yang sedang diedit → berhenti.
   *  2. PATCH /api/admin/trending/{editingIssue.id} dengan body { title, description, newsLink, location }.
   *  3. Balasan sukses: objek isu yang sudah diperbarui.
   *  4. Jika ok → muat ulang daftar dan tutup popup edit (editingIssue = null).
   */
  const handleEdit = async (updatedIssue) => {
    if (!editingIssue) return;
    try {
      const response = await fetch(`/api/admin/trending/${editingIssue.id}`, {
        method: "PATCH",
        headers: getAuthHeaders(),
        credentials: 'include',
        body: JSON.stringify({
          title: updatedIssue.title,
          description: updatedIssue.desc,
          newsLink: updatedIssue.link,
          location: updatedIssue.location,
        })
      });
      if (response.ok) {
        fetchIssues();
        setEditingIssue(null);
      }
    } catch (error) {
      console.error("Gagal edit isu:", error);
    }
  };

  return (
    <div className="bg-white dark:bg-slate-900 rounded-[2rem] p-6 shadow-sm border border-gray-100 dark:border-slate-800 h-full flex flex-col transition-all duration-300 hover:shadow-md relative transition-colors">
      <div className="flex items-center justify-between mb-6">
        <div className="flex items-center gap-2">
          <div className="w-1.5 h-5 bg-blue-600 rounded-full" />
          <h3 className="text-sm font-black text-gray-900 dark:text-white transition-colors">Isu Terkini</h3>
          <span className="text-[8px] font-black text-gray-400 dark:text-gray-500 bg-gray-50 dark:bg-slate-800/50 px-2 py-0.5 rounded border border-gray-100 dark:border-slate-700 uppercase transition-colors">{data.length}</span>
        </div>
        <button
          onClick={() => setIsModalOpen(true)}
          className="w-8 h-8 flex items-center justify-center bg-blue-50 dark:bg-blue-900/20 text-blue-600 dark:text-blue-400 rounded-xl border border-blue-100 dark:border-blue-800 hover:bg-blue-100 dark:hover:bg-blue-900/40 transition shadow-sm active:scale-90 transition-colors"
        >
          <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><line x1="12" y1="5" x2="12" y2="19"></line><line x1="5" y1="12" x2="19" y2="12"></line></svg>
        </button>
      </div>

      <div className="space-y-3 overflow-y-auto custom-scrollbar pr-1 flex-1">
        {isLoading ? (
          <div className="flex flex-col items-center justify-center py-8 gap-3">
            <div className="w-8 h-8 border-3 border-blue-100 dark:border-blue-900/20 border-t-blue-600 rounded-full animate-spin transition-colors" />
            <p className="text-[10px] font-bold text-gray-400 dark:text-gray-500 animate-pulse uppercase tracking-widest transition-colors">Memuat isu...</p>
          </div>
        ) : data.length > 0 ? (
          data.map((item) => (
            <AdminActivityItem key={item.id} item={item} onDelete={() => setIssueToDelete(item)} onView={() => setViewingIssue(item)} onEdit={() => setEditingIssue(item)} />
          ))
        ) : (
          <div className="flex items-center justify-center h-full py-8">
            <p className="text-[10px] font-bold text-gray-400 dark:text-gray-500 italic transition-colors">Belum ada isu terkini.</p>
          </div>
        )}
      </div>

      {/* PORTAL: ADD ISSUE MODAL */}
      {/* createPortal(elemen, document.body) = render popup langsung di <body>, di luar kartu ini.
          Syarat "mounted" memastikan kode hanya jalan di browser (document belum ada di server). */}
      {mounted && isModalOpen && createPortal(
        <AdminIssueModal onClose={() => setIsModalOpen(false)} onSave={handleAdd} />,
        document.body
      )}

      {/* PORTAL: EDIT ISSUE MODAL */}
      {mounted && editingIssue && createPortal(
        <AdminIssueModal onClose={() => setEditingIssue(null)} onSave={handleEdit} initialData={editingIssue} />,
        document.body
      )}

      {/* PORTAL: ISSUE DETAIL MODAL */}
      {/* (Tidak memakai createPortal di sini karena AdminIssueDetailModal sudah memanggil createPortal sendiri.)
          Tombol hapus di detail: tutup detail dulu, lalu buka konfirmasi hapus untuk isu yang sama. */}
      {mounted && viewingIssue && (
        <AdminIssueDetailModal
          item={viewingIssue}
          onClose={() => setViewingIssue(null)}
          onDelete={() => { setViewingIssue(null); setIssueToDelete(viewingIssue); }}
        />
      )}

      {/* PORTAL: DELETE CONFIRMATION */}
      {mounted && issueToDelete && createPortal(
        <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-slate-900/20 backdrop-blur-md animate-fadeIn p-4 transition-colors">
          <div className="bg-white dark:bg-slate-900 p-10 rounded-[2.5rem] shadow-[0_32px_64px_-12px_rgba(0,0,0,0.3)] w-full max-w-[450px] text-center transform transition-all animate-slideUp border border-gray-100 dark:border-slate-800 transition-colors">
            <div className="w-20 h-20 bg-red-50 dark:bg-red-900/10 rounded-[2rem] flex items-center justify-center mx-auto mb-6 border border-red-100 dark:border-red-900/30 transition-colors">
              <img src="/icons/hapus.svg" alt="Hapus" className="w-10 h-10" />
            </div>
            <h2 className="text-2xl font-black text-gray-900 dark:text-white mb-3 tracking-tight transition-colors">Hapus Isu Terkini?</h2>
            <p className="text-sm text-gray-500 dark:text-gray-400 mb-10 leading-relaxed font-medium px-4 transition-colors">
              Apakah Anda yakin ingin menghapus <br />
              <span className="font-bold text-gray-900 dark:text-white">"{issueToDelete.title}"</span>?<br />
              Tindakan ini tidak dapat dibatalkan.
            </p>
            <div className="flex gap-4">
              <button onClick={() => setIssueToDelete(null)} className="flex-1 bg-gray-50 dark:bg-slate-800 text-gray-400 dark:text-gray-500 font-bold py-4 rounded-[1.25rem] hover:bg-gray-100 dark:hover:bg-slate-700 transition active:scale-95 text-xs uppercase tracking-widest">
                Batalkan
              </button>
              <button onClick={executeDelete} className="flex-1 bg-red-500 text-white font-bold py-4 rounded-[1.25rem] hover:bg-red-600 transition shadow-xl shadow-red-200 dark:shadow-red-900/20 active:scale-95 text-xs uppercase tracking-widest">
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