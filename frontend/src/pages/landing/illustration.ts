// The illustration's checks, worked out once with the same code the real screens use.
import { exampleAi, exampleChecks } from "../../brand/example";
import { checkView } from "../../brand/view";

const checks = exampleChecks();

export const ILLUSTRATION = {
  names: checks[0].snapshot.entities ?? {},
  /** All five checks, oldest first. */
  views: checks.map((c) => checkView(c.snapshot, c.answers, exampleAi)),
  answers: checks[checks.length - 1].answers,
  last: checkView(checks[checks.length - 1].snapshot, checks[checks.length - 1].answers, exampleAi),
};
