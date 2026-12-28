import { useQueryClient } from "@tanstack/react-query";
import {
  lazy,
  Suspense,
  useEffect,
  type ComponentType,
  type ReactNode,
} from "react";
import {
  BrowserRouter,
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigate,
} from "react-router-dom";
import { greetName } from "@oto/shared";
import { setAuthProblemHandler } from "./lib/api";
import { useSession } from "./lib/session";
import { useTheme } from "./lib/theme";
import { InvitePage } from "./pages/auth/InvitePage";
import { MfaPage } from "./pages/auth/MfaPage";
import { SignInPage } from "./pages/auth/SignInPage";
import { NotFound } from "./pages/NotFound";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { isStaleChunkError, reloadOnce } from "./lib/reload";

// Signed-in screens load on demand, so the sign-in page stays light on slow connections.
const named = <K extends string>(
  load: () => Promise<Record<K, ComponentType>>,
  name: K,
) =>
  lazy(() =>
    load().then(
      (m) => ({ default: m[name] }),
      (e: unknown) => {
        // A page left open across a new version: load the new version instead of a blank screen.
        if (isStaleChunkError(e)) reloadOnce();
        throw e;
      },
    ),
  );
const AppShell = named(
  () => import("./components/layout/AppShell"),
  "AppShell",
) as unknown as ComponentType<{ children?: ReactNode }>;
const AccountPage = named(
  () => import("./pages/account/AccountPage"),
  "AccountPage",
);
const FacilityHome = named(
  () => import("./pages/centre/FacilityHome"),
  "FacilityHome",
);
const AudiotestPage = named(
  () => import("./pages/centre/CarePages"),
  "AudiotestPage",
);
const ScreeningPage = named(
  () => import("./pages/centre/CarePages"),
  "ScreeningPage",
);
const PatientsPage = named(
  () => import("./pages/centre/CarePages"),
  "PatientsPage",
);
const TelePage = named(
  () => import("./pages/centre/CarePages"),
  "TelePage",
);
const VisionPage = named(
  () => import("./pages/centre/VisionPages"),
  "VisionPage",
);
const VisionHqPage = named(
  () => import("./pages/hq/VisionHqPages"),
  "VisionHqPage",
);
const CheckupPage = named(
  () => import("./pages/centre/CheckupPages"),
  "CheckupPage",
);
const CheckupRunPage = named(
  () => import("./pages/centre/CheckupPages"),
  "CheckupRunPage",
);
const CheckupHqPage = named(
  () => import("./pages/hq/CheckupHqPages"),
  "CheckupHqPage",
);
const ReservationsPage = named(
  () => import("./pages/centre/ReservationPages"),
  "ReservationsPage",
);
const ContractsPage = named(
  () => import("./pages/hq/ContractsPages"),
  "ContractsPage",
);
const SalesPage = named(
  () => import("./pages/centre/SalesPages"),
  "SalesPage",
);
const DeliveriesPage = named(
  () => import("./pages/centre/SalesPages"),
  "DeliveriesPage",
);
const CommissionsPage = named(
  () => import("./pages/centre/CommissionsPage"),
  "CommissionsPage",
);
const CommissionsHqPage = named(
  () => import("./pages/hq/CommissionsHqPages"),
  "CommissionsHqPage",
);
const CommissionPaymentsHqPage = named(
  () => import("./pages/hq/CommissionsHqPages"),
  "CommissionPaymentsHqPage",
);
const CommissionRulesHqPage = named(
  () => import("./pages/hq/CommissionsHqPages"),
  "CommissionRulesHqPage",
);
const SalesHqPage = named(
  () => import("./pages/hq/SalesHqPages"),
  "SalesHqPage",
);
const DeliveriesHqPage = named(
  () => import("./pages/hq/SalesHqPages"),
  "DeliveriesHqPage",
);
const AudiotestRun = named(
  () => import("./pages/centre/AudiotestRun"),
  "AudiotestRun",
);
const TeleDeskPage = named(
  () => import("./pages/hq/ClinicalPages"),
  "TeleDeskPage",
);
const ScreeningsMonitorPage = named(
  () => import("./pages/hq/ClinicalPages"),
  "ScreeningsMonitorPage",
);
const ClinicalSettingsPage = named(
  () => import("./pages/hq/ClinicalPages"),
  "ClinicalSettingsPage",
);
const CentreRequestsPage = named(
  () => import("./pages/centre/CentreHome"),
  "CentreRequestsPage",
);
const CentreStockPage = named(
  () => import("./pages/centre/CentreHome"),
  "CentreStockPage",
);
const SellingListPage = named(
  () => import("./pages/centre/CentreHome"),
  "SellingListPage",
);
const LocationsPage = named(
  () => import("./pages/hq/LocationsPage"),
  "LocationsPage",
);
const RequestsPage = named(
  () => import("./pages/hq/RequestsPage"),
  "RequestsPage",
);
const CataloguePage = named(
  () => import("./pages/hq/CataloguePage"),
  "CataloguePage",
);
const ApprovalsPage = named(
  () => import("./pages/hq/ApprovalsPage"),
  "ApprovalsPage",
);
const AuditPage = named(() => import("./pages/hq/AuditPage"), "AuditPage");
const AgendaPage = named(() => import("./pages/centre/AgendaPage"), "AgendaPage");
const ChargesPage = named(() => import("./pages/centre/ChargesPage"), "ChargesPage");
const TelemedSummaryPage = named(() => import("./pages/hq/TelemedSummaryPage"), "TelemedSummaryPage");
const PublicBookingPage = named(() => import("./pages/public/PublicBookingPage"), "PublicBookingPage");
const AssistantQuestionsPage = named(() => import("./pages/hq/AssistantQuestionsPage"), "AssistantQuestionsPage");
const DealPage = named(() => import("./pages/hq/DealPage"), "DealPage");
const DealsPage = named(() => import("./pages/hq/DealsPage"), "DealsPage");
const BuyingPage = named(() => import("./pages/hq/BuyingPage"), "BuyingPage");
const ShopViewPage = named(() => import("./pages/hq/ShopViewPage"), "ShopViewPage");
const HqHome = named(() => import("./pages/hq/HqHome"), "HqHome");
const OfferEditorPage = named(
  () => import("./pages/hq/OfferEditorPage"),
  "OfferEditorPage",
);
const OfferPage = named(() => import("./pages/hq/OfferPage"), "OfferPage");
const SettingsPage = named(
  () => import("./pages/hq/SettingsPage"),
  "SettingsPage",
);
const UsersPage = named(() => import("./pages/hq/UsersPage"), "UsersPage");
const ClientFormPage = named(
  () => import("./pages/public/ClientFormPage"),
  "ClientFormPage",
);

