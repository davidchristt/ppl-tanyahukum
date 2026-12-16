// =====================================================================
// Endpoint: /api/profile
// Method  : GET (lihat profil), PATCH (ubah profil), DELETE (hapus akun)
// Ringkasan: semua operasi untuk akun milik user yang sedang login. Identitas user
//            dibaca dari cookie "token" lalu diperiksa dengan verifyToken (lib/auth-server.js).
// =====================================================================
import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import bcrypt from "bcrypt";
import { verifyToken } from "@/lib/auth-server";
import { EMAIL_REGEX, isSafeHttpUrl } from "@/lib/security";
import { downgradeIfExpired, proExpiryAfterPayment, FREE_PROMPT_LIMIT } from "@/lib/subscription";
// ==========================
// GET PROFILE
// ==========================
/**
 * [GET /api/profile] — mengambil data profil user yang login (nama, email, avatar, paket, dll.).
 * Dipanggil oleh: lib/client/profile.js → getProfile() (dipakai components/layout/AppShell.jsx,
 *   app/(chat)/chatbot/page.js, components/features/profile/ProfileForm.jsx & ProfileModal.jsx),
 *   serta langsung lewat fetch("/api/profile") di components/features/subscription/SubscriptionList.jsx.
 * Input: tidak ada body; token diambil dari cookie "token".
 * Alur:
 *  1. Tidak ada cookie token → 401.
 *  2. verifyToken memeriksa keaslian token (melempar error bila palsu/kedaluwarsa → ditangkap catch → 401).
 *  3. Ambil data User (hanya kolom yang aman ditampilkan, tanpa passwordHash).
 *  4. Bila PRO sudah habis → turunkan ke FREE.
 *  5. "Self-healing": bila ada Transaction berstatus PENDING, tanyakan status langsung ke
 *     Midtrans. Bila ternyata sudah lunas (settlement/capture), tandai SUCCESS dan jadikan user PRO.
 *     Ini cadangan kalau webhook pembayaran gagal/terlambat.
 * Balasan: 200 { id, name, email, avatarUrl, tier, promptLimit, personalContext, proExpiresAt, createdAt };
 *   401 { error: "Unauthorized" } (tanpa token / token tidak valid / error lain); 404 { error } user tidak ada.
 * Keamanan: user hanya bisa melihat profilnya sendiri (id diambil dari token).
 */
