// ============================================================
// lib/client/payment.js — fungsi di browser untuk memulai pembayaran langganan.
// Hanya berisi satu fungsi: createCheckout (memanggil /api/payment/checkout).
// ============================================================

/**
 * createCheckout — meminta server membuat transaksi pembayaran baru.
 * Dipakai oleh: components/features/subscription/SubscriptionList.jsx
 * Alur:
 *  1. Kirim POST ke /api/payment/checkout dengan body JSON { userId }.
 *  2. Jika gagal, lempar Error dengan pesan dari server.
 *  3. Jika sukses, kembalikan data { token, redirect_url } (token/link halaman pembayaran).
 *  4. Setiap error dicatat ke console lalu dilempar lagi ke pemanggil.
 */
export async function createCheckout(userId) {
  try {
    const res = await fetch("/api/payment/checkout", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ userId }),
    });

    const data = await res.json();

    if (!res.ok) {
      throw new Error(data.error || "Gagal checkout");
    }

    return data; // { token, redirect_url }

  } catch (err) {
    console.error("Checkout error:", err);
    throw err;
  }
}