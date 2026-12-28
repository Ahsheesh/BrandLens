// Tests read every language straight away (vitest.config.ts `setupFiles`); the app loads one on demand.
import { loadLanguage } from ".";

await Promise.all([loadLanguage("hi"), loadLanguage("mr")]);
