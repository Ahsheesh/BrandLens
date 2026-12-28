// The answers behind a stored check. A finished check never changes, so each is fetched once.
import { useEffect, useState } from "react";
import { getObservations } from "../api/client";
import type { Observation } from "../api/types";

const cache = new Map<string, Promise<Observation[]>>();

export function loadAnswers(brandKey: string, runId: string): Promise<Observation[]> {
  const key = `${brandKey}/${runId}`;
  let hit = cache.get(key);
  if (!hit) {
    hit = getObservations(brandKey, runId).then((r) => r.observations);
    cache.set(key, hit);
    hit.catch(() => cache.delete(key));
  }
  return hit;
}

export function useAnswers(brandKey: string, runId: string | null | undefined) {
  const [state, setState] = useState<{ key: string; data: Observation[] | null; error: string | null }>({ key: "", data: null, error: null });
  const key = runId ? `${brandKey}/${runId}` : "";
  useEffect(() => {
    if (!runId) return;
    let cancelled = false;
    loadAnswers(brandKey, runId).then(
      (data) => !cancelled && setState({ key, data, error: null }),
      (e: unknown) => !cancelled && setState({ key, data: null, error: e instanceof Error ? e.message : String(e) }),
    );
    return () => {
      cancelled = true;
    };
  }, [brandKey, runId, key]);
  const current = state.key === key;
  return { answers: current ? state.data : null, error: current ? state.error : null };
}
