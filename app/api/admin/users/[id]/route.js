// =====================================================================
// Endpoint: /api/admin/users/[id]   (khusus ADMIN; contoh: /api/admin/users/<uuid-user>)
// Method  : DELETE (hapus user), PATCH (ubah data user)
// Ringkasan: folder [id] = segmen dinamis Next.js; bagian URL setelah /users/ menjadi
//            params.id, yaitu id (format UUID) baris di tabel User.
// =====================================================================
// app/api/admin/users/[id]
// Hapus user
// Update user

// app/api/users/[id]/route.js
import prisma from '@/lib/prisma';
import { NextResponse } from 'next/server';
import { requireAdmin, SAFE_USER_SELECT, EMAIL_REGEX, validateUserAdminFields, isSafeHttpUrl } from '@/lib/security';

/**
 * [DELETE /api/admin/users/[id]] — menghapus akun seorang user.
 * Dipanggil oleh: components/admin/users/AdminUserList.jsx (fetch(`/api/admin/users/${id}`, { method: "DELETE" })).
 * Input: params.id dari URL (harus berformat UUID).
 * Alur:
 *  1. requireAdmin() → 401/403.
 *  2. id harus UUID valid → 400.
 *  3. Admin tidak boleh menghapus akunnya sendiri → 400.
 *  4. Hapus User; data berelasi onDelete: Cascade (Chat, ChatHistory, PromptUsage, Transaction) ikut terhapus.
 * Balasan: 204 (sukses, tanpa isi); 400 { error }; 404 { error } user tidak ada (P2025);
 *   409 { error } masih ada data terkait yang menghalangi (P2003); 401 / 403 / 500 { error }.
 * Keamanan: dua lapis — middleware.js menolak request ke /api/admin tanpa token JWT ber-role ADMIN,
 *   lalu requireAdmin() (lib/security.js) mengecek ulang role ADMIN langsung dari database
 *   (401 bila belum login, 403 bila bukan admin).
 */
