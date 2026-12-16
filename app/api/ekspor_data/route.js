// Endpoint 1 adalah untuk mengekspor data dari tabel Regulation ke dalam format CSV.
// model Regulation {
//     id          String   @id @default(uuid())
//     title       String
//     description String?
//     fileUrl     String
//     filePath    String?
//     fileName    String?
//     fileSize    Int?
//     isProcessed Boolean  @default(false)
//     category    String?
//     content     String?
//     viewCount   Int      @default(0)
//     isActive    Boolean  @default(true)
//     createdAt   DateTime @default(now())
//     updatedAt   DateTime @updatedAt
  
//     @@index([viewCount(sort: Desc)])
//   }

import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";

const CSV_COLUMNS = [
  "id",
  "title",
  "description",
  "fileUrl",
  "filePath",
  "fileName",
  "fileSize",
  "isProcessed",
  "category",
  "content",
  "viewCount",
  "isActive",
  "createdAt",
  "updatedAt",
];

function escapeCsvValue(value) {
  if (value === null || value === undefined) return "";

  const stringValue =
    value instanceof Date ? value.toISOString() : String(value);

  if ([",", '"', "\n", "\r"].some((character) => stringValue.includes(character))) {
    return `"${stringValue.replaceAll('"', '""')}"`;
  }

  return stringValue;
}

function parseDate(value) {
  if (!value) return null;

  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

export async function GET(request) {
  try {
    const { searchParams } = new URL(request.url);
    const kategori = searchParams.get("category")?.trim();
    const tanggalMulai = parseDate(searchParams.get("tanggalMulai") || searchParams.get("dari"));
    const tanggalAkhir = parseDate(searchParams.get("tanggalAkhir") || searchParams.get("ke"));

    if (
      (searchParams.get("tanggalMulai") || searchParams.get("dari")) &&
      !tanggalMulai
    ) {
      return NextResponse.json(
        { error: "tanggalMulai/dari harus berupa tanggal yang valid" },
        { status: 400 }
      );
    }

    if (
      (searchParams.get("tanggalAkhir") || searchParams.get("ke")) &&
      !tanggalAkhir
    ) {
      return NextResponse.json(
        { error: "tanggalAkhir/ke harus berupa tanggal yang valid" },
        { status: 400 }
      );
    }

    if (tanggalMulai && tanggalAkhir && tanggalMulai > tanggalAkhir) {
      return NextResponse.json(
        { error: "Tanggal awal tidak boleh lebih besar dari tanggal akhir" },
        { status: 400 }
      );
    }

    const where = {};

    if (kategori && kategori.toLowerCase() !== "all") {
      where.category = kategori;
    }

    if (tanggalMulai || tanggalAkhir) {
      where.createdAt = {};
      if (tanggalMulai) where.createdAt.gte = tanggalMulai;
      if (tanggalAkhir) {
        const inclusiveEndDate = new Date(tanggalAkhir);
        if (/^\d{4}-\d{2}-\d{2}$/.test(searchParams.get("tanggalAkhir") || searchParams.get("ke") || "")) {
          inclusiveEndDate.setHours(23, 59, 59, 999);
        }
        where.createdAt.lte = inclusiveEndDate;
      }
    }

    const regulations = await prisma.regulation.findMany({
      where,
      orderBy: { createdAt: "desc" },
    });

    const csvRows = [
      CSV_COLUMNS.join(","),
      ...regulations.map((regulation) =>
        CSV_COLUMNS.map((column) => escapeCsvValue(regulation[column])).join(",")
      ),
    ];

    const csv = `\uFEFF${csvRows.join("\r\n")}`;

    return new NextResponse(csv, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="regulations_${new Date()
          .toISOString()
          .slice(0, 10)}.csv"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    console.error("Gagal mengekspor data Regulation:", error);
    return NextResponse.json(
      { error: "Gagal mengekspor data Regulation" },
      { status: 400 }
    );
  }
}
