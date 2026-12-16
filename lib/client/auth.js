// ============================================================
// lib/client/auth.js — kumpulan fungsi "pemanggil API" untuk urusan akun
// (daftar, login email/password, login Google, lupa & reset password).
// Semua fungsi di sini berjalan di BROWSER dan hanya mengirim request ke
// route API Next.js di folder app/api/auth/... lalu mengembalikan balasannya.
// ============================================================

/**
 * registerUser — mendaftarkan akun baru dengan email & password.
 * Dipakai oleh: components/features/auth/RegisterForm.jsx
 * Alur:
 *  1. Kirim POST ke /api/auth/register dengan body JSON { email, password }.
 *  2. Ubah balasan server menjadi objek JavaScript (res.json()).
 *  3. Jika status HTTP bukan sukses (res.ok false), lempar Error berisi pesan dari server.
 *  4. Jika sukses, kembalikan data balasan server apa adanya.
 * Catatan: tidak memakai credentials: "include", jadi cookie login tidak
 *  ikut diproses di sini (pendaftaran belum otomatis login).
 */
export async function registerUser({ email, password }) {
  const res = await fetch("/api/auth/register", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ email, password }),
  });

  const data = await res.json();

  if (!res.ok) {
    throw new Error(data.error || "Register gagal");
  }

  return data;
}

/**
 * loginUser — login memakai email & password.
 * Dipakai oleh: components/features/auth/LoginForm.jsx
 * Alur:
 *  1. Kirim POST ke /api/auth/login dengan body JSON { email, password }.
 *  2. credentials: "include" membuat browser mau MENYIMPAN cookie login (JWT)
 *     yang dikirim server, sehingga request berikutnya otomatis "sudah login".
 *  3. Jika gagal (res.ok false), lempar Error dengan pesan dari server.
 *  4. Jika sukses, kembalikan data balasan server (isi persisnya ditentukan route API).
 */
export async function loginUser({ email, password }) {
  const res = await fetch("/api/auth/login", {
    method: "POST",
    credentials: "include", // 🔥 penting untuk cookie JWT
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ email, password }),
  });

  const data = await res.json();

  if (!res.ok) {
    throw new Error(data.error || "Login gagal");
  }

  return data;
}

/**
 * loginWithGoogle — login/daftar memakai akun Google.
 * Dipakai oleh: components/features/auth/LoginForm.jsx dan RegisterForm.jsx
 *  (token didapat dari tombol Google yang dipasang lewat useGoogleSignIn).
 * Alur:
 *  1. Kirim POST ke /api/auth/google dengan body JSON { credentialToken }
 *     (credentialToken = "tiket" dari Google yang membuktikan identitas pengguna).
 *  2. credentials: "include" agar cookie login dari server disimpan browser.
 *  3. Jika gagal, lempar Error; jika sukses, kembalikan data balasan server.
 */
export async function loginWithGoogle({ credentialToken }) {
  const res = await fetch("/api/auth/google", {
    method: "POST",
    credentials: "include", // 🔥 penting
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ credentialToken }),
  });

  const data = await res.json();

  if (!res.ok) {
    throw new Error(data.error || "Login Google gagal");
  }

  return data;
}

/**
 * requestPasswordReset — meminta server mengirim email/link reset password.
 * Dipakai oleh: components/features/auth/ForgotPasswordForm.jsx
 * Alur:
 *  1. Kirim POST ke /api/auth/forgot-password dengan body JSON { email }.
 *  2. Jika gagal, lempar Error; jika sukses, kembalikan data balasan server.
 */
export async function requestPasswordReset({ email }) {
  const res = await fetch("/api/auth/forgot-password", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ email }),
  });

  const data = await res.json();

  if (!res.ok) {
    throw new Error(data.error || "Gagal kirim reset");
  }

  return data;
}

/**
 * resetPassword — menyimpan password baru memakai token dari link reset.
 * Dipakai oleh: components/features/auth/ResetPasswordForm.jsx
 * Alur:
 *  1. Kirim POST ke /api/auth/reset-password dengan body JSON { token, newPassword }
 *     (token = kode rahasia dari link di email yang membuktikan permintaan reset sah).
 *  2. Jika gagal (mis. token kedaluwarsa), lempar Error; jika sukses, kembalikan data server.
 */
export async function resetPassword({ token, newPassword }) {
  const res = await fetch("/api/auth/reset-password", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ token, newPassword }),
  });

  const data = await res.json();

  if (!res.ok) {
    throw new Error(data.error || "Gagal reset password");
  }

  return data;
}