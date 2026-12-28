import { useMemo } from "react";
import { useBrandData } from "../pages/brand/BrandContext";
import { useAnswers } from "./useAnswers";
import { checkView } from "./view";

/** The latest check of the business you are in, ready to be shown. Null until its answers are here. */
export function useLatestView() {
  const { brandKey, latest, labelOf } = useBrandData();
  const { answers, error } = useAnswers(brandKey, latest?.run_id);
  const view = useMemo(() => (latest && answers ? checkView(latest, answers, labelOf) : null), [latest, answers, labelOf]);
  return { view, answers, error };
}
