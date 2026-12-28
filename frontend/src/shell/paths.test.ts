import { describe, expect, it } from "vitest";
import { brandPath, isStudio, moduleOf, pageOf } from "./paths";

describe("addresses inside a business", () => {
  it("escapes keys and sub-pages", () => {
    expect(brandPath("a b")).toBe("/brands/a%20b");
    expect(brandPath("a", "answers", "x/1")).toBe("/brands/a/answers/x%2F1");
  });

  it("knows the page and its module", () => {
    expect(pageOf("/app")).toBeNull();
    expect(pageOf("/brands/a")).toBe("");
    expect(moduleOf("/brands/a/")).toBe("hub");
    expect(moduleOf("/brands/a/answers/obs-1")).toBe("analysis");
    expect(moduleOf("/brands/a/sources")).toBe("rivals");
    expect(moduleOf("/brands/a/website")).toBe("fixes");
    expect(moduleOf("/brands/a/check")).toBeNull();
    expect(moduleOf("/settings")).toBeNull();
  });

  it("spots Campaign Studio, old address included", () => {
    expect(isStudio("/brands/a/fixes/cmp-1")).toBe(true);
    expect(isStudio("/brands/a/recommendations/cmp-1")).toBe(true);
    expect(isStudio("/brands/a/fixes")).toBe(false);
  });
});