/**
 * Tells the opening screen (/intro.js) that the app is ready to be shown, and who is here: it finishes its sequence,
 * shows "Ciao, Miko! · Entra" when the chime needs a click, and lifts away. Called again after signing in, when the
 * chime of the opening rings.
 */
function hidePreloader(info: { signedIn?: boolean; name?: string } = {}) {
  if (window.otoIntro?.ready) {
    window.otoIntro.ready(info);
    return;
  }
  const el = document.getElementById("oto-preloader");
  if (!el || el.dataset.leaving) return;
  el.dataset.leaving = "1";
  el.style.transition = "opacity .35s ease";
  el.style.opacity = "0";
  setTimeout(() => el.remove(), 400);
}

/** Routes auth problems from any request (MFA required, signed out) to the right screen. */
function AuthEvents() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  useEffect(() => {
    setAuthProblemHandler((code) => {
      void qc.invalidateQueries({ queryKey: ["session"] });
      if (code === "unauthenticated") navigate("/signin");
      else navigate("/mfa");
    });
  }, [navigate, qc]);
  return null;
}

function RequireAuth({
  panel,
  children,
}: {
  panel?: "hq" | "centre";
  children: ReactNode;
}) {
  const { data, isLoading } = useSession();
  const location = useLocation();
  const { hydrateFromServer } = useTheme();
  const ready = !isLoading;
  const mfaPending = !!data?.user && ((data.mfa?.enabled && !data.mfa.verified) || !!data.mfa?.enrolmentRequired);
  const signedIn = !!data?.user && !mfaPending;
  const firstName = greetName(data?.user?.name);
  useEffect(() => {
    if (ready) hidePreloader({ signedIn, name: firstName });
  }, [ready, signedIn, firstName]);
  useEffect(() => {
    if (!data?.user) return;
    // Bring the account's appearance to this device once signed in.
    fetch("/api/me/preferences", { credentials: "same-origin" })
      .then((r) => (r.ok ? r.json() : null))
      .then((p) => p && hydrateFromServer(p.preferences ?? {}, p.locale))
      .catch(() => undefined);
  }, [data?.user?.id, hydrateFromServer]);
  if (isLoading) return null;
  if (!data?.user)
    return (
      <Navigate
        to={`/signin?next=${encodeURIComponent(location.pathname + location.search)}`}
        replace
      />
    );
  if ((data.mfa?.enabled && !data.mfa.verified) || data.mfa?.enrolmentRequired)
    return <Navigate to="/mfa" replace />;
  if (panel === "hq" && !data.panels?.hq)
    return (
      <Navigate to={data.panels?.centre ? "/centre" : "/account"} replace />
    );
  if (panel === "centre" && !data.panels?.centre)
    return (
      <Navigate
        to={
          // The Owner reaches any shop screen by choosing the shop first, then lands on the page they wanted.
          data.owner
            ? `/hq/shop-view?next=${encodeURIComponent(location.pathname + location.search)}`
            : "/hq"
        }
        replace
      />
    );
  return <>{children}</>;
}

