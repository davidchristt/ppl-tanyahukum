import { NextResponse } from "next/server";
import prisma from '@/lib/prisma';
import { requireAdmin, isSafeHttpUrl } from '@/lib/security';

// DELETE: Hapus dokumen berdasarkan ID + catat AuditLog DELETE
export async function DELETE(req, { params }) {
  try {
    const auth = await requireAdmin();
    if (auth.error) return auth.error;

    const { id } = await params;

    await prisma.regulation.delete({
      where: { id },
    });

    await prisma.auditLog.create({
      data: {
        regulationId: id,
        userId: auth.session?.userId || auth.user?.id || "admin",
        action: "DELETE",
      },
    });

    return NextResponse.json({ message: "Dokumen berhasil dihapus" });
  } catch (error) {
    console.error("Error deleting regulation:", error);
    return NextResponse.json(
      { error: "Gagal menghapus dokumen" },
      { status: 500 }
    );
  }
}

// PATCH: Update/Edit dokumen berdasarkan ID + catat AuditLog UPDATE
export async function PATCH(req, { params }) {
  try {
    const auth = await requireAdmin();
    if (auth.error) return auth.error;

    const { id } = await params;
    const body = await req.json();
    const { title, description, fileUrl, category } = body;

    if (fileUrl !== undefined && fileUrl !== null && !isSafeHttpUrl(fileUrl)) {
      return NextResponse.json({ error: "Link file harus berupa URL http/https" }, { status: 400 });
    }

    const updatedRegulation = await prisma.regulation.update({
      where: { id },
      data: {
        title,
        description,
        fileUrl,
        category
      },
    });

    await prisma.auditLog.create({
      data: {
        regulationId: id,
        userId: auth.session?.userId || auth.user?.id || "admin",
        action: "UPDATE",
      },
    });

    return NextResponse.json(updatedRegulation, { status: 200 });
  } catch (error) {
    console.error("Error updating regulation:", error);
    
    if (error.code === 'P2025') {
      return NextResponse.json({ error: "Dokumen tidak ditemukan" }, { status: 404 });
    }
    
    return NextResponse.json(
      { error: "Gagal mengupdate dokumen" },
      { status: 500 }
    );
  }
}