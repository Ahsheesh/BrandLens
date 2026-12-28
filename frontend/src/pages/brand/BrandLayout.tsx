// `/brands/:brandKey/*`: the brand is loaded once and every page under it shares it.
import { useMemo } from "react";
import { Link, Navigate, Outlet, useLocation, useParams } from "react-router-dom";
import { EmptyState } from "../../components/EmptyState";
import { gapsHref } from "../../components/module/modules";
import { useT } from "../../i18n";
import { Frame } from "../../shell/Frame";
import type { FrameBrand } from "../../shell/Frame";
import { brandPath } from "../../shell/paths";
import type { BrandPage } from "../../shell/paths";
import { BrandDataProvider, useBrandData } from "./BrandContext";

/** `/brands/:brandKey/*` — loads the brand once. */
export function BrandLayout() {
  const { brandKey = "" } = useParams<{ brandKey: string }>();
  return (
    <BrandDataProvider key={brandKey} brandKey={brandKey}>
      <Outlet />
    </BrandDataProvider>
  );
}

/** The pages with the menu around them, or one clear "not found". */
export function BrandShell() {
  const t = useT();
  const { status, brandKey, brandName } = useBrandData();
  // Until the name has loaded, don't show the internal key.
  const brand = useMemo<FrameBrand>(() => ({ brandKey, name: brandName === brandKey ? "…" : brandName }), [brandKey, brandName]);
  if (status === "notfound") {
    return (
      <Frame>
        <EmptyState
          as="h1"
          icon="compass"
          className="on-wall"
          title={t("app.state.notFoundTitle")}
          body={t("app.state.notFoundBody")}
          primary={
            <Link to="/app" className="btn btn-primary">
              {t("app.nav.allBrands")}
            </Link>
          }
        />
      </Frame>
    );
  }
  return (
    <Frame brand={brand}>
      <Outlet />
    </Frame>
  );
}

/** Old addresses keep working: the query and #hash come along. */
export function Moved({ to, hash }: { to: BrandPage; hash?: string }) {
  const { brandKey = "" } = useParams<{ brandKey: string }>();
  const location = useLocation();
  return <Navigate to={`${brandPath(brandKey, to)}${location.search}${hash ?? location.hash}`} replace />;
}

/** Old Gaps & evidence links: with answers to show they open the answers, else Fixes. */
export function MovedGaps() {
  const { brandKey = "" } = useParams<{ brandKey: string }>();
  const q = new URLSearchParams(useLocation().search);
  const refs = q.get("refs");
  return (
    <Navigate
      to={gapsHref(brandKey, { runId: q.get("run") ?? undefined, refs: refs ? refs.split(",").filter(Boolean) : undefined, gapId: q.get("gap") ?? undefined })}
      replace
    />
  );
}

/** Old `/brands/:key/runs/:runId/evidence?refs=…` → the answers, with the same run and refs. */
export function LegacyEvidenceRedirect() {
  const { brandKey = "", runId = "" } = useParams<{ brandKey: string; runId: string }>();
  const refs = new URLSearchParams(useLocation().search).get("refs");
  return <Navigate to={gapsHref(brandKey, { runId, refs: refs ? refs.split(",").filter(Boolean) : undefined })} replace />;
}
