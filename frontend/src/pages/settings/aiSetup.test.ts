import { describe, expect, it } from "vitest";
import { AI_SETUP, foldAt, sortAis } from "./aiSetup";

const ai = (provider_id: string, configured = false) => ({ provider_id, configured });

const ids = (ais: { provider_id: string }[]) => ais.map((a) => a.provider_id);

describe("sortAis", () => {
  it("puts the free AIs first and folds the rest", () => {
    const sorted = sortAis([ai("openai"), ai("gemini"), ai("mistral"), ai("groq")]);
    expect(ids(sorted)).toEqual(["gemini", "groq", "openai", "mistral"]);
    expect(foldAt(sorted)).toBe(2);
  });

  it("puts a connected AI ahead of the free ones", () => {
    const sorted = sortAis([ai("gemini"), ai("openai", true)]);
    expect(ids(sorted)).toEqual(["openai", "gemini"]);
    expect(foldAt(sorted)).toBe(2);
  });
});

describe("AI_SETUP", () => {
  it("only ever writes NAME= or NAME=value lines", () => {
    for (const s of Object.values(AI_SETUP)) for (const line of s.lines) expect(line).toMatch(/^[A-Z_]+=\S*$/);
  });
});
