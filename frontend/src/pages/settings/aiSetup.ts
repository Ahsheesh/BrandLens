// How to connect each AI. The names are the ones .env.example and collection/registry.py read; keys
// go in that file only, never into the browser. No I/O.

export interface AiSetup {
  /** Lines to paste into .env.local; a line ending in "=" still needs the owner's value. */
  lines: string[];
  /** Where the key comes from. Absent for a server the owner runs themselves. */
  url?: string;
  place?: string;
}

/** Free and quickest to get: shown first. */
export const FREE_FIRST = ["gemini", "groq"];

export const AI_SETUP: Record<string, AiSetup> = {
  gemini: { lines: ["GEMINI_API_KEY="], url: "https://aistudio.google.com/apikey", place: "Google AI Studio" },
  groq: { lines: ["GROQ_API_KEY="], url: "https://console.groq.com/keys", place: "Groq Console" },
  qwen: { lines: ["GROQ_API_KEY=", "QWEN_MODEL=qwen/qwen3.8-27b"], url: "https://console.groq.com/keys", place: "Groq Console" },
  openrouter: { lines: ["OPENROUTER_API_KEY="], url: "https://openrouter.ai/keys", place: "OpenRouter" },
  github: { lines: ["GITHUB_MODELS_TOKEN="], url: "https://github.com/settings/tokens", place: "GitHub" },
  cloudflare: {
    lines: ["CLOUDFLARE_ACCOUNT_ID=", "CLOUDFLARE_API_TOKEN="],
    url: "https://dash.cloudflare.com/profile/api-tokens",
    place: "Cloudflare",
  },
  openai: { lines: ["OPENAI_API_KEY="], url: "https://platform.openai.com/api-keys", place: "OpenAI" },
  anthropic: { lines: ["ANTHROPIC_API_KEY="], url: "https://console.anthropic.com/settings/keys", place: "Anthropic Console" },
  mistral: { lines: ["MISTRAL_API_KEY="], url: "https://console.mistral.ai/api-keys", place: "Mistral" },
  ollama: { lines: ["OLLAMA_BASE_URL=http://localhost:11434"] },
  custom: { lines: ["CUSTOM_LLM_BASE_URL=", "CUSTOM_LLM_MODEL="] },
};

type Ai = { provider_id: string; configured: boolean };
const rank = (a: Ai) => (a.configured ? 0 : FREE_FIRST.includes(a.provider_id) ? 1 : 2);

/** Connected ones first, then the free ones that take a minute. */
export const sortAis = <T extends Ai>(ais: readonly T[]): T[] => [...ais].sort((a, b) => rank(a) - rank(b));

/** How many of the sorted ones are shown straight away; the rest are folded. */
export const foldAt = (sorted: readonly Ai[]): number => sorted.filter((a) => rank(a) < 2).length;
