// The landing page shows only fixed, made-up content, so it is compared picture for picture. Motion and the
// 3D ring are off, so the same code always draws the same pixels.
import { expect, test } from "./fixtures.ts";

test("landing looks as it did", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/?3d=off");
  await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  await page.waitForLoadState("networkidle");
  await expect(page).toHaveScreenshot("landing.png");
});
