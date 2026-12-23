import { useMemo } from "react";
import { getImpact, listExperiments } from "../../api/client";
import type { ImpactEntry, Snapshot } from "../../api/types";
import { useAsync } from "../../api/useAsync";
import { fixPins } from "./experimentModel";
import type { FixPin } from "./experimentModel";

const NONE: ImpactEntry[] = [];

/** The brand's finished fixes and their pins for the trend chart; empty until loaded, or if that fails. */
export function useFixes(brandKey: string, runId: string | undefined, history: Snapshot[]): { entries: ImpactEntry[]; pins: FixPin[] } {
  const impact = useAsync(() => getImpact(brandKey), [brandKey, runId]);
  const tests = useAsync(() => listExperiments(brandKey), [brandKey, runId]);
  const entries = impact.status === "ready" ? impact.data.entries : NONE;
  const pins = useMemo(() => {
    const times = new Map(history.map((s) => [s.run_id, Date.parse(s.collection_completed_at)]));
    // Experiments first: without them, their fixes would show the wrong verdict.
    return tests.status === "ready" ? fixPins(entries, tests.data, times) : [];
  }, [entries, tests, history]);
  return { entries, pins };
}
