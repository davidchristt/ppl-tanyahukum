import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { requireAdmin } from "@/lib/security";

export async function GET() {
  try {
    const auth = await requireAdmin();
    if (auth.error) return auth.error;

    const logs = await prisma.auditLog.findMany({
      orderBy: { createdAt: "desc" },
    });

    return NextResponse.json({ data: logs });
  } catch (error) {
    console.error("Audit Logs GET Error:", error);
    return NextResponse.json(
      { error: "Gagal mengambil riwayat aktivitas" },
      { status: 500 }
    );
  }
}