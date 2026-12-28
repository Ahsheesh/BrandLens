// Waiting and failed pages. No spinners: a tree whose branches say yes and no, one after another.
import { Link } from "react-router-dom";
import { EmptyState } from "../components/EmptyState";
import { blankTree } from "../tree/model";
import { MiniTree } from "../tree/MiniTree";
import { useT } from "../i18n";
import { Details } from "../settings/details";

const WAITING = blankTree(13);

export function PageLoading({ words }: { words?: string }) {
  const t = useT();
  return (
    <div className="page-state" role="status">
      <MiniTree model={WAITING} waiting />
      <p>{words ?? t("app.state.loading")}</p>
    </div>
  );
}

export function PageError({ detail, onRetry }: { detail?: string | null; onRetry?: () => void }) {
  const t = useT();
  return (
    <EmptyState
      as="h1"
      icon="error"
      tone="error"
      role="alert"
      title={t("app.state.errorTitle")}
      body={t("app.state.errorBody")}
      primary={
        onRetry && (
          <button type="button" className="btn btn-primary" onClick={onRetry}>
            {t("app.state.retry")}
          </button>
        )
      }
      secondary={
        <Link to="/app" className="btn btn-secondary">
          {t("common.errorBoundary.goToDashboard")}
        </Link>
      }
    >
      {detail && (
        <Details>
          <p className="small muted" lang="en">
            {detail}
          </p>
        </Details>
      )}
    </EmptyState>
  );
}
