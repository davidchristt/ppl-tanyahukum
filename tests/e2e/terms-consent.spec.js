const { test, expect } = require('@playwright/test');
require('dotenv').config({ path: '.env.local' });
require('dotenv').config({ path: '.env' });

// E2E: layar persetujuan S&K + Kebijakan Privasi untuk akun baru (sebelum tur pengenalan).
// Tidak memakai database: sesi memakai akun fiktif, dan /api/profile, daftar chat, serta
// /api/usage diganti data contoh. Tanggal pembuatan akun menentukan akun baru atau lama.
const USER = { id: '00000000-0000-4000-8000-00000000e2e1', name: 'Penguji Baru', email: 'penguji@contoh.com', tier: 'FREE', role: 'USER' };
let token;

test.beforeAll(async () => {
  const { SignJWT } = await import('jose');
  token = await new SignJWT({ userId: USER.id, email: USER.email, tier: USER.tier, role: USER.role })
    .setProtectedHeader({ alg: 'HS256' }).setIssuedAt().setExpirationTime('10m')
    .sign(new TextEncoder().encode(process.env.JWT_SECRET));
});

async function openAs(page, context, baseURL, createdAt) {
  await context.addCookies([{ name: 'token', value: token, url: baseURL }]);
  await page.route('**/api/profile', (r) => r.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({ ...USER, avatarUrl: null, promptLimit: 10, personalContext: null, proExpiresAt: null, createdAt }),
  }));
  await page.route('**/api/chat?*', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ chats: [] }) }));
  await page.route('**/api/usage', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ availability: [], fallbackOrder: [] }) }));
  await page.addInitScript((user) => {
    // Hanya disiapkan sekali: reload di tengah test tidak boleh menghapus persetujuan
    if (!sessionStorage.getItem('e2e_init')) {
      sessionStorage.setItem('e2e_init', '1');
      localStorage.clear();
    }
    localStorage.setItem('user', JSON.stringify(user));
    localStorage.setItem('hide_about_modal', 'true');
  }, USER);
  await page.goto('/chatbot');
}

const consentDialog = (page) => page.getByRole('dialog', { name: /baca dan setujui/i });
const tourPrompt = (page) => page.getByText('Mau lihat tutorial singkat?');

test('akun baru: wajib mencentang S&K dan Kebijakan Privasi sebelum lanjut, lalu tur pengenalan muncul', async ({ page, context, baseURL }) => {
  await openAs(page, context, baseURL, new Date().toISOString());

  const dialog = consentDialog(page);
  await expect(dialog).toBeVisible();
  await expect(tourPrompt(page)).toHaveCount(0); // tur menunggu persetujuan

  // Kedua dokumen bisa dibaca di dalam layar
  await expect(dialog.getByRole('heading', { name: 'Syarat dan Ketentuan Layanan' })).toBeVisible();
  await dialog.getByRole('tab', { name: 'Kebijakan Privasi' }).click();
  await expect(dialog.getByRole('heading', { name: 'Kebijakan Privasi' })).toBeVisible();

  // Tidak bisa ditutup dengan Esc, dan tombol mati sampai kedua kotak dicentang
  await page.keyboard.press('Escape');
  await expect(dialog).toBeVisible();
  const accept = dialog.getByRole('button', { name: 'Setuju & Lanjutkan' });
  await expect(accept).toBeDisabled();
  await dialog.getByLabel(/menyetujui Syarat dan Ketentuan/).check();
  await expect(accept).toBeDisabled();
  await dialog.getByLabel(/menyetujui Kebijakan Privasi/).check();
  await expect(accept).toBeEnabled();

  await accept.click();
  await expect(dialog).toHaveCount(0);
  await expect(tourPrompt(page)).toBeVisible();

  // Persetujuan diingat: setelah dimuat ulang tidak diminta lagi
  await page.reload();
  await expect(tourPrompt(page)).toBeVisible();
  await expect(consentDialog(page)).toHaveCount(0);
});

test('akun lama (dibuat sebelum fitur ini): tidak diminta persetujuan, tur langsung ditawarkan', async ({ page, context, baseURL }) => {
  await openAs(page, context, baseURL, '2026-06-01T00:00:00.000Z');
  await expect(tourPrompt(page)).toBeVisible();
  await expect(consentDialog(page)).toHaveCount(0);
});
