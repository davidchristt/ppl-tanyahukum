// Agar Next.js tidak membuka terlalu banyak koneksi database saat development
// Maksudnya adalah:
// Mencegah   ====  Hot Reload  ====
// Menghilangkan  ====  Koneksi ke database yang menumpuk  ====
// Menghindari  ====  Database Error akibat kebanyakan koneksi  ====

//
// RINGKASAN FILE: membuat SATU objek `prisma` (penghubung ke database) yang dipakai
// bersama oleh semua route API dan file lib/. Selalu import dari "@/lib/prisma",
// jangan membuat `new PrismaClient()` sendiri.

import { PrismaClient } from '@prisma/client';

// `global` = objek bawaan Node.js yang tetap hidup walau file ini dimuat ulang saat hot reload.
const globalForPrisma = global;

// Pakai PrismaClient yang sudah tersimpan di global bila ada; kalau belum, buat baru.
export const prisma = globalForPrisma.prisma || new PrismaClient();

// Hanya di development: simpan ke global supaya hot reload berikutnya memakai koneksi yang sama.
if (process.env.NODE_ENV !== 'production') globalForPrisma.prisma = prisma;

export default prisma;