function Landing() {
  const { data, isLoading } = useSession();
  const signedIn = !!data?.user && !((data.mfa?.enabled && !data.mfa.verified) || data.mfa?.enrolmentRequired);
  const firstName = greetName(data?.user?.name);
  useEffect(() => {
    if (!isLoading) hidePreloader({ signedIn, name: firstName });
  }, [isLoading, signedIn, firstName]);
  if (isLoading) return null;
  if (!data?.user) return <Navigate to="/signin" replace />;
  return (
    <Navigate
      to={
        data.panels?.hq ? "/hq" : data.panels?.centre ? "/centre" : "/account"
      }
      replace
    />
  );
}

/** Shown while the signed-in shell loads for the first time (normally a fraction of a second). */
function ShellFallback() {
  return (
    <div className="grid min-h-dvh place-items-center" aria-busy="true">
      <span className="size-8 animate-spin rounded-full border-2 border-line border-t-accent" />
    </div>
  );
}

function PublicPage({ children }: { children: ReactNode }) {
  useEffect(() => hidePreloader({ signedIn: false }), []);
  return <>{children}</>;
}

export function App() {
  return (
    <BrowserRouter>
      <AuthEvents />
      <ErrorBoundary full>
      <Suspense fallback={<ShellFallback />}>
        <Routes>
          <Route path="/" element={<Landing />} />
          {/* A shop's booking page for patients (and the shop's tablet): no sign-in. */}
          <Route
            path="/prenota/:slug"
            element={
              <PublicPage>
                <PublicBookingPage />
              </PublicPage>
            }
          />
          {/* The public client form: no sign-in, for shop owners. */}
          <Route
            path="/modulo"
            element={
              <PublicPage>
                <ClientFormPage />
              </PublicPage>
            }
          />
          <Route
            path="/modulo/invito/:token"
            element={
              <PublicPage>
                <ClientFormPage />
              </PublicPage>
            }
          />
          <Route
            path="/modulo/:slug"
            element={
              <PublicPage>
                <ClientFormPage />
              </PublicPage>
            }
          />
          <Route
            path="/signin"
            element={
              <PublicPage>
                <SignInPage />
              </PublicPage>
            }
          />
          <Route
            path="/invite/:token"
            element={
              <PublicPage>
                <InvitePage />
              </PublicPage>
            }
          />
          <Route
            path="/mfa"
            element={
              <PublicPage>
                <MfaPage />
              </PublicPage>
            }
          />
          <Route
            path="/hq"
            element={
              <RequireAuth panel="hq">
                <AppShell />
              </RequireAuth>
            }
          >
            <Route index element={<HqHome />} />
            <Route path="buying" element={<BuyingPage />} />
            <Route path="shop-view" element={<ShopViewPage />} />
            <Route path="deals" element={<DealsPage />} />
            <Route path="deals/:id" element={<DealPage />} />
            <Route path="deals/:id/offers/new" element={<OfferEditorPage />} />
            <Route path="offers/:id" element={<OfferPage />} />
            <Route path="offers/:id/edit" element={<OfferEditorPage />} />
            <Route path="approvals" element={<ApprovalsPage />} />
            <Route path="locations" element={<LocationsPage />} />
            <Route path="locations/:id" element={<LocationsPage />} />
            <Route path="requests" element={<RequestsPage />} />
            <Route path="requests/:id" element={<RequestsPage />} />
            <Route path="catalogues" element={<CataloguePage />} />
            <Route path="users" element={<UsersPage />} />
            <Route path="settings" element={<SettingsPage />} />
            <Route path="audit" element={<AuditPage />} />
            <Route path="assistant" element={<AssistantQuestionsPage />} />
            <Route path="tele" element={<TeleDeskPage />} />
            <Route path="tele/:id" element={<TeleDeskPage />} />
            <Route path="screenings" element={<ScreeningsMonitorPage />} />
            <Route path="screenings/:id" element={<ScreeningsMonitorPage />} />
            <Route path="clinical" element={<ClinicalSettingsPage />} />
            <Route path="vision" element={<VisionHqPage />} />
            <Route path="vision/:id" element={<VisionHqPage />} />
            <Route path="screening112" element={<CheckupHqPage />} />
            <Route path="screening112/:id" element={<CheckupHqPage />} />
            <Route path="reservations" element={<ContractsPage />} />
            <Route path="reservations/:id" element={<ContractsPage />} />
            <Route path="sales" element={<SalesHqPage />} />
            <Route path="deliveries" element={<DeliveriesHqPage />} />
            <Route path="commissions" element={<CommissionsHqPage />} />
            <Route path="telemedicina" element={<TelemedSummaryPage />} />
            <Route path="commissions/payments" element={<CommissionPaymentsHqPage />} />
            <Route path="commissions/rules" element={<CommissionRulesHqPage />} />
            <Route path="*" element={<NotFound />} />
          </Route>
          <Route
            path="/centre"
            element={
              <RequireAuth panel="centre">
                <AppShell />
              </RequireAuth>
            }
          >
            <Route index element={<FacilityHome />} />
            <Route path="audiotest" element={<AudiotestPage />} />
            <Route path="audiotest/:id" element={<ScreeningPage />} />
            <Route path="audiotest/:id/test" element={<AudiotestRun />} />
            <Route path="patients" element={<PatientsPage />} />
            <Route path="patients/:id" element={<PatientsPage />} />
            <Route path="tele" element={<TelePage />} />
            <Route path="tele/:id" element={<TelePage />} />
            <Route path="vista" element={<VisionPage />} />
            <Route path="agenda" element={<AgendaPage />} />
            <Route path="incassi" element={<ChargesPage />} />
            <Route path="vista/:id" element={<VisionPage />} />
            <Route path="screening112" element={<CheckupPage />} />
            <Route path="screening112/:id" element={<CheckupPage />} />
            <Route path="screening112/:id/:testId" element={<CheckupRunPage />} />
            <Route path="reservations" element={<ReservationsPage />} />
            <Route path="reservations/:id" element={<ReservationsPage />} />
            <Route path="sales" element={<SalesPage />} />
            <Route path="deliveries" element={<DeliveriesPage />} />
            <Route path="commissions" element={<CommissionsPage />} />
            <Route path="requests" element={<CentreRequestsPage />} />
            <Route path="requests/:id" element={<CentreRequestsPage />} />
            <Route path="stock" element={<CentreStockPage />} />
            <Route path="listino" element={<SellingListPage />} />
            <Route path="*" element={<NotFound />} />
          </Route>
          <Route
            path="/account"
            element={
              <RequireAuth>
                <AppShell>
                  <AccountPage />
                </AppShell>
              </RequireAuth>
            }
          />
          <Route
            path="*"
            element={
              <PublicPage>
                <NotFound standalone />
              </PublicPage>
            }
          />
        </Routes>
      </Suspense>
      </ErrorBoundary>
    </BrowserRouter>
  );
}
