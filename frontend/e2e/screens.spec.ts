// Every screen: no accessibility violations (WCAG 2.2 AA, as far as a machine can tell), no errors,
// and nothing wider than the window.
import AxeBuilder from "@axe-core/playwright";
import { BRAND, expect, test } from "./fixtures.ts";

const brand = `/brands/${BRAND}`;
const SCREENS = [
  "/",
  "/app",
  "/setup",
  "/settings",
  brand,
  `${brand}/details`,
  `${brand}/analysis`,
  `${brand}/answers`,
  `${brand}/languages`,
  `${brand}/rivals`,
  `${brand}/sources`,
  `${brand}/fixes`,
  `${brand}/website`,
  `${brand}/experiments`,
  `${brand}/check`,
  `${brand}/story`,
  "/nowhere",
];

for (const path of SCREENS)
  test(`${path} is readable, quiet and fits`, async ({ page, errors }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto(path);
    await page.waitForLoadState("networkidle");
    await expect(page.locator("#main")).toBeVisible();

    const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
    expect(violations.map((v) => `${v.id}: ${v.help} (${v.nodes.slice(0, 3).map((n) => n.target.join(" ")).join(" | ")})`)).toEqual([]);

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(1);
    expect(errors).toEqual([]);
  });
