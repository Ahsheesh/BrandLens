import { expect, test as base } from "@playwright/test";

/** A page that can't change anything: every request to the API that isn't a read is dropped. */
export const test = base.extend<{ errors: string[] }>({
  page: async ({ page }, provide) => {
    await page.route("**/api/**", (route) => (route.request().method() === "GET" ? route.continue() : route.abort()));
    await provide(page);
  },
  errors: async ({ page }, provide) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
    await provide(errors);
  },
});

export { expect };

export const BRAND = process.env.E2E_BRAND ?? "gajanan_vada_pav";
