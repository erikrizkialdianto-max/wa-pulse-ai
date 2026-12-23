import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

/**
 * E2E alur kritis WA-Pulse — login HANYA via QR (password admin dihapus).
 * 1) Gerbang QR tampil bila sesi belum terhubung.
 * 2) Sesi QR terhubung membuka dashboard langsung tanpa login manual.
 * 3) Halaman AI Summarizer, KPI, dan Live Logs dapat dibuka dari sesi QR.
 *
 * Syarat: baseURL server berjalan. Test dashboard dilewati bila sesi QR
 * tidak terhubung (mis. CI tanpa kredensial WA) — gerbang QR yang teruji
 * pada skenario 1.
 */

async function requireQrConnected(request: APIRequestContext) {
  const status = await request.get("/api/whatsapp/qr-status").then((r) => r.json()).catch(() => null);
  test.skip(status?.state !== "connected", "Sesi QR tidak terhubung di lingkungan pengujian ini");
}

async function gotoViaQrSession(page: Page, path: string) {
  // domcontentloaded (bukan load): navigasi pertama pasca-restart dev
  // bisa terpotong HMR saat compile; assertion sesudahnya yang menunggu
  // elemen, bukan event load.
  await page.goto(path, { waitUntil: "domcontentloaded" });
  await page.waitForLoadState("domcontentloaded");
}

test("gerbang login utama menampilkan QR WhatsApp", async ({ page, request }) => {
  const status = await request.get("/api/whatsapp/qr-status").then((r) => r.json()).catch(() => null);
  test.skip(status?.state === "connected", "Sesi QR sudah terhubung — gerbang langsung membuka dashboard");
  await page.goto("/login");
  await expect(page.getByRole("heading", { name: /Hubungkan WhatsApp/i })).toBeVisible();
  await expect(page.getByAltText("QR pairing WhatsApp")).toBeVisible();
});

test("sesi QR terhubung masuk dashboard langsung dengan kartu KPI", async ({ page, request }) => {
  await requireQrConnected(request);
  await gotoViaQrSession(page, "/overview");
  await expect(page.getByRole("heading", { name: "OVERVIEW" })).toBeVisible();
  await expect(page.getByText("ACTIVE SESSIONS")).toBeVisible();
  await expect(page.getByText("WEBHOOK DELIVERY RATE")).toBeVisible();
});

test("endpoint login password sudah dinonaktifkan", async ({ request }) => {
  const res = await request.post("/api/auth/login", { data: { username: "admin", password: "apa-saja" } });
  expect(res.status()).toBe(410);
});

test("AI Summarizer menampilkan panel pilih grup dan pemilih sesi", async ({ page, request }) => {
  await requireQrConnected(request);
  await gotoViaQrSession(page, "/summarizer");
  await expect(page.getByText("Pilih Grup yang Akan Dirangkum")).toBeVisible();
  await expect(page.locator("#picker-session")).toBeVisible();
  await expect(page.locator("#manual-time")).toBeVisible();
});

test("halaman KPI CakraHR tampil dengan filter periode", async ({ page, request }) => {
  await requireQrConnected(request);
  await gotoViaQrSession(page, "/kpi");
  await expect(page.getByRole("heading", { name: "KPI CAKRAHR" })).toBeVisible();
  await expect(page.locator('select[aria-label="Filter periode"]')).toBeVisible();
  await expect(page.locator('select[aria-label="Filter perusahaan"]')).toBeVisible();
  await expect(page.getByText("Total Karyawan")).toBeVisible();
});

test("widget chat AI dapat dibuka dari dashboard", async ({ page, request }) => {
  await requireQrConnected(request);
  await gotoViaQrSession(page, "/overview");
  await page.getByRole("button", { name: /chat ai/i }).click();
  await expect(page.getByText("Asisten AI WA-Pulse")).toBeVisible();
  await expect(page.getByLabel("Pesan untuk asisten AI")).toBeVisible();
});

test("Live Logs memiliki filter per grup", async ({ page, request }) => {
  await requireQrConnected(request);
  await gotoViaQrSession(page, "/logs");
  await expect(page.locator('select[aria-label="Filter grup"]')).toBeVisible();
  await expect(page.locator('select[aria-label="Filter grup"] option').first()).toHaveText("Semua Grup");
  await page.getByRole("button", { name: "Video", exact: true }).click();
  await expect(page.locator("span:text-is(\"VIDEO\")").first()).toBeVisible();
  await expect(page.locator("video").first()).toBeVisible();
  await page.getByRole("button", { name: "Audio", exact: true }).click();
  await expect(page.locator("span:text-is(\"AUDIO\")").first()).toBeVisible();
  await expect(page.locator("audio").first()).toBeVisible();
});

test("logout dari dashboard bersih tanpa console/page error", async ({ page, request }) => {
  await requireQrConnected(request);
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  page.on("console", (msg) => {
    if (msg.type() === "error") consoleErrors.push(msg.text());
  });
  page.on("pageerror", (err) => pageErrors.push(String(err)));
  await gotoViaQrSession(page, "/overview");
  await expect(page.getByRole("heading", { name: "OVERVIEW" })).toBeVisible();
  consoleErrors.length = 0;
  pageErrors.length = 0;
  await page.getByRole("button", { name: "Profil admin" }).click();
  await page.getByRole("button", { name: /keluar/i }).click();
  // Logout dashboard ikut memutus tautan WhatsApp: perangkat tertaut
  // keluar, gerbang QR tampil di /login (tidak otomatis masuk lagi).
  await expect(page).toHaveURL(/\/login/);
  await expect(page.getByRole("heading", { name: /Hubungkan WhatsApp/i })).toBeVisible();
  await page.waitForTimeout(3000);
  await expect(page.getByRole("heading", { name: /Hubungkan WhatsApp/i })).toBeVisible();
  expect(pageErrors, "pageerror selama logout").toEqual([]);
  expect(consoleErrors, "console error selama logout").toEqual([]);
});
