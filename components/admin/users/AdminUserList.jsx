// AdminUserList.jsx — isi utama halaman admin "Kelola Pengguna" (URL "/admin/manage-user").
// Pola CRUD List/Item/Modal: file ini = List (ambil data, filter, paginasi, panggil API),
// AdminUserItem = satu baris tabel, AdminUserModal = form tambah/edit user.
// API yang dipakai: /api/admin/users (GET, POST) dan /api/admin/users/{id} (PATCH, DELETE).
// Tidak punya "use client" sendiri, tetapi berjalan di browser karena di-import oleh page.js yang "use client".
import { useState, useEffect, useMemo } from "react";
import { createPortal } from "react-dom";
import AdminUserItem from "./AdminUserItem";
import AdminUserModal from "./AdminUserModal";

// Jumlah user yang ditampilkan per halaman tabel.
const ITEMS_PER_PAGE = 10;

/**
 * [AdminUserList] — Tabel pengguna dengan pencarian, filter role/tier, paginasi, dan CRUD.
 * Dipakai oleh: app/admin/manage-user/page.js (URL "/admin/manage-user").
 * Props: tidak ada (data diambil sendiri dari API).
 * State:
 *  - data: semua user dari server.
 *  - isModalOpen: true = popup AdminUserModal (tambah/edit) terbuka.
 *  - editingItem: user yang sedang diedit; null = mode tambah user baru.
 *  - isLoading: true selama daftar user diambil.
 *  - mounted: true setelah tampil di browser (syarat aman createPortal ke document.body).
 *  - searchQuery: teks pencarian nama/email.
 *  - roleFilter: "ALL" | "ADMIN" | "USER".
 *  - tierFilter: "ALL" | "FREE" | "PRO".
 *  - currentPage: nomor halaman tabel yang sedang dilihat (mulai dari 1).
 *  - userToDelete: user yang menunggu konfirmasi hapus (null = popup tertutup).
 * Alur:
 *  1. Saat muncul → fetchUsers.
 *  2. data → disaring (filteredData) → dipotong per 10 (paginatedData) → dirender sebagai AdminUserItem.
 *  3. Tambah/Edit → AdminUserModal → handleSave. Hapus → popup konfirmasi → executeDelete.
 */
