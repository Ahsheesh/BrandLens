import { lazy, Suspense } from "react";
import { Link, Route, Routes, useLocation } from "react-router-dom";
import { AdminLockPrompt } from "./components/AdminLockPrompt";
import { AppHeader } from "./components/AppHeader";
import { EmptyState } from "./components/EmptyState";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { usePopTransitions } from "./components/module/transition";
import { RouteFocus } from "./components/RouteFocus";
import { Toaster } from "./components/Toaster";
import { ScrollProgress } from "./components/ui/ScrollProgress";
import { useT } from "./i18n";
import { spotlightEnabled } from "./settings/spotlightRoutes";
import { useDotSpotlight } from "./settings/useDotSpotlight";
import { BrandListPage } from "./pages/BrandListPage";
import { AnalysisModule } from "./pages/brand/AnalysisModule";
import { BoardModule } from "./pages/brand/BoardModule";
import { CampaignStudio } from "./pages/brand/CampaignStudio";
import { BrandLayout, LegacyEvidenceRedirect, LegacyQuestionsRedirect } from "./pages/brand/BrandLayout";
import { DetailsModule } from "./pages/brand/DetailsModule";
import { ExperimentsPage } from "./pages/brand/ExperimentsPage";
import { GapsModule } from "./pages/brand/GapsModule";
import { HubPage } from "./pages/brand/HubPage";
import { LanguagesPage } from "./pages/brand/LanguagesPage";
import { SourcesPage } from "./pages/brand/SourcesPage";
import { WebsitePage } from "./pages/brand/WebsitePage";

// The landing and providers pages load on demand. The brand list, hub and modules are eager on
// purpose: they navigate inside View Transitions (flushSync), and a lazy route would suspend
// mid-morph and snapshot the loading fallback instead of the page.
const LandingPage = lazy(() => import("./pages/LandingPage").then((m) => ({ default: m.LandingPage })));
const ProvidersPage = lazy(() => import("./pages/ProvidersPage").then((m) => ({ default: m.ProvidersPage })));

/** One page-enter key per brand, so moving between a brand's hub and modules keeps its data mounted. */
function sectionKey(pathname: string): string {
  const m = /^\/brands\/([^/]+)/.exec(pathname);
  return m ? `/brands/${m[1]}` : pathname;
}

function NotFound() {
  const t = useT();
  return (
    <EmptyState
      as="h1"
      icon="compass"
      title={t("common.notFound.title")}
      body={t("common.notFound.body")}
      primary={
        <Link to="/app" className="btn btn-primary">
          {t("common.notFound.back")}
        </Link>
      }
    />
  );
}

export default function App() {
  const t = useT();
  const { pathname } = useLocation();
  // Browser back / forward slides on phones like an in-app back (transition.tsx).
  usePopTransitions();
  // Cursor glow on the page's dot grid (mouse only; not inside the modules).
  useDotSpotlight(spotlightEnabled(pathname));

  // The landing page brings its own nav and footer. RouteFocus stays the first child in both
  // branches, so React keeps the same instance (and its "previous page") across landing ↔ app.
  if (pathname === "/") {
    return (
      <>
        <RouteFocus />
        <Suspense fallback={null}>
          <LandingPage />
        </Suspense>
        <Toaster />
      </>
    );
  }

  return (
    <>
      <RouteFocus />
      <a href="#main" className="skip-link">
        {t("common.app.skipToContent")}
      </a>
      <AppHeader />
      <AdminLockPrompt />
      <ScrollProgress />
      <main className="app" id="main" tabIndex={-1}>
        {/* Keyed per section so each page plays its entrance once (a brand's hub + modules share one). */}
        <div className="page-enter" key={sectionKey(pathname)}>
          {/* A crash in one page falls back to a friendly message instead of blanking the app;
              resetKey clears it automatically once the user navigates elsewhere. */}
          <ErrorBoundary resetKey={pathname}>
            <Suspense fallback={<p className="status">{t("common.loading")}</p>}>
              <Routes>
                <Route path="/app" element={<BrandListPage />} />
                <Route path="/providers" element={<ProvidersPage />} />
                <Route path="/brands/:brandKey" element={<BrandLayout />}>
                  <Route index element={<HubPage />} />
                  <Route path="details" element={<DetailsModule />} />
                  <Route path="analysis" element={<AnalysisModule />} />
                  <Route path="gaps" element={<GapsModule />} />
                  <Route path="sources" element={<SourcesPage />} />
                  <Route path="languages" element={<LanguagesPage />} />
                  <Route path="website" element={<WebsitePage />} />
                  <Route path="experiments" element={<ExperimentsPage />} />
                  <Route path="recommendations" element={<BoardModule />} />
                  <Route path="recommendations/:campaignId" element={<CampaignStudio />} />
                  <Route path="questions" element={<LegacyQuestionsRedirect />} />
                  <Route path="runs/:runId/evidence" element={<LegacyEvidenceRedirect />} />
                </Route>
                <Route path="*" element={<NotFound />} />
              </Routes>
            </Suspense>
          </ErrorBoundary>
        </div>
      </main>
      <footer className="app-footer">{t("common.footer.text")}</footer>
      <Toaster />
    </>
  );
}