export async function DELETE(request, { params }) {
  try {
    const auth = await requireAdmin();
    if (auth.error) return auth.error;

    const { id } = await params;

    // Pola UUID, mis. 123e4567-e89b-12d3-a456-426614174000 (format id di tabel User)
    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (!id || !uuidRegex.test(id)) {
      return NextResponse.json({ error: "ID tidak valid" }, { status: 400 });
    }

    // Cegah admin menghapus akunnya sendiri (risiko terkunci dari panel admin)
    if (id === auth.user.id) {
      return NextResponse.json({ error: "Tidak bisa menghapus akun Anda sendiri dari panel admin" }, { status: 400 });
    }

    await prisma.user.delete({
      where: { id: id },
    });

    return new NextResponse(null, { status: 204 });
    // return NextResponse.json({ message: "User berhasil dihapus" }, { status: 200 });
  } catch (error) {
    console.error("Delete Error:", error.code);

    if (error.code === 'P2025') {
      return NextResponse.json({ error: "User tidak ditemukan" }, { status: 404 });
    }

    if (error.code === 'P2003') {
      return NextResponse.json(
        { error: "Tidak bisa menghapus user karena masih memiliki data terkait" },
        { status: 409 }
      );
    }

    return NextResponse.json({ error: "Terjadi kesalahan internal" }, { status: 500 });
  }
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Validasi isi PATCH (berurutan) → pesan error, atau null bila valid
/**
 * [helper] patchError — memeriksa data PATCH secara berurutan.
 * Dipanggil oleh: PATCH di file ini.
 * Input: id (dari URL), body (data dari form), adminId (id admin yang sedang login).
 * Alur: id harus UUID → role/tier/promptLimit harus valid (validateUserAdminFields) →
 *   admin tidak boleh menurunkan role dirinya sendiri → avatarUrl (bila ada) harus http/https.
 * Balasan: teks pesan error pertama yang ditemukan, atau null bila semua valid.
 */
function patchError(id, body, adminId) {
  if (!id || !UUID_REGEX.test(id)) return "ID tidak valid";
  const fieldError = validateUserAdminFields(body);
  if (fieldError) return fieldError;
  // Cegah admin menurunkan role akunnya sendiri (risiko tidak ada admin tersisa)
  if (id === adminId && body.role && body.role !== 'ADMIN') return "Tidak bisa menurunkan role akun Anda sendiri";
  // avatarUrl (jika diisi) harus URL http/https
  if (body.avatarUrl && !isSafeHttpUrl(body.avatarUrl)) return "URL Avatar tidak valid";
  return null;
}

// Normalisasi email (jika diubah) agar konsisten dengan register/login → { email } atau { error }
/**
 * [helper] normalizedEmail — merapikan email baru (trim + huruf kecil) dan mengecek formatnya.
 * Dipanggil oleh: PATCH di file ini.
 * Input: raw (body.email; kosong = email tidak diubah).
 * Balasan: {} (tidak diubah), { email } (valid), atau { error: "Format email tidak valid" }.
 */
function normalizedEmail(raw) {
  if (raw === undefined || raw === null || raw === '') return {};
  const email = String(raw).trim().toLowerCase();
  return EMAIL_REGEX.test(email) ? { email } : { error: "Format email tidak valid" };
}

// Tier diubah admin → masa berlaku 30 hari dihapus (PRO dari admin tanpa tanggal berakhir).
// Form admin bisa mengirim tier yang sama saat mengedit nama; itu tidak mengubah masa berlaku.
/**
 * [helper] proExpiryAfterTierChange — menentukan nilai proExpiresAt saat admin mengubah tier.
 * Dipanggil oleh: PATCH di file ini.
 * Input: id user, tier baru dari body.
 * Alur: bila tier tidak dikirim → undefined; bila tier berbeda dari tier di database → null
 *   (masa berlaku dihapus); bila sama → undefined.
 * Balasan: null (kosongkan proExpiresAt) atau undefined (Prisma tidak mengubah kolom tsb.).
 */
async function proExpiryAfterTierChange(id, tier) {
  if (!tier) return undefined;
  const current = await prisma.user.findUnique({ where: { id }, select: { tier: true } });
  return current && current.tier !== tier ? null : undefined;
}

/**
 * [PATCH /api/admin/users/[id]] — admin mengubah data user (role, tier, kuota, email, nama, avatar).
 * Dipanggil oleh: components/admin/users/AdminUserList.jsx (saat mengedit user, method "PATCH"),
 *   components/admin/profile/AdminProfileForm.jsx dan AdminProfileCard.jsx
 *   (fetch(`/api/admin/users/${userData.id}`, { method: "PATCH" }) untuk profil admin sendiri).
 * Input: params.id dari URL; body JSON { role?, tier?, promptLimit?, email?, name?, avatarUrl? }.
 * Alur:
 *  1. requireAdmin() → 401/403.
 *  2. Validasi dengan patchError → 400; rapikan & cek email (normalizedEmail) → 400.
 *  3. Bila tier berubah, kosongkan proExpiresAt (proExpiryAfterTierChange).
 *  4. Update User; field yang undefined tidak diubah oleh Prisma.
 * Balasan: 200 { user (SAFE_USER_SELECT) }; 400 { error }; 404 { error } user tidak ada (P2025);
 *   409 { error } email sudah dipakai (P2002); 401 / 403 / 500 { error }.
 * Keamanan: dua lapis — middleware.js menolak request ke /api/admin tanpa token JWT ber-role ADMIN,
 *   lalu requireAdmin() (lib/security.js) mengecek ulang role ADMIN langsung dari database
 *   (401 bila belum login, 403 bila bukan admin).
 */
export async function PATCH(request, { params }) {
  try {
    const auth = await requireAdmin();
    if (auth.error) return auth.error;

    const { id } = await params;
    const body = await request.json();

    const invalid = patchError(id, body, auth.user.id);
    if (invalid) {
      return NextResponse.json({ error: invalid }, { status: 400 });
    }

    const { email, error: emailError } = normalizedEmail(body.email);
    if (emailError) {
      return NextResponse.json({ error: emailError }, { status: 400 });
    }

    const proExpiresAt = await proExpiryAfterTierChange(id, body.tier);

    // Update data di database
    const updatedUser = await prisma.user.update({
      where: { id: id },
      // Jangan kirim passwordHash/resetToken ke client
      select: SAFE_USER_SELECT,
      data: {
        role: body.role,
        tier: body.tier,
        proExpiresAt,
        promptLimit: body.promptLimit ?? undefined,
        email,
        name: body.name, // PERBAIKAN: Tambahkan ini agar nama bisa diedit!
        avatarUrl: body.avatarUrl,
      },
    });

    return NextResponse.json(updatedUser, { status: 200 });
  } catch (error) {
    if (error.code === 'P2025') {
      return NextResponse.json({ error: "User tidak ditemukan" }, { status: 404 });
    }
    if (error.code === 'P2002') {
      return NextResponse.json({ error: "Email sudah digunakan" }, { status: 409 });
    }
    return NextResponse.json({ error: "Gagal mengupdate user" }, { status: 500 });
  }
}