export async function GET(request) {
  try {
    const token = request.cookies.get("token")?.value;

    if (!token) {
      return NextResponse.json(
        { error: "Unauthorized" },
        { status: 401 }
      );
    }

    const payload = await verifyToken(token);

    const user = await prisma.user.findUnique({
      where: { id: payload.userId },
      select: {
        id: true,
        name: true,
        email: true,
        avatarUrl: true,
        tier: true,
        promptLimit: true,
        personalContext: true,
        proExpiresAt: true,
        // Penentu layar persetujuan S&K untuk akun baru (TermsConsentGate)
        createdAt: true,
      },
    });

    if (!user) {
      return NextResponse.json(
        { error: "User tidak ditemukan" },
        { status: 404 }
      );
    }

    // PRO 30 hari yang sudah lewat → kembali ke FREE (batas harian default)
    if (await downgradeIfExpired(prisma, user)) {
      user.tier = "FREE";
      user.promptLimit = FREE_PROMPT_LIMIT;
    }

    // ==========================================
    // SELF-HEALING: Cek jika ada transaksi PENDING yang sudah sukses di Midtrans
    // Ini menangani kasus jika Webhook (ngrok) gagal/telat.
    // Termasuk perpanjangan oleh PRO 30 hari yang masih aktif.
    // ==========================================
    if (user.tier === "FREE" || user.proExpiresAt) {
      const pendingTx = await prisma.transaction.findFirst({
        where: { 
          userId: user.id,
          status: "PENDING"
        },
        orderBy: { createdAt: "desc" }
      });

      if (pendingTx) {
        console.log("[SYNC-STATUS] Checking Midtrans status for orderId:", pendingTx.orderId);
        try {
          // Library Midtrans dimuat hanya saat dibutuhkan (dynamic import) agar tidak memperlambat request biasa
          const Midtrans = (await import("midtrans-client")).default;
          // Gunakan CoreApi untuk pengecekan status yang lebih reliabel
          const core = new Midtrans.CoreApi({
            isProduction: process.env.MIDTRANS_IS_PRODUCTION === "true",
            serverKey: (process.env.MIDTRANS_SERVER_KEY || "").trim(),
            clientKey: (process.env.MIDTRANS_CLIENT_KEY || "").trim(),
          });

          const status = await core.transaction.status(pendingTx.orderId);
          console.log("[SYNC-STATUS] Midtrans returned status:", status.transaction_status, "for", pendingTx.orderId);
          
          if (status.transaction_status === "settlement" || status.transaction_status === "capture") {
             console.log(`[SYNC-STATUS] Transaction ${pendingTx.orderId} is SUCCESS in Midtrans. Upgrading user...`);
             
             const proExpiresAt = proExpiryAfterPayment(user);
             // prisma.$transaction: kedua update di bawah harus berhasil bersama; bila satu gagal, keduanya dibatalkan
             await prisma.$transaction([
               prisma.transaction.update({
                 where: { orderId: pendingTx.orderId },
                 data: { status: "SUCCESS" }
               }),
               prisma.user.update({
                 where: { id: user.id },
                 data: { tier: "PRO", promptLimit: 0, proExpiresAt }
               })
             ]);

             // Kembalikan data yang sudah di-update
             user.tier = "PRO";
             user.promptLimit = 0;
             user.proExpiresAt = proExpiresAt;
          }
        } catch (syncError) {
          console.error("[SYNC-STATUS] Error syncing status:", syncError.message);
        }
      }
    }

    return NextResponse.json(user);

  } catch (err) {
    return NextResponse.json(
      { error: "Unauthorized" },
      { status: 401 }
    );
  }
}

// ==========================
// PATCH PROFILE
// ==========================
// Setiap kolom divalidasi oleh fungsinya sendiri dan dicek berurutan (nama → avatar → email →
// password → konteks personal). Hasilnya: data yang diubah, atau { fail } berisi pesan error.
// Helper "fail": membuat objek penanda gagal validasi, mis. fail("Nama terlalu panjang") → { fail: { error, status: 400 } }
const fail = (error, status = 400) => ({ fail: { error, status } });

/**
 * [helper] nameChange — memvalidasi perubahan nama.
 * Dipanggil oleh: collectProfileChanges() di file ini.
 * Input: name dari body. Kosong = tidak diubah.
 * Balasan: {} (tidak ada perubahan), { name } (nama sudah di-trim), atau fail(...) bila > 100 karakter.
 */
function nameChange(name) {
  if (!name) return {};
  if (typeof name !== "string" || name.trim().length > 100) return fail("Nama maksimal 100 karakter");
  return { name: name.trim() };
}

/**
 * [helper] avatarChange — memvalidasi perubahan foto profil (URL).
 * Dipanggil oleh: collectProfileChanges() di file ini.
 * Input: avatarUrl dari body. undefined = tidak diubah; null = hapus foto.
 * Balasan: {}, { avatarUrl }, atau fail("URL Avatar tidak valid") bila bukan URL http/https yang aman.
 */
function avatarChange(avatarUrl) {
  if (avatarUrl === undefined) return {};
  if (avatarUrl !== null && !isSafeHttpUrl(avatarUrl)) return fail("URL Avatar tidak valid");
  return { avatarUrl };
}

/**
 * [helper] emailChange — memvalidasi perubahan email.
 * Dipanggil oleh: collectProfileChanges() di file ini.
 * Input: email baru dari body, currentEmail (email saat ini di database).
 * Alur: rapikan (trim + huruf kecil), cek format dengan EMAIL_REGEX, abaikan bila sama dengan email lama.
 * Balasan: {}, { email }, atau fail("Format email tidak valid").
 */
