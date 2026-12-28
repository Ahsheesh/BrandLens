import { lazy, Suspense } from "react";
import type { ReactNode } from "react";
import { Link, Navigate, Route, Routes, useLocation } from "react-router-dom";
import { AdminLockPrompt } from "./components/AdminLockPrompt";
import { EmptyState } from "./components/EmptyState";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { RouteFocus } from "./components/RouteFocus";
import { Toaster } from "./components/Toaster";
import { useT } from "./i18n";
import { PageLoading } from "./pages/PageState";
import { StageCanvas } from "./tree/StageCanvas";

// Every page loads on demand, so the first screen carries only what it shows. Navigation runs as a
// React transition: the old page stays until the next one is ready.
const page = <K extends string>(load: () => Promise<Record<K, React.ComponentType>>, name: K) =>
  lazy(() => load().then((m) => ({ default: m[name] })));

// The app frame isn't needed for the front page.
const Frame = lazy(() => import("./shell/Frame").then((m) => ({ default: m.Frame })));
const brandArea = () => import("./pages/brand/BrandLayout");
const BrandLayout = lazy(() => brandArea().then((m) => ({ default: m.BrandLayout })));
const BrandShell = lazy(() => brandArea().then((m) => ({ default: m.BrandShell })));
const Moved = lazy(() => brandArea().then((m) => ({ default: m.Moved })));
const MovedGaps = lazy(() => brandArea().then((m) => ({ default: m.MovedGaps })));
const LegacyEvidenceRedirect = lazy(() => brandArea().then((m) => ({ default: m.LegacyEvidenceRedirect })));

const LandingPage = page(() => import("./pages/landing/LandingPage"), "LandingPage");
const BrandsPage = page(() => import("./pages/brands/BrandsPage"), "BrandsPage");
const SetupPage = page(() => import("./pages/setup/SetupPage"), "SetupPage");
const SettingsPage = page(() => import("./pages/settings/SettingsPage"), "SettingsPage");
const HubPage = page(() => import("./pages/hub/HubPage"), "HubPage");
const DetailsPage = page(() => import("./pages/details/DetailsPage"), "DetailsPage");
const AnalysisPage = page(() => import("./pages/analysis/AnalysisPage"), "AnalysisPage");
const AnswersPage = page(() => import("./pages/answers/AnswersPage"), "AnswersPage");
const LanguagesPage = page(() => import("./pages/brand/LanguagesPage"), "LanguagesPage");
const RivalsPage = page(() => import("./pages/rivals/RivalsPage"), "RivalsPage");
const SourcesPage = page(() => import("./pages/brand/SourcesPage"), "SourcesPage");
const FixesPage = page(() => import("./pages/fixes/FixesPage"), "FixesPage");
const WebsitePage = page(() => import("./pages/brand/WebsitePage"), "WebsitePage");
const ExperimentsPage = page(() => import("./pages/brand/ExperimentsPage"), "ExperimentsPage");
const CampaignStudio = page(() => import("./pages/brand/CampaignStudio"), "CampaignStudio");
const CheckPage = page(() => import("./pages/check/CheckPage"), "CheckPage");
const StoryPage = page(() => import("./pages/story/StoryPage"), "StoryPage");

function NotFound() {
  const t = useT();
  return (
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
  );
}

/** A crash or a slow page stays inside the frame. resetKey clears a crash on the next navigation. */
function Screen({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  return (
    <ErrorBoundary resetKey={pathname}>
      <Suspense fallback={<PageLoading />}>{children}</Suspense>
    </ErrorBoundary>
  );
}

const screen = (el: ReactNode) => <Screen>{el}</Screen>;
const framed = (el: ReactNode) => (
  <Frame>
    <Screen>{el}</Screen>
  </Frame>
);

export default function App() {
  const t = useT();
  return (
    <>
      <StageCanvas />
      <RouteFocus />
      <a href="#main" className="skip-link">
        {t("common.app.skipToContent")}
      </a>
      <AdminLockPrompt />
      <Suspense fallback={<PageLoading />}>
        <Routes>
          <Route path="/" element={screen(<LandingPage />)} />
          <Route path="/app" element={framed(<BrandsPage />)} />
          <Route path="/setup" element={screen(<SetupPage />)} />
          <Route path="/settings" element={framed(<SettingsPage />)} />
          <Route path="/providers" element={<Navigate to="/settings" replace />} />
          <Route path="/example" element={<Navigate to="/" replace />} />
          <Route path="/brands/:brandKey" element={<BrandLayout />}>
            <Route path="story" element={screen(<StoryPage />)} />
            <Route element={<BrandShell />}>
              <Route index element={screen(<HubPage />)} />
              <Route path="details" element={screen(<DetailsPage />)} />
              <Route path="analysis" element={screen(<AnalysisPage />)} />
              <Route path="answers" element={screen(<AnswersPage />)} />
              <Route path="answers/:observationId" element={screen(<AnswersPage />)} />
              <Route path="languages" element={screen(<LanguagesPage />)} />
              <Route path="rivals" element={screen(<RivalsPage />)} />
              <Route path="sources" element={screen(<SourcesPage />)} />
              <Route path="fixes" element={screen(<FixesPage />)} />
              <Route path="fixes/:campaignId" element={screen(<CampaignStudio />)} />
              <Route path="recommendations/:campaignId" element={screen(<CampaignStudio />)} />
              <Route path="website" element={screen(<WebsitePage />)} />
              <Route path="experiments" element={screen(<ExperimentsPage />)} />
              <Route path="check" element={screen(<CheckPage />)} />
              <Route path="settings" element={<Moved to="details" />} />
              <Route path="results" element={<Moved to="analysis" />} />
              <Route path="gaps" element={<MovedGaps />} />
              <Route path="recommendations" element={<Moved to="fixes" />} />
              <Route path="questions" element={<Moved to="details" hash="#questions" />} />
              <Route path="runs/:runId/evidence" element={<LegacyEvidenceRedirect />} />
              <Route path="*" element={<NotFound />} />
            </Route>
          </Route>
          <Route path="*" element={framed(<NotFound />)} />
        </Routes>
      </Suspense>
      <Toaster />
    </>
  );
}
