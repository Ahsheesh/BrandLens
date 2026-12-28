// What the screens promise to do.
import { BRAND, expect, test } from "./fixtures.ts";

const brand = `/brands/${BRAND}`;

test("the hub draws the ring and leads to each of its four parts", async ({ page, errors }) => {
  await page.goto(brand);
  await expect(page.locator(".dial").first()).toBeVisible();
  for (const part of ["details", "analysis", "rivals", "fixes"]) await expect(page.locator(`a[href="${brand}/${part}"]`).first()).toBeAttached();
  expect(errors).toEqual([]);
});

test("the answer being read is in the address bar", async ({ page }) => {
  await page.goto(`${brand}/answers`);
  await page.getByRole("button", { name: "Next answer" }).click();
  await expect(page).toHaveURL(/\/answers\?at=/);
});

test("dragging back through the checks is in the address bar", async ({ page }) => {
  await page.goto(`${brand}/analysis`);
  const slider = page.getByRole("slider", { name: "Which check to show" });
  await slider.focus();
  await page.keyboard.press("ArrowLeft");
  await expect(page).toHaveURL(/\/analysis\?check=/);
});

test("old links still work", async ({ page }) => {
  await page.goto(`${brand}/results`);
  await expect(page).toHaveURL(new RegExp(`${brand}/analysis`));
  await page.goto(`${brand}/settings`);
  await expect(page).toHaveURL(new RegExp(`${brand}/details`));
});

test("a typed business name goes straight into setup", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("textbox", { name: "Your business name" }).first().fill("Harbour Bakery");
  await page.getByRole("button", { name: "See who AI names" }).first().click();
  await expect(page).toHaveURL(/\/setup\?name=Harbour(%20|\+)Bakery/);
  // The name is taken, so setup opens on the next question; the first one still holds it.
  await page.getByRole("button", { name: "Back", exact: true }).first().click();
  await expect(page.getByRole("textbox").first()).toHaveValue("Harbour Bakery");
});

test("the front page can be read and used without 3D", async ({ page, errors }) => {
  await page.goto("/?3d=off");
  await expect(page.locator(".land-canvas")).toHaveCount(0);
  await page.getByRole("button", { name: "Next question" }).click();
  await expect(page.getByText("Question 2 of 17")).toBeVisible();
  await page.locator("#again").scrollIntoViewIfNeeded();
  await page.getByRole("button", { name: "Show check 3" }).click();
  await expect(page.getByText("Check 3 of 5")).toBeVisible();
  expect(errors).toEqual([]);
});

test("the 3D ring arrives behind the words", async ({ page, errors }) => {
  await page.goto("/?3d=on");
  await expect(page.locator('.land-canvas[data-on="true"]')).toBeAttached({ timeout: 20_000 });
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  expect(errors).toEqual([]);
});
