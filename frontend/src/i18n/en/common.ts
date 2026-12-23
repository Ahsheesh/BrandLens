// English strings shared across the app (header, nav, footer, generic words).
// Keys are flat; they are addressed as `common.<key>`, e.g. t("common.nav.providers").
// Plural pairs use the `_one` / `_other` suffixes and are read with t.n("common.count.questions", n).
// Voice: clear, professional, product-report tone. No exclamation marks, no chatty asides.
export const common = {
  "app.name": "BrandVisibility",
  // Slogan under the name in the header.
  "app.tagline": "Visibility intelligence for AI search",
  "app.home": "BrandVisibility home page",
  "app.skipToContent": "Skip to main content",

  // Logo on the landing page: opens the app.
  "nav.app": "Open the BrandVisibility app",
  "nav.providers": "Connections",
  // Same button while the Connections page is open: it takes you back.
  "nav.providersClose": "Close connections",
  // Floating landing-page button: scrolls one viewport down, or (near the bottom) back to top.
  "nav.scrollDown": "Scroll to next section",
  "nav.scrollTop": "Scroll to top",

  "lang.label": "Language",
  // {lang} = current language, {next} = the one a click switches to (each in its own script).
  "lang.button": "Language: {lang}. Switch to {next}",
  // Confirmation after switching; shown in the new language.
  "lang.changed": "Language set to {lang}",

  "theme.light": "Light",
  "theme.dark": "Dark",
  "theme.toLight": "Switch to light theme",
  "theme.toDark": "Switch to dark theme",
  "theme.current": "Theme: {theme}",

  "details.label": "Analytical view",
  "details.hint": "Show the scores, ranges and tables behind each result",
  // Confirmations after the header switch is pressed.
  "details.on": "Analytical view on",
  "details.off": "Analytical view off",
  // Small label in the header while detailed metrics are on.
  "details.analyst": "Analytical view",

  "footer.text": "Measures how often AI assistants recommend your brand in response to real customer questions.",

  "notFound.title": "Page not found",
  "notFound.body": "The page you requested does not exist or has been moved.",
  "notFound.back": "Return to overview",

  "errorBoundary.title": "Something went wrong",
  "errorBoundary.body": "This page ran into an unexpected error. Reloading usually fixes it.",
  "errorBoundary.reload": "Reload page",
  "errorBoundary.goToDashboard": "Go to dashboard",

  "loading": "Loading…",
  "error.network": "Unable to reach the server. Confirm it is running and try again.",
  "retry": "Retry",
  "save": "Save",
  "saving": "Saving…",
  "cancel": "Cancel",
  "delete": "Delete",
  "add": "Add",
  "on": "On",
  "off": "Off",
  "showMore": "Show more",
  "showLess": "Show less",
  // Shown once when the hosted backend is waking from sleep (free tier) and the first request is slow.
  // Network failure (the server is down, asleep past the timeout, or the phone is offline).
  "offline": "Can't reach the server. Check your connection and try again.",
  // Demo lock: the public demo needs the admin password for actions that cost money or change shared data.
  "lock.title": "Admin password",
  "lock.hint": "This is a public demo. Checks with real AI, drafting with hosted AI and edits to the sample brands need the admin password. Browsing and practice checks are open to everyone.",
  "lock.hintDetail": "The server's ADMIN_TOKEN, sent as X-Admin-Token and kept only for this browser tab.",
  "lock.cancelled": "That needs the admin password. Practice checks with simulated data work without it.",
  "serverWaking": "Waking the server up. The first load can take about 30 seconds on free hosting.",
  "none": "None",

  // Checks other than runs (Source Map, languages, website).
  "check.progress": "{done} of {total} steps",
  "check.cancel": "Cancel",
  "check.cancelNote": "Nothing is saved if you cancel.",
  "check.failed": "The check didn't finish, and nothing was saved. Try again.",
  "check.error.start": "Couldn't start the check. Try again.",
  "check.error.refused": "The check can't start. The server's reason: {reason}",
  "check.error.poll": "Lost contact with the server. Still trying.",
  "check.error.cancel": "Couldn't cancel the check. Try again.",
} as const;