function emailChange(email, currentEmail) {
  if (!email) return {};
  // Normalisasi sama seperti register/login supaya user tetap bisa login
  const normalizedEmail = typeof email === "string" ? email.trim().toLowerCase() : "";
  if (!EMAIL_REGEX.test(normalizedEmail)) return fail("Format email tidak valid");
  return normalizedEmail !== currentEmail ? { email: normalizedEmail } : {};
}

/**
 * [helper] passwordChange — memvalidasi ganti password lalu membuat hash password baru.
 * Dipanggil oleh: collectProfileChanges() di file ini.
 * Input: currentPassword (password lama), newPassword, passwordHash (hash tersimpan di database).
 * Alur:
 *  1. newPassword kosong → tidak diubah.
 *  2. Password lama wajib diisi; akun Google (tanpa passwordHash) tidak bisa ganti password.
 *  3. bcrypt.compare mencocokkan password lama dengan hash di database → 401 bila salah.
 *  4. Password baru minimal 8 karakter.
 *  5. Buat hash baru dengan bcrypt (password asli tidak pernah disimpan).
 * Balasan: {}, { passwordHash }, atau fail(...) dengan status 400/401.
 */
async function passwordChange(currentPassword, newPassword, passwordHash) {
  if (!newPassword) return {};
  if (!currentPassword) return fail("Password lama wajib diisi");
  // Akun Google tidak punya password lokal
  if (!passwordHash) return fail("Akun ini login dengan Google dan tidak memiliki password.");
  if (!(await bcrypt.compare(currentPassword, passwordHash))) return fail("Password lama salah", 401);
  if (newPassword.length < 8) return fail("Password minimal 8 karakter");
  const salt = await bcrypt.genSalt(10);
  return { passwordHash: await bcrypt.hash(newPassword, salt) };
}

/**
 * [helper] personalContextChange — memvalidasi "konteks personal" (info tambahan untuk AI).
 * Dipanggil oleh: collectProfileChanges() di file ini.
 * Input: personalContext dari body. undefined = tidak diubah; null = dikosongkan.
 * Balasan: {}, { personalContext }, atau fail(...) bila bukan teks / lebih dari 500 karakter.
 */
function personalContextChange(personalContext) {
  if (personalContext === undefined) return {};
  if (personalContext !== null && (typeof personalContext !== "string" || personalContext.length > 500)) {
    return fail("Konteks personal maksimal 500 karakter.");
  }
  return { personalContext };
}

/**
 * [helper] collectProfileChanges — menjalankan semua validasi di atas secara berurutan dan
 *   mengumpulkan kolom yang benar-benar berubah.
 * Dipanggil oleh: PATCH di file ini.
 * Input: body (data dari form), existingUser (data user saat ini dari database).
 * Alur: jalankan nameChange → avatarChange → emailChange → passwordChange → personalContextChange;
 *   berhenti di validasi pertama yang gagal.
 * Balasan: { updateData } berisi kolom yang akan di-update, atau { fail: { error, status } }.
 */
async function collectProfileChanges(body, existingUser) {
  const steps = [
    () => nameChange(body.name),
    () => avatarChange(body.avatarUrl),
    () => emailChange(body.email, existingUser.email),
    () => passwordChange(body.currentPassword, body.newPassword, existingUser.passwordHash),
    () => personalContextChange(body.personalContext),
  ];
  const updateData = {};
  for (const step of steps) {
    const result = await step();
    if (result.fail) return result;
    Object.assign(updateData, result);
  }
  return { updateData };
}

/**
 * [PATCH /api/profile] — mengubah data profil user yang login (nama, avatar, email, password, konteks personal).
 * Dipanggil oleh: lib/client/profile.js → updateProfile() (dipakai
 *   components/features/profile/ProfileCard.jsx, ProfileForm.jsx, dan ProfileModal.jsx).
 * Input (body JSON, semua opsional): { name, email, currentPassword, newPassword, avatarUrl, personalContext }
 * Alur:
 *  1. Tidak ada cookie token → 401; verifyToken memeriksa token (gagal → catch → 401).
 *  2. Ambil data user saat ini → 404 bila tidak ada.
 *  3. Validasi & kumpulkan perubahan (collectProfileChanges) → 400/401 bila gagal.
 *  4. Tidak ada kolom yang berubah → 400.
 *  5. Simpan perubahan ke tabel User.
 * Balasan: 200 { message, user: { id, name, email, avatarUrl } }; 400 / 401 / 404 { error };
 *   409 { error: "Email sudah digunakan" } bila email bentrok dengan akun lain.
 * Keamanan: ganti password wajib menyertakan password lama yang benar; id user dari token.
 */
