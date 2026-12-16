// ============================================================
// lib/client/profile.js — fungsi di browser untuk urusan profil pengguna:
// ambil & ubah profil, unggah foto (avatar), logout, dan hapus akun.
// Request dikirim ke /api/profile, /api/profile/upload, dan /api/logout.
// ============================================================
import { clearProcessCache } from "./processCache";

// ==============================
// GET PROFILE
// ==============================
/**
 * getProfile — mengambil data profil pengguna yang sedang login.
 * Dipakai oleh: components/layout/AppShell.jsx, components/features/profile/ProfileModal.jsx,
 *  components/features/profile/ProfileForm.jsx, app/(chat)/chatbot/page.js
 * Alur:
 *  1. Kirim GET ke /api/profile dengan credentials: "include" (cookie login ikut dikirim,
 *     sehingga server tahu siapa penggunanya).
 *  2. Jika gagal (mis. belum login), lempar Error; jika sukses, kembalikan data profil dari server.
 */
export async function getProfile() {
  const res = await fetch("/api/profile", {
    method: "GET",
    credentials: "include", // 🔥 WAJIB
  });

  const data = await res.json();

  if (!res.ok) {
    throw new Error(data.error || "Gagal mengambil data profile");
  }

  return data;
}

// ==============================
// UPDATE PROFILE (PATCH)
// ==============================
/**
 * updateProfile — menyimpan perubahan profil (nama, email, password, foto, konteks pribadi).
 * Dipakai oleh: components/features/profile/ProfileCard.jsx, ProfileModal.jsx, ProfileForm.jsx
 * Alur:
 *  1. Kirim PATCH ke /api/profile (dengan cookie login) berisi body JSON
 *     { name, email, currentPassword, newPassword, avatarUrl, personalContext }.
 *     Field yang tidak diisi pemanggil bernilai undefined dan tidak ikut terkirim di JSON.
 *  2. Jika gagal, lempar Error; jika sukses, kembalikan data balasan server.
 */
export async function updateProfile({
  name,
  email,
  currentPassword,
  newPassword,
  avatarUrl,
  personalContext,
}) {
  const res = await fetch("/api/profile", {
    method: "PATCH",
    credentials: "include", // 🔥 WAJIB
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      name,
      email,
      currentPassword,
      newPassword,
      avatarUrl,
      personalContext,
    }),
  });

  const data = await res.json();

  if (!res.ok) {
    throw new Error(data.error || "Gagal update profile");
  }

  return data;
}

// ==============================
// UPLOAD AVATAR
// ==============================
/**
 * uploadAvatar — mengunggah file gambar foto profil ke server.
 * Dipakai oleh: components/features/profile/ProfileCard.jsx, components/admin/profile/AdminProfileCard.jsx
 * Alur:
 *  1. Jika file tidak ada, lempar Error.
 *  2. Bungkus file ke dalam FormData (format khusus untuk kirim file) dengan nama field "file".
 *  3. Kirim POST ke /api/profile/upload (dengan cookie login).
 *  4. Jika gagal, lempar Error dengan pesan dari server; jika sukses, kembalikan data server.
 */
export async function uploadAvatar(file) {
  if (!file) throw new Error("File tidak ditemukan");

  const formData = new FormData();
  // Ensure the key matches backend's formData.get("file")
  // Adding filename explicitly for better compatibility
  formData.append("file", file, file.name);

  const res = await fetch("/api/profile/upload", {
    method: "POST",
    credentials: "include",
    // IMPORTANT: Do NOT set Content-Type header when sending FormData
    body: formData,
  });

  const data = await res.json();

  if (!res.ok) {
    // Surface the actual error from backend (e.g., "Upload gagal.", "Maks 2MB", etc.)
    throw new Error(data.error || `Upload failed with status ${res.status}`);
  }

  return data;
}

// ==============================
// LOGOUT
// ==============================
/**
 * logout — keluar dari akun.
 * Dipakai oleh: components/features/profile/ProfileModal.jsx
 * Alur:
 *  1. Kirim POST ke /api/logout agar server menghapus cookie login (error diabaikan).
 *  2. Hapus data pengguna di localStorage ("user", chat aktif, "conversations") & cache proses.
 *  3. Kirim event "auth-change" agar Header/Sidebar/AppShell tahu pengguna sudah keluar.
 *  4. Pindahkan browser ke halaman /chatbot (memuat ulang halaman).
 */
export async function logout() {
  try {
    await fetch("/api/logout", {
      method: "POST",
      credentials: "include",
    });
  } catch {}

  // 🔥 clear local state
  localStorage.removeItem("user");
  localStorage.removeItem("active_conversation_id");
  localStorage.removeItem("conversations");
  clearProcessCache();

  // 🔥 trigger global update
  window.dispatchEvent(new Event("auth-change"));

  // 🔥 stay di chatbot (no redirect ke login)
  window.location.href = "/chatbot";
}

// ==============================
// DELETE ACCOUNT
// ==============================
/**
 * deleteAccount — menghapus akun pengguna secara permanen.
 * Dipakai oleh: components/features/profile/ProfileModal.jsx
 * Alur:
 *  1. Kirim DELETE ke /api/profile (dengan cookie login).
 *  2. Jika gagal, lempar Error dan berhenti.
 *  3. Jika berhasil, bersihkan localStorage & cache proses (sama seperti logout).
 *  4. Kirim event "auth-change", lalu arahkan browser ke /chatbot.
 * Catatan: "return data" di akhir jarang sempat dipakai karena halaman langsung berpindah.
 */
export async function deleteAccount() {
  const res = await fetch("/api/profile", {
    method: "DELETE",
    credentials: "include",
  });

  const data = await res.json();

  if (!res.ok) {
    throw new Error(data.error || "Gagal menghapus akun");
  }

  // Clear local state after deletion
  localStorage.removeItem("user");
  localStorage.removeItem("active_conversation_id");
  localStorage.removeItem("conversations");
  clearProcessCache();

  // 🔥 trigger global update
  window.dispatchEvent(new Event("auth-change"));

  // 🔥 stay di chatbot (no redirect ke login yang mungkin tidak ada)
  window.location.href = "/chatbot";
  
  return data;
}