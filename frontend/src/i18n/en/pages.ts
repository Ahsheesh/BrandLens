// English strings for the pages namespace — owned by agent P (other pages).
// Flat keys, addressed as `pages.<key>`. Plural pairs use `_one` / `_other` suffixes.
//
// Notes for translators:
// - Voice: professional and concise, like an analytics product report. Plain words, no slang,
//   no exclamation marks. The reader may run any size of business, so avoid jargon where a
//   common word works.
// - "AI assistants" means apps like ChatGPT or Gemini. Keep product names (ChatGPT, Gemini, Google) in Latin script.
// - "Question" = a question a customer might ask an AI assistant. "Response" = the AI's answer.
//   "Analysis" = one run that asks every question and scores the responses.
// - {placeholders} are filled in by the app; keep them exactly. **text** is shown in bold.
// - Examples (brand names, places) may be adapted to local ones. {brand} and {name} are brand names — never translate them.
export const pages = {
  // ---------------------------------------------------------------- rating words
  // Shown next to the 0–100 score. Bands: 0–24, 25–49, 50–74, 75–100. The word comes from the
  // low end of the likely range, so it never claims more than the data supports.
  "rating.rarely": "Low visibility",
  "rating.sometimes": "Moderate visibility",
  "rating.often": "Strong visibility",
  "rating.top": "Category leader",
  // Small line under the rating when the high end of the range reaches a better band.
  // {rating} is one of the four rating words above, already translated.
  "rating.couldBe": "Could be as high as {rating}: results vary between runs.",

  // ---------------------------------------------------------------- data origin labels
  // Generated responses used to demonstrate the product; not a real measurement.
  "origin.synthetic": "Simulated data",
  // Real AI responses recorded earlier and scored again.
  "origin.replay": "Earlier answers re-checked",

  // ---------------------------------------------------------------- question groups (intents)
  // Group headings on the questions page. "…" stands for words that change per brand.
  "intent.category_discovery": "“Best … for …” questions",
  "intent.problem_first": "“How do I …” questions",
  "intent.alternative_seeking": "“Alternatives to …” questions",
  "intent.attribute_constrained": "“Cheapest / fastest …” questions",
  "intent.local_contextual": "“Near me” questions",
  "intent.recommendation_seeking": "Asking for recommendations",
  "intent.identity": "About the brand",
  "intent.fit": "“Is … right for me?” questions",
  "intent.commercial": "Pricing and offers",
  "intent.head_to_head": "Comparisons",
  "intent.trust": "Trust and reviews",
  "intent.sourcing": "Reviews and sources",
  "intent.custom": "Your own questions",
  "intent.other": "Other questions",

  // ---------------------------------------------------------------- Home (samples, your brands, try your own)
  "brands.samplesEyebrow": "Examples",
  "brands.samples": "Example businesses",
  "brands.samplesSub": "Open one to see a full report.",
  "brands.yoursEyebrow": "Yours",
  "brands.yours": "Your brands",
  "brands.yoursSub": "Brands added to this workspace.",
  "brands.tryOwnEyebrow": "New analysis",
  "brands.tryOwn": "Analyse your own brand",
  "brands.tryOwnSub":
    "Describe the brand and its market. We generate a set of customer questions and measure how often AI assistants recommend you.",
  // Under a brand's name on its card.
  "brands.tracked_one": "{n} tracked question",
  "brands.tracked_other": "{n} tracked questions",
  "brands.checksQuestions": "Checks customer questions",
  "brands.loading": "Loading brands…",
  "brands.loadError": "Brands could not be loaded.",
  // Accessible name for the whole score, e.g. "Score 42 out of 100".
  "brands.scoreLabel": "Score {score} out of 100",
  // {when} is a relative time like "2 days ago".
  "brands.checked": "Updated {when}",
  "brands.noChecks": "Not analysed yet",
  "brands.hasResults": "Results available",
  "brands.thin": "Add more questions for a reliable score",
  // Delete button on a user's own brand card (never shown on a sample brand).
  "brands.deleteLabel": "Delete analysis",
  "brands.deleteAriaLabel": "Delete analysis for {brand}",
  "brands.deleteConfirm": "Delete {brand} and all its stored analysis? This can't be undone.",
  "brands.deleteDone": "{brand} deleted.",
  "brands.deleteError": "Couldn't delete {brand}. Try again.",

  "add.optional": "(optional)",
  "add.name.label": "Business name",
  "add.name.placeholder": "e.g. Harbour Bakery",
  "add.name.hint": "The name customers use for you.",

  "add.category.label": "What you sell",
  "add.category.placeholder": "e.g. sweets",
  "add.category.hint": "One or two words, e.g. bakery, opticians, bike shop.",

  "add.cities.label": "Where your customers are",
  "add.cities.placeholder": "e.g. Lisbon, Porto",
  "add.cities.hint": "Cities or regions served, separated by commas.",

  "add.competitors.label": "Rivals",
  "add.competitors.placeholder": "e.g. Corner Bakery, The Bread House",
  "add.competitors.hint": "Businesses customers compare you with, separated by commas.",

  "add.audiences.label": "Who buys from you",
  "add.audiences.placeholder": "e.g. families, students",
  "add.audiences.hint": "Customer segments, separated by commas.",

  "add.jobs.label": "What they come to you for",
  // Must start with an action word in English because it becomes "how do I <this>".
  "add.jobs.placeholder": "e.g. order a birthday cake, pick up bread on the way home",
  "add.jobs.hint": "What customers want to achieve. Each becomes a “how do I …” question; write in English.",

  "add.aliases.label": "Other names for your business",
  "add.aliases.placeholder": "e.g. Harbour, Harbour Bread Co",
  "add.aliases.hint": "Short forms or alternate spellings, separated by commas.",

  "add.err.required": "Type something here first.",
  // The app can only make a web address for names with English letters (A–Z) or numbers.
  "add.err.latin": "The name needs at least one letter or number.",
  "add.err.tooLong": "That’s too long. Keep it under {max} characters.",
  "add.err.itemTooLong": "“{item}” is too long. Keep each one under {max} characters.",
  "add.err.tooMany": "You have {n}. Keep the {max} that matter most.",
  "add.err.self": "That’s your own business. List somebody else.",
  "add.err.duplicate": "“{item}” is in the list twice.",

  // ---------------------------------------------------------------- Questions page
  // {brand} is a brand name.
  "q.back": "← {brand}",
  "q.backGeneric": "← Back to report",
  "q.title": "Question set",
  "q.lede": "Questions your customers might ask an AI assistant. We check whether your brand comes up.",
  "q.namedNote": "Questions with your name in them never count towards your score. Ask AI about a shop by name and of course it talks about it.",
  "q.why": "Why are some questions dimmed?",
  "q.loading": "Loading questions…",
  "q.loadError": "Questions could not be loaded.",
  "q.asked": "Active",
  "q.counted": "Counted",
  "q.notCounted": "Not counted",
  "q.off": "Paused",
  "q.unsaved": "Not saved yet",
  "q.customized": "Custom set",
  "q.suggested": "Suggested set",
  "q.unchecked_one": "{n} new or edited question will be screened for your brand name on save.",
  "q.unchecked_other": "{n} new or edited questions will be screened for your brand name on save.",
  "q.baseline": "New questions start a new score history.",
  // "{on} of {total}" questions in this group are active.
  "q.groupCount": "{on} of {total} active",
  "q.total_one": "{n} question",
  "q.total_other": "{n} questions",
  "q.askedTitle": "Asked in every check",
  "q.notAskedTitle": "Not asked",
  // Accessible name of the on/off switch. {text} is the question itself.
  "q.toggleLabel": "Include this question: {text}",
  "q.textLabel": "Question text",
  "q.deleteLabel": "Delete this question: {text}",
  "q.badgeUnsaved": "Not saved yet",
  "q.badgeNames": "Says your name, so it isn't counted",
  "q.badgeYours": "Custom",
  // Hover text on the per-question bar: result of the last analysis.
  "q.hitTitle": "AI named you in {m} of {n} answers last time",
  // Collapsed section holding questions that are switched off. {n} = how many.
  "q.pausedTitle": "Switched off ({n})",
  "q.addTitle": "Add a question",
  "q.addNote": "Write it the way a customer would, without your name in it. Any language works.",
  "q.newLabel": "New question",
  "q.newPlaceholder": "Where can I get good coffee near the station?",
  "q.typeLabel": "Question type",
  "q.duplicate": "This question is already in the set.",
  "q.savedCustom": "Saved. The next check asks these.",
  "q.savedDefault": "Saved. These are our suggestions again, so your score history carries on.",
  "q.resetDone": "Our suggestions are back.",
  "q.undo": "Undo",
  // {message} is an English message from the server.
  "q.saveError": "The questions could not be saved. Reason: {message}",
  "q.resetError": "The questions could not be reset. Reason: {message}",
  "q.saveErrorPlain": "The questions couldn't be saved. Please try again.",
  "q.resetErrorPlain": "The questions couldn't be restored. Please try again.",
  "q.reset": "Go back to our suggestions",
  "q.resetting": "Putting them back…",
  "q.save": "Save questions",

  // ---------------------------------------------------------------- names marked inside an answer
  "answers.legend.self": "You",
  "answers.legend.competitor": "Rival",
  "answers.legend.discovered": "Not tracked",
  // Explains the small position markers, e.g. "#1".
  // Short position marker. Keep "#" or use a word that works for any number, e.g. "No. {n}".
  // Hover text for the marker / highlighted name. {name} is a brand name, {kind} is "Your brand" / "Competitors" / …
  "answers.markTitle": "{name}: {kind}, number {n} in this answer",

  // ---------------------------------------------------------------- Connections (AI assistants)
  "ais.loading": "Looking for your keys…",
  "ais.loadError": "Couldn’t check which AIs are connected. Reload the page.",
  "ais.connected": "Connected",
  "ais.notSetUp": "Not connected",
  "ais.model": "Model: {model}",
  "ais.askToSetUp": "Ask whoever runs BrandLens to set this one up.",
  "ais.noneConnected": "No AI is connected yet, so a check only makes practice answers. One free key is enough.",
  "ais.answering_one": "{ais} answers your checks.",
  "ais.answering_other": "{ais} answer your checks.",
  "ais.more_one": "Show {n} more AI",
  "ais.more_other": "Show {n} more AIs",
  "ais.fewer": "Show fewer",
  "ais.step.get": "Make a key at {place} and copy it.",
  "ais.step.open": "Open {place}",
  "ais.step.own": "Start your own AI server on this computer.",
  "ais.step.paste": "Add this to the file **.env.local**, next to the app. Put your key right after the **=**.",
  "ais.step.address": "Add this to the file **.env.local**, next to the app, and fill in anything left after an **=**.",
  "ais.step.restart": "Restart BrandLens, then reload this page.",
  "ais.copied": "Copied. Paste it into .env.local.",
  "ais.copyFailed": "Couldn’t copy. Select the line and copy it yourself.",
  "ais.copyAria": "Copy {line}",
  "ais.disconnectHow": "To stop asking it, remove **{names}** from .env.local and restart BrandLens.",
  "ais.keysNote": "Keys stay in that file on your computer or server. Never type one into this page.",
  "ais.usage.title": "Requests, from our own records",
  "ais.usage.lede": "AIs don’t report what’s left, so today’s count is compared with each one’s published free limit.",
  "ais.usage.loadError": "Couldn’t load today’s request counts.",
  "ais.usage.empty": "No check has asked a real AI yet.",
  "ais.usage.today": "{calls} of about {cap} free requests used today",
  "ais.usage.todayNoCap": "{calls} requests today",
  "ais.usage.tokensToday": "Tokens today: {tokens} of {cap}",
  "ais.usage.total": "Requests in total: {calls} · checks: {runs}",
  "ais.usage.failed": "Failed requests: {n}",
  "ais.usage.truncated": "{n} of {of} answers were cut off at the length limit, so the end of their lists is missing.",
  "ais.usage.tokens": "Tokens: {tokens} (prompt {prompt}, answer {answer})",
  "ais.usage.tokensPartial": "Recorded for {known} of {runs} checks; older checks only kept request counts.",
  "ais.usage.latency": "Average answer time: {s} s",
  "ais.usage.lastUsed": "Last used {when}",
  "ais.usage.cost": "About {cost} at list prices for {n} answers. Free plans charge nothing.",
  "ais.usage.images": "Campaign image requests: {n}",
  "ais.usage.countNote": "Retries, stopped checks and post writing are counted. Very old checks count one request per answer, so their real number may be higher.",

  // ---------------------------------------------------------------- Landing page (public marketing site at "/")
  // Recreates the team's live demo site for BrandVisibility. "BrandVisibility", brand names (Ashok
  // Vada Pav, Aaram Vada Pav, Gajanan Vada Pav) and AI product names (ChatGPT, Gemini) stay in
  // Latin script even when translated.
  "landing.nav.why": "Why this matters",
  "landing.nav.workflow": "Workflow",
  "landing.nav.sample": "Sample",
  "landing.nav.features": "What it does",
  "landing.cta": "Try it out →",
  // Shown in the header CTA below ~480px via CSS generated content (landing.css) — the real
  // string above stays the link's accessible name; keep this in sync with that CSS by hand.
  "landing.ctaShort": "Try it →",

  "landing.hero.eyebrow": "Brand intelligence",
  "landing.hero.line1": "AI assistants already recommend brands.",
  "landing.hero.line2": "BrandVisibility shows you which.",
  "landing.hero.lede": "We run the questions real customers ask AI assistants, and score whether the brand gets named.",
  "landing.hero.workflowCta": "See the workflow",
  "landing.hero.cardLabel": "AI assistant · illustrative example",
  "landing.hero.prompt": "best vada pav near Dadar station?",
  "landing.hero.answer":
    "“Ashok Vada Pav is a popular choice near Dadar station, known for its spicy garlic chutney. Aaram Vada Pav is another local favourite, often recommended for its consistent quality.”",
  "landing.hero.check1": "Ashok Vada Pav — named first",
  "landing.hero.check2": "Aaram Vada Pav — mentioned",
  "landing.hero.check3": "Gajanan Vada Pav — not mentioned",

  "landing.context.eyebrow": "Why this matters",
  "landing.context.title": "A shortlist is being decided without you.",
  "landing.context.before.tag": "[ before ]",
  "landing.context.before.body": "Customers asked friends, searched maps, and read reviews before choosing.",
  "landing.context.now.tag": "[ now ]",
  "landing.context.now.body": "They ask an AI assistant and get one shortlist — and that's usually as far as it goes.",
  "landing.context.gap.tag": "[ the gap ]",
  "landing.context.gap.body": "No one tells a brand whether it made that shortlist. BrandVisibility measures it.",

  "landing.workflow.eyebrow": "The workflow",
  "landing.workflow.title": "From an unscored question to a tracked score.",
  "landing.workflow.step1.title": "Add a brand",
  "landing.workflow.step1.body": "Describe the brand: category, cities, competitors, and what customers come to it for.",
  "landing.workflow.step2.title": "Generate customer questions",
  "landing.workflow.step2.body": "We draft a set of realistic questions a customer might actually ask an AI assistant.",
  "landing.workflow.step3.title": "Ask across AI assistants",
  "landing.workflow.step3.body": "The same questions go to ChatGPT, Gemini, and every other assistant you've connected.",
  "landing.workflow.step4.title": "Score visibility",
  "landing.workflow.step4.body": "Coverage, prominence, and share of voice, rolled into a 0–100 score with a likely range.",
  "landing.workflow.step5.title": "Find gaps and act",
  "landing.workflow.step5.body": "Deterministic rules flag exactly where visibility is missing, each with a traceable recommendation.",
  "landing.workflow.step6.title": "Rerun and compare",
  "landing.workflow.step6.body": "Run the same question set again later and see whether the score actually moved.",

  "landing.sample.eyebrow": "Pilot brands",
  "landing.sample.title": "Sample analysis",
  "landing.sample.note": "This shows simulated sample data from our pilot brands.",
  "landing.sample.liveCta": "For live results, try it out →",
  "landing.sample.pickBrand": "Choose a pilot brand",
  "landing.sample.loading": "Loading a sample…",
  "landing.sample.unavailable": "A sample isn't available right now.",
  "landing.sample.question": "Question",
  "landing.sample.answer": "Answer",
  "landing.sample.legend": "Legend:",
  "landing.sample.simulatedTag": "Simulated data",

  "landing.features.eyebrow": "What it does",
  "landing.features.title": "Enough detail to act on, not a score out of ten.",
  "landing.features.f1.title": "Read the answers in full",
  "landing.features.f1.body": "Every response an AI assistant gives about the brand, kept verbatim so it can be checked, not summarised away.",
  "landing.features.f2.title": "Compare across AI assistants",
  "landing.features.f2.body": "See where ChatGPT, Gemini, and the rest agree, and where only one of them recommends the brand.",
  "landing.features.f3.title": "Honest ranges, not a single number",
  "landing.features.f3.body": "Every score ships with a likely range, so a lucky sample can't overstate how visible the brand really is.",
  "landing.features.f4.title": "Benchmark competitors",
  "landing.features.f4.body": "See who gets named alongside the brand, how often, and who ranks ahead of it.",
  "landing.features.f5.title": "Every recommendation traces to a gap",
  "landing.features.f5.body": "No suggestion is untraceable — each one points back to the exact gap and the answers behind it.",
  "landing.features.f6.title": "Track change over reruns",
  "landing.features.f6.body": "Run the same question set again and see whether visibility actually moved.",
} as const;