export default function AdminUserList() {
  const [data, setData] = useState([]); 
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [mounted, setMounted] = useState(false);
  
  const [searchQuery, setSearchQuery] = useState(""); 
  const [roleFilter, setRoleFilter] = useState("ALL");
  const [tierFilter, setTierFilter] = useState("ALL");
  const [currentPage, setCurrentPage] = useState(1);
  
  const [userToDelete, setUserToDelete] = useState(null);

  // Jalan sekali saat komponen muncul ([]): tandai mounted lalu ambil data user.
  useEffect(() => {
    setMounted(true);
    fetchUsers();
    return () => setMounted(false);
  }, []);

  /**
   * [fetchUsers] — (READ) Mengambil daftar semua user dari server.
   * Dipakai oleh: useEffect awal dan handleSave (memuat ulang setelah tambah/edit).
   * Alur:
   *  1. Baca id & role admin dari localStorage untuk header (Authorization, x-user-id, x-user-role).
   *  2. GET /api/admin/users (tanpa body), cache: 'no-store', credentials: 'include' (cookie ikut).
   *  3. Balasan: array user { id, name, email, role, tier, promptLimit, remainingQuota, lastActive, createdAt, ... }.
   *  4. Simpan ke state data; finally matikan isLoading.
   * Catatan: izin admin dicek server dari cookie "token" (middleware.js + requireAdmin),
   *  bukan dari header x-user-id / x-user-role ini.
   */
  const fetchUsers = async () => {
    setIsLoading(true);
    try {
      const userDataString = localStorage.getItem("user");
      let userId = "";
      let userRole = "";
      
      if (userDataString) {
        const userData = JSON.parse(userDataString);
        userId = userData.id || "";
        userRole = userData.role || "";
      }

      const response = await fetch('/api/admin/users', { 
        cache: 'no-store',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${userId}`, 
          'x-user-id': userId,                 
          'x-user-role': userRole              
        },
        credentials: 'include'                 
      }); 

      if (response.ok) {
        const result = await response.json();
        setData(result || []); 
      }
    } catch (error) {
      console.error("Gagal menarik data pengguna:", error);
    } finally {
      setIsLoading(false);
    }
  };

  /**
   * [executeDelete] — (DELETE) Menghapus user yang dipilih setelah admin klik "Ya, Hapus Akun".
   * Dipakai oleh: tombol "Ya, Hapus Akun" di popup konfirmasi (file ini).
   * Alur:
   *  1. Simpan salinan data lama, lalu langsung buang user dari tabel (optimistic update) dan tutup popup.
   *  2. DELETE /api/admin/users/{id} (tanpa body).
   *  3. Jika server gagal (mis. 400 "Tidak bisa menghapus akun Anda sendiri") → kembalikan data lama.
   */
  const executeDelete = async () => {
    if (!userToDelete) return;
    const id = userToDelete.id;
    const previousData = [...data];
    setData(data.filter((item) => item.id !== id));
    setUserToDelete(null);
    try {
      const userDataString = localStorage.getItem("user");
      const userId = userDataString ? JSON.parse(userDataString).id : "";
      const response = await fetch(`/api/admin/users/${id}`, {
        method: "DELETE",
        headers: { 'Authorization': `Bearer ${userId}` }
      });
      if (!response.ok) throw new Error("Gagal menghapus data di server");
    } catch (error) {
      console.error(error);
      setData(previousData);
    }
  };

  /**
   * [handleEdit] — Membuka popup AdminUserModal dalam mode edit untuk user tertentu.
   * Dipakai oleh: AdminUserItem (prop onEdit).
   */
  const handleEdit = (item) => {
    setEditingItem(item);
    setIsModalOpen(true);
  };

  /**
   * [handleSave] — (CREATE / UPDATE) Menyimpan user baru atau perubahan user ke server.
   * Dipakai oleh: AdminUserModal (prop onSave).
   * Alur:
   *  1. Susun payload { name, email, role, tier, promptLimit (diubah ke angka) } + password bila diisi.
   *  2. Ada editingItem → PATCH /api/admin/users/{id}; tidak ada → POST /api/admin/users.
   *  3. Balasan sukses: objek user (200 untuk PATCH, 201 untuk POST). Gagal: { error: "pesan" }.
   *  4. Jika ok → muat ulang tabel (fetchUsers) lalu tutup popup.
   *  5. Jika gagal → lempar Error (throw) agar AdminUserModal bisa menampilkan pesannya;
   *     baris handleCloseModal() di akhir tidak sempat dijalankan, jadi popup tetap terbuka.
   * Catatan: route PATCH saat ini tidak menyimpan field "password", jadi mengisi password baru
   *  saat MENGEDIT user kemungkinan tidak berpengaruh. Password hanya dipakai saat POST (user baru).
   */
  const handleSave = async (savedItem) => {
    const userDataString = localStorage.getItem("user");
    const userId = userDataString ? JSON.parse(userDataString).id : "";

    const payload = {
      name: savedItem.name,
      email: savedItem.email,
      role: savedItem.role,
      tier: savedItem.tier,
      promptLimit: parseInt(savedItem.promptLimit),
    };

    if (savedItem.password) payload.password = savedItem.password;

    try {
      const url = editingItem ? `/api/admin/users/${editingItem.id}` : '/api/admin/users';
      const method = editingItem ? "PATCH" : "POST";
      
      const response = await fetch(url, {
        method,
        headers: { 
          "Content-Type": "application/json",
          'Authorization': `Bearer ${userId}`
        },
        body: JSON.stringify(payload),
      });

      if (response.ok) {
        fetchUsers();
      } else {
        const err = await response.json();
        throw new Error(err.error || "Gagal memproses data");
      }
    } catch (error) {
      console.error(error);
      throw error; // Let the modal handle feedback
    }
    handleCloseModal();
  };

  /**
   * [handleCloseModal] — Menutup popup tambah/edit dan mengosongkan user yang sedang diedit.
   * Dipakai oleh: AdminUserModal (prop onClose) dan handleSave setelah berhasil.
   */
  const handleCloseModal = () => {
    setIsModalOpen(false);
    setEditingItem(null);
  };

  // Advanced Filtering
  // useMemo: hasil saringan hanya dihitung ulang bila data / kata kunci / filter berubah.
  // Sebuah user lolos bila: email atau nama mengandung kata kunci (tanpa peduli huruf besar/kecil)
  // DAN role cocok (atau "ALL") DAN tier cocok (atau "ALL").
  const filteredData = useMemo(() => {
    return data.filter((user) => {
      const matchesSearch = 
        user.email.toLowerCase().includes(searchQuery.toLowerCase()) ||
        (user.name && user.name.toLowerCase().includes(searchQuery.toLowerCase()));
      
      const matchesRole = roleFilter === "ALL" || user.role === roleFilter;
      const matchesTier = tierFilter === "ALL" || user.tier === tierFilter;
      
      return matchesSearch && matchesRole && matchesTier;
    });
  }, [data, searchQuery, roleFilter, tierFilter]);

  // Pagination Logic
  // Contoh: halaman 2 → slice(10, 20) = user ke-11 sampai ke-20. Math.ceil membulatkan ke atas.
  const totalPages = Math.ceil(filteredData.length / ITEMS_PER_PAGE);
  const paginatedData = filteredData.slice(
    (currentPage - 1) * ITEMS_PER_PAGE,
    currentPage * ITEMS_PER_PAGE
  );

  return (
    <div className="bg-white dark:bg-slate-900 rounded-[2.5rem] p-8 shadow-sm border border-gray-100 dark:border-slate-800 min-h-[600px] flex flex-col group transition-all duration-300 hover:shadow-md relative overflow-hidden transition-colors">
      
      {/* HEADER & FILTERS */}
      <div className="mb-10">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-6 mb-8">
          <div>
            <h2 className="text-3xl font-black text-gray-900 dark:text-white tracking-tight flex items-center gap-3 transition-colors">
              <div className="w-2 h-8 bg-blue-600 rounded-full" />
              Kelola Pengguna
            </h2>
            <p className="text-sm text-gray-500 dark:text-gray-400 mt-1 font-medium transition-colors">Manajemen hak akses, limitasi, dan monitoring aktivitas user.</p>
          </div>
          
          <button 
            onClick={() => {
              setEditingItem(null);
              setIsModalOpen(true);
            }} 
            className="bg-blue-600 text-white px-8 py-4 rounded-[1.25rem] font-bold hover:bg-blue-700 transition shadow-xl shadow-blue-200 dark:shadow-blue-900/20 flex items-center justify-center gap-3 shrink-0 active:scale-95 transition-all"
          >
            <span className="text-xl">+</span>
            <span>Tambah User</span>
          </button>
        </div>
          
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4 bg-gray-50/50 dark:bg-slate-800/50 p-4 rounded-[2rem] border border-gray-100 dark:border-slate-800 transition-colors">
          <div className="relative md:col-span-2">
            <input 
              type="text" 
              placeholder="Cari nama atau email..." 
              value={searchQuery}
              onChange={(e) => { setSearchQuery(e.target.value); setCurrentPage(1); }}
              className="w-full bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-2xl py-3.5 pl-12 pr-4 text-sm font-bold text-gray-900 dark:text-white focus:ring-4 focus:ring-blue-500/10 outline-none transition shadow-sm transition-colors"
            />
            <div className="absolute inset-y-0 left-4 flex items-center pointer-events-none">
              <img src="/icons/search.svg" alt="Search" className="w-5 h-5 opacity-40 transition-all" />
            </div>
          </div>

          <select 
            value={roleFilter}
            onChange={(e) => { setRoleFilter(e.target.value); setCurrentPage(1); }}
            className="bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-2xl py-3.5 px-4 text-sm font-bold text-gray-900 dark:text-white focus:ring-4 focus:ring-blue-500/10 outline-none shadow-sm cursor-pointer transition-colors"
          >
            <option value="ALL" className="dark:bg-slate-900">Semua Role</option>
            <option value="ADMIN" className="dark:bg-slate-900">Administrator</option>
            <option value="USER" className="dark:bg-slate-900">Regular User</option>
          </select>

          <select 
            value={tierFilter}
            onChange={(e) => { setTierFilter(e.target.value); setCurrentPage(1); }}
            className="bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-2xl py-3.5 px-4 text-sm font-bold text-gray-900 dark:text-white focus:ring-4 focus:ring-blue-500/10 outline-none shadow-sm cursor-pointer transition-colors"
          >
            <option value="ALL" className="dark:bg-slate-900">Semua Tier</option>
            <option value="FREE" className="dark:bg-slate-900">Free Tier</option>
            <option value="PRO" className="dark:bg-slate-900">Pro Member</option>
          </select>
        </div>
      </div>

      {/* PRODUCTION TABLE */}
      <div className="flex-1 overflow-x-auto custom-scrollbar -mx-8 px-8">
        <table className="w-full border-separate border-spacing-y-3">
          <thead className="sticky top-0 z-20 bg-white/80 dark:bg-slate-900/80 backdrop-blur-md transition-colors">
            <tr className="text-left">
              <th className="pb-4 px-6 text-[11px] font-black text-gray-400 dark:text-gray-500 uppercase tracking-widest transition-colors">Identitas Pengguna</th>
              <th className="pb-4 px-4 text-[11px] font-black text-gray-400 dark:text-gray-500 uppercase tracking-widest transition-colors">Role & Tier</th>
              <th className="pb-4 px-4 text-[11px] font-black text-gray-400 dark:text-gray-500 uppercase tracking-widest transition-colors">Limit & Quota</th>
              <th className="pb-4 px-4 text-[11px] font-black text-gray-400 dark:text-gray-500 uppercase tracking-widest text-center transition-colors">Waktu Bergabung</th>
              <th className="pb-4 px-4 text-[11px] font-black text-gray-400 dark:text-gray-500 uppercase tracking-widest text-center transition-colors">Aktivitas Terakhir</th>
              <th className="pb-4 px-6"></th>
            </tr>
          </thead>
          <tbody>
            {isLoading ? (
              <tr>
                <td colSpan="6" className="py-20 text-center">
                   <div className="flex flex-col items-center gap-4">
                      <div className="w-10 h-10 border-4 border-blue-100 dark:border-blue-900/20 border-t-blue-600 rounded-full animate-spin transition-colors" />
                      <p className="text-sm font-bold text-gray-400 dark:text-gray-500 animate-pulse transition-colors">Menghubungkan ke database...</p>
                   </div>
                </td>
              </tr>
            ) : paginatedData.length === 0 ? (
              <tr>
                <td colSpan="6" className="py-20 text-center">
                   <div className="border-2 border-dashed border-gray-100 dark:border-slate-800 rounded-[2rem] p-12 inline-block transition-colors">
                      <p className="text-sm font-bold text-gray-400 dark:text-gray-500 italic transition-colors">Data pengguna tidak ditemukan.</p>
                   </div>
                </td>
              </tr>
            ) : (
              paginatedData.map((item, index) => (
                <AdminUserItem 
                  key={item.id} 
                  index={(currentPage - 1) * ITEMS_PER_PAGE + index} 
                  item={item} 
                  onDelete={() => setUserToDelete(item)} 
                  onEdit={() => handleEdit(item)} 
                />
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* PAGINATION FOOTER */}
      {/* setCurrentPage(prev => ...) memakai nilai halaman sebelumnya; Math.max/Math.min menjaga
          agar tidak kurang dari 1 atau melebihi totalPages. [...Array(totalPages)] = array kosong
          sepanjang totalPages, dipakai untuk membuat tombol nomor halaman. */}
      {!isLoading && filteredData.length > 0 && (
        <div className="mt-8 pt-8 border-t border-gray-50 dark:border-slate-800 flex items-center justify-between transition-colors">
          <p className="text-xs font-bold text-gray-400 dark:text-gray-500 transition-colors">
            Menampilkan <span className="text-gray-900 dark:text-white">{(currentPage - 1) * ITEMS_PER_PAGE + 1}</span> - <span className="text-gray-900 dark:text-white">{Math.min(currentPage * ITEMS_PER_PAGE, filteredData.length)}</span> dari <span className="text-gray-900 dark:text-white">{filteredData.length}</span> Pengguna
          </p>

          <div className="flex items-center gap-2">
            <button 
              onClick={() => setCurrentPage(prev => Math.max(1, prev - 1))}
              disabled={currentPage === 1}
              className="p-2.5 rounded-xl border border-gray-100 dark:border-slate-800 hover:bg-gray-50 dark:hover:bg-slate-800 disabled:opacity-30 disabled:cursor-not-allowed transition-all"
            >
              <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" className="text-gray-400 dark:text-gray-500"><polyline points="15 18 9 12 15 6"></polyline></svg>
            </button>
            
            <div className="flex items-center gap-1">
              {[...Array(totalPages)].map((_, i) => (
                <button
                  key={i}
                  onClick={() => setCurrentPage(i + 1)}
                  className={`w-9 h-9 rounded-xl text-xs font-black transition-all ${
                    currentPage === i + 1 
                      ? "bg-blue-600 text-white shadow-lg shadow-blue-200 dark:shadow-blue-900/20" 
                      : "text-gray-400 dark:text-gray-500 hover:bg-gray-50 dark:hover:bg-slate-800"
                  }`}
                >
                  {i + 1}
                </button>
              ))}
            </div>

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
      
      {/* Popup tambah/edit user, dirender ke <body> lewat createPortal. */}
      {mounted && isModalOpen && createPortal(
        <AdminUserModal onClose={handleCloseModal} onSave={handleSave} initialData={editingItem} />,
        document.body
      )}

      {/* DELETE CONFIRMATION MODAL */}
      {mounted && userToDelete && createPortal(
        <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-slate-900/20 backdrop-blur-md animate-fadeIn p-4 transition-colors">
          <div className="bg-white dark:bg-slate-900 p-10 rounded-[2.5rem] shadow-[0_32px_64px_-12px_rgba(0,0,0,0.3)] w-full max-w-[450px] text-center transform transition-all animate-slideUp border border-gray-100 dark:border-slate-800 transition-colors">
            <div className="w-20 h-20 bg-red-50 dark:bg-red-900/10 rounded-[2rem] flex items-center justify-center mx-auto mb-6 border border-red-100 dark:border-red-900/30 transition-colors">
              <img src="/icons/hapus.svg" alt="Hapus" className="w-10 h-10" />
            </div>
            <h2 className="text-2xl font-black text-gray-900 dark:text-white mb-3 tracking-tight transition-colors">Hapus Pengguna?</h2>
            <p className="text-sm text-gray-500 dark:text-gray-400 mb-10 leading-relaxed font-medium px-4 transition-colors">
              Apakah Anda yakin ingin menghapus akun <br />
              <span className="font-bold text-gray-900 dark:text-white">"{userToDelete.email}"</span>?<br />
              Seluruh riwayat obrolan akan hilang selamanya. Tindakan ini tidak dapat dibatalkan.
            </p>
            <div className="flex gap-4">
              <button 
                onClick={() => setUserToDelete(null)}
                className="flex-1 bg-gray-50 dark:bg-slate-800 text-gray-500 dark:text-gray-400 font-bold py-4 rounded-[1.25rem] hover:bg-gray-100 dark:hover:bg-slate-700 transition active:scale-95 transition-colors"
              >
                Batalkan
              </button>
              <button 
                onClick={executeDelete}
                className="flex-1 bg-red-500 text-white font-bold py-4 rounded-[1.25rem] hover:bg-red-600 transition shadow-xl shadow-red-200 dark:shadow-red-900/20 active:scale-95 transition-all"
              >
                Ya, Hapus Akun
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}