import { expect, test } from "@playwright/test";

/**
 * E2E Fase 4 — alur kritis WA-Pulse:
 * 1) Gerbang login default adalah QR (bukan form password).
 * 2) Login password alternatif membawa ke dashboard dengan 4 kartu KPI.
 * 3) Halaman AI Summarizer menampilkan panel pemilih grup + sesi.
 * 4) Live Logs memiliki filter per grup.
 *
 * Syarat: baseURL server berjalan; ADMIN_PASSWORD tersedia dari env
 * (lokal: .env via playwright.config dotenv; CI: env workflow).
 */

const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "";

test("gerbang login utama menampilkan QR WhatsApp", async ({ page, request }) => {
  const status = await request.get("/api/whatsapp/qr-status").then((r) => r.json()).catch(() => null);
  test.skip(status?.state === "connected", "Sesi QR sudah terhubung — gerbang langsung membuka dashboard");
  await page.goto("/login");
  await expect(page.getByRole("heading", { name: /Hubungkan WhatsApp/i })).toBeVisible();
  await expect(page.getByAltText("QR pairing WhatsApp")).toBeVisible();
});

test("login password alternatif masuk dashboard dengan kartu KPI", async ({ page }) => {
  test.skip(!ADMIN_PASSWORD, "ADMIN_PASSWORD tidak tersedia di env pengujian");
  await page.goto("/login?password=1");
  await page.fill("#username", process.env.ADMIN_USER || "admin");
  await page.fill("#password", ADMIN_PASSWORD);
  await page.click('button[type="submit"]');
  await expect(page).toHaveURL(/\/overview/);
  await expect(page.getByRole("heading", { name: "OVERVIEW" })).toBeVisible();
  await expect(page.getByText("ACTIVE SESSIONS")).toBeVisible();
  await expect(page.getByText("WEBHOOK DELIVERY RATE")).toBeVisible();
});

test("AI Summarizer menampilkan panel pilih grup dan pemilih sesi", async ({ page }) => {
  test.skip(!ADMIN_PASSWORD, "ADMIN_PASSWORD tidak tersedia di env pengujian");
  await page.goto("/login?password=1");
  await page.fill("#username", process.env.ADMIN_USER || "admin");
  await page.fill("#password", ADMIN_PASSWORD);
  await page.click('button[type="submit"]');
  await page.goto("/summarizer");
  await expect(page.getByText("Pilih Grup yang Akan Dirangkum")).toBeVisible();
  await expect(page.locator("#picker-session")).toBeVisible();
  await expect(page.locator("#manual-time")).toBeVisible();
});

test("halaman KPI CakraHR tampil dengan filter periode", async ({ page }) => {
  test.skip(!ADMIN_PASSWORD, "ADMIN_PASSWORD tidak tersedia di env pengujian");
  await page.goto("/login?password=1");
  await page.fill("#username", process.env.ADMIN_USER || "admin");
  await page.fill("#password", ADMIN_PASSWORD);
  await page.click('button[type="submit"]');
  await page.goto("/kpi");
  await expect(page.getByRole("heading", { name: "KPI CAKRAHR" })).toBeVisible();
  await expect(page.locator('select[aria-label="Filter periode"]')).toBeVisible();
  await expect(page.locator('select[aria-label="Filter perusahaan"]')).toBeVisible();
  await expect(page.getByText("Total Karyawan")).toBeVisible();
});

test("Live Logs memiliki filter per grup", async ({ page }) => {
  test.skip(!ADMIN_PASSWORD, "ADMIN_PASSWORD tidak tersedia di env pengujian");
  await page.goto("/login?password=1");
  await page.fill("#username", process.env.ADMIN_USER || "admin");
  await page.fill("#password", ADMIN_PASSWORD);
  await page.click('button[type="submit"]');
  await page.goto("/logs");
  await expect(page.locator('select[aria-label="Filter grup"]')).toBeVisible();
  await expect(page.locator('select[aria-label="Filter grup"] option').first()).toHaveText("Semua Grup");
});
