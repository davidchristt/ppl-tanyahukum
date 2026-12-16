// lib/supabase/server.js
// Membuat "klien" Supabase (objek untuk berbicara dengan layanan Supabase) di sisi server.
// Ada 2 jenis: createClient (atas nama user, pakai cookie & anon key) dan
// createAdminClient (kunci service role, punya akses penuh — dipakai untuk upload file ke Storage).
// File ini HANYA boleh dipakai di server, jangan pernah di komponen "use client".

import { createClient as createSupabaseClient } from '@supabase/supabase-js'
import { createServerClient } from '@supabase/ssr'
import { cookies } from 'next/headers'

// ======================
// USER CLIENT (SESSION)
// ======================
/**
 * createClient — Membuat klien Supabase yang bertindak atas nama user (memakai cookie sesi Supabase).
 * Dipakai oleh: app/api/logout/route.js
 * Parameter: (tidak ada) — cookie diambil otomatis dari request lewat next/headers.
 * Alur:
 *  1. Ambil penyimpanan cookie request saat ini.
 *  2. Baca URL Supabase & anon key dari .env; jika kosong → lempar error.
 *  3. Buat klien dengan "jembatan cookie": getAll untuk membaca, setAll untuk menulis cookie.
 * Mengembalikan: Promise berisi klien Supabase.
 * Catatan: anon key memang publik (berawalan NEXT_PUBLIC_), aksesnya dibatasi aturan RLS di Supabase.
 */
export async function createClient() {
  const cookieStore = await cookies()

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
  const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY

  if (!supabaseUrl || !supabaseKey) {
    throw new Error("Supabase URL dan Anon Key belum diset.")
  }

  return createServerClient(
    supabaseUrl,
    supabaseKey,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll()
        },
        setAll(cookiesToSet) {
          // Menulis cookie bisa gagal bila dipanggil dari Server Component (hanya boleh baca), jadi dibungkus try
          try {
            cookiesToSet.forEach(({ name, value, options }) =>
              cookieStore.set(name, value, options)
            )
          } catch {
            // ignore di Server Component
          }
        },
      },
    }
  )
}

// ======================
// ADMIN CLIENT (NO RLS)
// ======================
/**
 * createAdminClient — Membuat klien Supabase berhak penuh (service role) yang melewati aturan RLS.
 * Dipakai oleh: app/api/admin/regulations/upload/route.js (upload PDF regulasi)
 *               dan app/api/profile/upload/route.js (upload foto profil).
 * Parameter: (tidak ada).
 * Alur:
 *  1. Baca URL Supabase & SUPABASE_SERVICE_ROLE_KEY dari .env; jika kosong → lempar error.
 *  2. Buat klien tanpa menyimpan/memperbarui sesi login (karena ini akun "server", bukan user).
 * Mengembalikan: Promise berisi klien Supabase admin.
 * Catatan keamanan: SERVICE_ROLE_KEY sangat rahasia (bisa membaca/menulis semua data).
 *                   Jangan pernah dikirim ke browser atau diberi awalan NEXT_PUBLIC_.
 */
export async function createAdminClient() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY

  if (!supabaseUrl || !serviceRoleKey) {
    throw new Error("Supabase URL atau SERVICE_ROLE_KEY belum diset.")
  }

  return createSupabaseClient(
    supabaseUrl,
    serviceRoleKey,
    {
      auth: {
        autoRefreshToken: false,
        persistSession: false
      }
    }
  )
}