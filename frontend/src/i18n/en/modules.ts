// Analysis + Gaps & evidence modules. Translated in hi/ and mr/.
// Components moved in from the old dashboard keep their dashboard.* /
// pages.* keys; only text new to these modules lives here.
export const modules = {
  // ---- Analysis
  "analysis.deeper.summary": "Run facts, scores, comparability, each AI and competitors",
  "analysis.deeper.facts": "This analysis",

  // ---- Gaps & evidence: left pane

  // ---- Gaps & evidence: right pane

  // ---- Truth Check (Gaps & evidence)
  "truth.title": "What AI gets wrong about you",
  "truth.unavailable": "Couldn't load the Truth Check. Reload the page to try again.",
  "truth.confirmFirst": "Confirm your address, hours, prices and services, and we'll compare them with what AI tells customers.",
  "truth.confirmCta": "Confirm your facts",
  "truth.lead_one": "AI got **{n} of your {total} facts** wrong at least once.",
  "truth.lead_other": "AI got **{n} of your {total} facts** wrong at least once.",
  "truth.allRight": "Every answer that states one of your facts got it right.",
  "truth.nothingStated": "No answer in this check states any of your facts clearly enough to compare.",
  "truth.practice": "These are practice answers, not from a real AI. The mistakes are made up.",
  "truth.notAskedYet": "This check didn't ask about you by name. The next one will, so it should find more.",
  "truth.askingOff": "Checks don't ask about you by name, so only answers that happen to mention you are compared. You can turn this on with your facts.",
  "truth.editFacts": "Edit your facts",
  "truth.youSaid": "You confirmed: {value}",
  "truth.count": "Wrong in **{wrong} of the {stated}** answers that state it.",
  "truth.range": "The true share is likely between {low} and {high}.",
  "truth.countRight": "Right in all {right} answers that state it.",
  "truth.seeAnswers": "See the wrong answers",
  "truth.fix": "See how to fix it",
  "truth.state.wrong": "Wrong",
  "truth.state.right": "Right",
  "truth.state.unclear": "Check it yourself",
  "truth.state.silent": "Not mentioned",
  "truth.fact.location": "Location",
  "truth.fact.hours": "Opening hours",
  "truth.fact.closed_days": "Closed days",
  "truth.fact.price": "Price: {name}",
  "truth.fact.service": "Service: {name}",
  "truth.allDay": "Open 24 hours",
  "truth.everyDay": "Open every day",
  "truth.offered": "We offer it",
  "truth.notOffered": "We don't offer it",
  "day.monday": "Monday",
  "day.tuesday": "Tuesday",
  "day.wednesday": "Wednesday",
  "day.thursday": "Thursday",
  "day.friday": "Friday",
  "day.saturday": "Saturday",
  "day.sunday": "Sunday",

  // ---- Rival discovery (Analysis)
  "rivals.title": "Other names AI keeps saying",
  "rivals.intro": "Not on your list yet. Add one and you'll be compared with it.",
  "rivals.full": "You already track the most rivals allowed. Remove one to add another.",
  "rivals.line": "**{name}** appears in {n} of {total} answers.",
  "rivals.range": "Across {q} different questions. Likely {low} to {high} of answers overall.",
  "rivals.track": "Add as rival",
  "rivals.trackAria": "Add as rival: {name}",
  "rivals.dismiss": "Not a rival",
  "rivals.dismissAria": "{name} is not a rival",
  "rivals.tracked": "Now tracking {name}. Past checks are compared again with it.",
  "rivals.dismissed": "{name} won't be suggested again.",
  "rivals.undone": "Undone for {name}.",
  "rivals.looking": "Looking through the answers for other names…",
  "rivals.error": "Couldn't save that. Try again.",
  "rivals.isTracked": "You added {name}.",
  "rivals.isDismissed": "{name}: not a rival.",
  "rivals.undo": "Undo",
  "rivals.undoAria": "Undo for {name}",
};
