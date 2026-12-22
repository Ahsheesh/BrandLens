import { useCallback } from "react";
import { useT } from "../../i18n";
import { actionTitle } from "../dashboard/actions";
import { humanizeId } from "../dashboard/helpers";
import { hostOf } from "../sources/sourceModel";

interface Fix {
  action: string;
  competitor_id: string | null;
  page?: { url: string } | null;
  page_url?: string | null;
}

/** What a fix is called: the suggestion's title, or the page it is about. */
export function useFixTitle(entities?: Record<string, string>): (fix: Fix) => string {
  const t = useT();
  return useCallback(
    (fix) => {
      const url = fix.page?.url ?? fix.page_url;
      if (url) return t("experiments.fix.page", { page: hostOf(url) });
      const rival = fix.competitor_id;
      return actionTitle(fix.action, rival && (entities?.[rival] ?? humanizeId(rival)), t);
    },
    [entities, t],
  );
}