export async function PATCH(request) {
  try {
    const token = request.cookies.get("token")?.value;

    if (!token) {
      return NextResponse.json(
        { error: "Unauthorized" },
        { status: 401 }
      );
    }

    const payload = await verifyToken(token);

    const body = await request.json();
    const { name, email, currentPassword, newPassword, avatarUrl, personalContext } = body;

    const existingUser = await prisma.user.findUnique({
      where: { id: payload.userId },
    });

    if (!existingUser) {
      return NextResponse.json(
        { error: "User tidak ditemukan" },
        { status: 404 }
      );
    }

    const changes = await collectProfileChanges({ name, email, currentPassword, newPassword, avatarUrl, personalContext }, existingUser);
    if (changes.fail) {
      return NextResponse.json({ error: changes.fail.error }, { status: changes.fail.status });
    }

    if (Object.keys(changes.updateData).length === 0) {
      return NextResponse.json(
        { error: "Tidak ada perubahan data" },
        { status: 400 }
      );
    }

    const updatedUser = await prisma.user.update({
      where: { id: payload.userId },
      data: changes.updateData,
      select: {
        id: true,
        name: true,
        email: true,
        avatarUrl: true,
      },
    });

    return NextResponse.json({
      message: "Profil berhasil diperbarui",
      user: updatedUser,
    });

  } catch (err) {
    // P2002 = kode error Prisma untuk "nilai unik sudah ada" (kolom email bertanda @unique)
    // Email sudah dipakai akun lain (unique constraint)
    if (err?.code === "P2002") {
      return NextResponse.json(
        { error: "Email sudah digunakan" },
        { status: 409 }
      );
    }
    return NextResponse.json(
      { error: "Unauthorized" },
      { status: 401 }
    );
  }
}

// ==========================
// DELETE ACCOUNT
// ==========================
/**
 * [DELETE /api/profile] — menghapus akun user yang login secara permanen.
 * Dipanggil oleh: lib/client/profile.js → deleteAccount() (dipakai components/features/profile/ProfileModal.jsx).
 * Input: tidak ada body; token dari cookie "token".
 * Alur:
 *  1. Tidak ada cookie token → 401.
 *  2. verifyToken memeriksa token (gagal → catch → 500).
 *  3. Hapus baris User; data yang berelasi onDelete: Cascade (Chat, ChatHistory, PromptUsage,
 *     Transaction) ikut terhapus otomatis.
 *  4. Hapus cookie "token" dengan menimpanya memakai tanggal kedaluwarsa 1970.
 * Balasan: 200 { message: "Akun berhasil dihapus selamanya" }; 401 { error }; 500 { error }.
 * Keamanan: hanya bisa menghapus akun sendiri (id dari token).
 */
export async function DELETE(request) {
  try {
    const token = request.cookies.get("token")?.value;

    if (!token) {
      return NextResponse.json(
        { error: "Unauthorized" },
        { status: 401 }
      );
    }

    const payload = await verifyToken(token);

    // 1. Hapus dari database (Prisma Cascade handle chats, histories, transactions)
    await prisma.user.delete({
      where: { id: payload.userId },
    });

    // 2. Clear cookie
    const response = NextResponse.json({
      message: "Akun berhasil dihapus selamanya",
    });

    response.cookies.set("token", "", {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      expires: new Date(0),
      path: "/",
    });

    return response;

  } catch (err) {
    console.error("[DELETE_ACCOUNT_ERROR]:", err);
    return NextResponse.json(
      { error: "Gagal menghapus akun. Silakan coba lagi nanti." },
      { status: 500 }
    );
  }
}