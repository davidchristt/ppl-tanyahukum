"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";

import AdminSidebar from "@/components/layout/AdminSidebar";
import AdminHeader from "@/components/layout/AdminHeader";
import AppShell from "@/components/layout/AppShell";

export default function AdminRegulationDetailPage() {
  const params = useParams();
  const router = useRouter();
  const [successMessage, setSuccessMessage] = useState("");
  const id = params?.id;

  const [isOpen, setIsOpen] = useState(true);
  const [item, setItem] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isDeleting, setIsDeleting] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!id) return;

    const controller = new AbortController();

    const fetchDetail = async () => {
      setIsLoading(true);
      setError("");
      setItem(null);

      try {
        const response = await fetch(
          `/api/admin/regulations/${encodeURIComponent(id)}`,
          {
            method: "GET",
            credentials: "include",
            signal: controller.signal,
          }
        );

        const result = await response.json().catch(() => ({}));

        if (!response.ok) {
          throw new Error(
            result.error || "Gagal mengambil detail regulasi"
          );
        }

        setItem(result.data);
      } catch (err) {
        if (err.name === "AbortError") return;

        setError(err.message || "Terjadi kesalahan saat mengambil data");
      } finally {
        if (!controller.signal.aborted) {
          setIsLoading(false);
        }
      }
    };

    fetchDetail();

    return () => {
      controller.abort();
    };
  }, [id]);

  const handleDelete = async () => {
    if (!item || isDeleting) return;

    const confirmed = window.confirm(
      `Apakah Anda yakin ingin menghapus dokumen "${item.title}"? Tindakan ini tidak dapat dibatalkan.`
    );

    if (!confirmed) return;

    setIsDeleting(true);
    setError("");

    try {
      const response = await fetch(
        `/api/admin/regulations/${encodeURIComponent(id)}`,
        {
          method: "DELETE",
          credentials: "include",
        }
      );

      const result = await response.json().catch(() => ({}));

      if (!response.ok) {
        throw new Error(result.error || "Gagal menghapus dokumen");
      }

      setSuccessMessage("Dokumen berhasil dihapus.");

      setTimeout(() => {
        router.push("/admin/data");
      }, 2000);
    } catch (err) {
      setError(err.message || "Terjadi kesalahan saat menghapus dokumen");
      setIsDeleting(false);
    }
  };

  // Format ukuran file dari byte menjadi KB atau MB
  const formatFileSize = (bytes) => {
    if (!bytes || bytes === 0) return "—";

    if (bytes < 1024) {
      return `${bytes} B`;
    }

    if (bytes < 1024 * 1024) {
      return `${(bytes / 1024).toFixed(1)} KB`;
    }

    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  };

  const formatDate = (date) => {
    if (!date) return "—";

    return new Date(date).toLocaleDateString("id-ID", {
      day: "numeric",
      month: "long",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  };

  return (
    <AppShell
      isAdmin={true}
      sidebarOpen={isOpen}
      setSidebarOpen={setIsOpen}
      sidebar={<AdminSidebar />}
      header={<AdminHeader />}
    >
      {successMessage && (
        <div className="fixed top-5 right-5 z-[9999]">
          <div className="flex items-center gap-3 rounded-lg bg-green-600 px-5 py-4 text-white shadow-lg">
            <span className="text-xl">✓</span>
            <span className="font-medium">{successMessage}</span>
          </div>
        </div>
      )}
      
      <main className="p-6 md:p-10 max-w-7xl mx-auto">
        {/* Tombol kembali */}
        <button
          type="button"
          onClick={() => router.push("/admin/data")}
          className="mb-6 inline-flex items-center gap-2 text-sm font-bold text-blue-600 hover:text-blue-700 transition"
        >
          <span aria-hidden="true">←</span>
          Kembali ke Pusat Data Hukum
        </button>

        {/* Loading */}
        {isLoading && (
          <div className="bg-white dark:bg-slate-900 rounded-3xl p-10 border border-gray-100 dark:border-slate-800">
            <p className="text-sm font-semibold text-gray-500 dark:text-gray-400">
              Memuat detail regulasi...
            </p>
          </div>
        )}

        {/* Error ketika data gagal dimuat */}
        {!isLoading && error && !item && (
          <div
            role="alert"
            className="bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-900/40 rounded-2xl p-6"
          >
            <h2 className="font-bold text-red-700 dark:text-red-400 mb-2">
              Gagal memuat detail regulasi
            </h2>

            <p className="text-sm text-red-600 dark:text-red-300">
              {error}
            </p>

            <button
              type="button"
              onClick={() => router.push("/admin/data")}
              className="mt-4 px-4 py-2 rounded-xl bg-white dark:bg-slate-800 border border-red-200 dark:border-red-900/40 text-sm font-bold"
            >
              Kembali ke daftar
            </button>
          </div>
        )}

        {/* Detail regulasi */}
        {!isLoading && item && (
          <section className="bg-white dark:bg-slate-900 rounded-3xl p-6 md:p-8 border border-gray-100 dark:border-slate-800 shadow-sm">
            <div className="flex flex-col md:flex-row md:items-start md:justify-between gap-5 mb-8">
              <div>
                <p className="text-xs font-black uppercase tracking-widest text-blue-600 dark:text-blue-400 mb-3">
                  Detail Regulasi
                </p>

                <h1 className="text-2xl md:text-3xl font-black text-gray-900 dark:text-white">
                  {item.title}
                </h1>

                <p className="mt-3 text-sm text-gray-500 dark:text-gray-400">
                  {item.category || "Tanpa kategori"}
                </p>
              </div>

              <button
                type="button"
                onClick={handleDelete}
                disabled={isDeleting}
                className="shrink-0 px-5 py-3 rounded-xl bg-red-600 hover:bg-red-700 text-white text-sm font-bold disabled:opacity-50 disabled:cursor-not-allowed transition"
              >
                {isDeleting ? "Menghapus..." : "Hapus Dokumen"}
              </button>
            </div>

            {/* Error saat proses hapus */}
            {error && (
              <div
                role="alert"
                className="mb-6 p-4 rounded-xl bg-red-50 dark:bg-red-900/20 text-sm text-red-700 dark:text-red-300 border border-red-200 dark:border-red-900/40"
              >
                {error}
              </div>
            )}

            {/* Informasi dokumen */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="p-5 rounded-2xl bg-gray-50 dark:bg-slate-800">
                <p className="text-xs font-bold uppercase tracking-wider text-gray-400 mb-2">
                  Kategori
                </p>
                <p className="text-sm font-semibold text-gray-900 dark:text-white">
                  {item.category || "—"}
                </p>
              </div>

              <div className="p-5 rounded-2xl bg-gray-50 dark:bg-slate-800">
                <p className="text-xs font-bold uppercase tracking-wider text-gray-400 mb-2">
                  Nama File
                </p>
                <p className="text-sm font-semibold text-gray-900 dark:text-white break-all">
                  {item.fileName || "—"}
                </p>
              </div>

              <div className="p-5 rounded-2xl bg-gray-50 dark:bg-slate-800">
                <p className="text-xs font-bold uppercase tracking-wider text-gray-400 mb-2">
                  Ukuran File
                </p>
                <p className="text-sm font-semibold text-gray-900 dark:text-white">
                  {formatFileSize(item.fileSize)}
                </p>
              </div>

              <div className="p-5 rounded-2xl bg-gray-50 dark:bg-slate-800">
                <p className="text-xs font-bold uppercase tracking-wider text-gray-400 mb-2">
                  Jumlah Dilihat
                </p>
                <p className="text-sm font-semibold text-gray-900 dark:text-white">
                  {(item.viewCount || 0).toLocaleString("id-ID")} kali
                </p>
              </div>

              <div className="p-5 rounded-2xl bg-gray-50 dark:bg-slate-800 md:col-span-2">
                <p className="text-xs font-bold uppercase tracking-wider text-gray-400 mb-2">
                  Tanggal Upload
                </p>
                <p className="text-sm font-semibold text-gray-900 dark:text-white">
                  {formatDate(item.createdAt)}
                </p>
              </div>

              <div className="p-5 rounded-2xl bg-gray-50 dark:bg-slate-800 md:col-span-2">
                <p className="text-xs font-bold uppercase tracking-wider text-gray-400 mb-2">
                  Deskripsi
                </p>
                <p className="text-sm leading-relaxed text-gray-700 dark:text-gray-300 whitespace-pre-wrap">
                  {item.description || "Tidak ada deskripsi."}
                </p>
              </div>
            </div>

            {/* Link dokumen */}
            {item.fileUrl && (
              <div className="mt-6">
                <a
                  href={item.fileUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-bold transition"
                >
                  Buka Dokumen
                  <span aria-hidden="true">↗</span>
                </a>
              </div>
            )}
          </section>
        )}
      </main>
    </AppShell>
  );
}
