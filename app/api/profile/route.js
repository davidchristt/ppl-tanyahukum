import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import bcrypt from "bcrypt";
import { verifyToken } from "@/lib/auth-server";
import { EMAIL_REGEX, isSafeHttpUrl } from "@/lib/security";
import { downgradeIfExpired, proExpiryAfterPayment, FREE_PROMPT_LIMIT } from "@/lib/subscription";
// ==========================
// GET PROFILE
// ==========================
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
const fail = (error, status = 400) => ({ fail: { error, status } });

function nameChange(name) {
  if (!name) return {};
  if (typeof name !== "string" || name.trim().length > 100) return fail("Nama maksimal 100 karakter");
  return { name: name.trim() };
}

function avatarChange(avatarUrl) {
  if (avatarUrl === undefined) return {};
  if (avatarUrl !== null && !isSafeHttpUrl(avatarUrl)) return fail("URL Avatar tidak valid");
  return { avatarUrl };
}

function emailChange(email, currentEmail) {
  if (!email) return {};
  // Normalisasi sama seperti register/login supaya user tetap bisa login
  const normalizedEmail = typeof email === "string" ? email.trim().toLowerCase() : "";
  if (!EMAIL_REGEX.test(normalizedEmail)) return fail("Format email tidak valid");
  return normalizedEmail !== currentEmail ? { email: normalizedEmail } : {};
}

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

function personalContextChange(personalContext) {
  if (personalContext === undefined) return {};
  if (personalContext !== null && (typeof personalContext !== "string" || personalContext.length > 500)) {
    return fail("Konteks personal maksimal 500 karakter.");
  }
  return { personalContext };
}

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