import "@fontsource-variable/inter";
import "@fontsource-variable/manrope";
import "@fontsource-variable/plus-jakarta-sans";
import "@fontsource-variable/geist";
import "./styles/index.css";
import "./lib/i18n";
import {
  MutationCache,
  QueryCache,
  QueryClient,
  QueryClientProvider,
} from "@tanstack/react-query";
import { LazyMotion, domMax } from "motion/react";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { Toaster, toast } from "sonner";
import { ConfirmProvider } from "./components/ui/overlay";
import { TooltipProvider } from "./components/ui/misc";
import { ApiError } from "./lib/api";
import i18n from "./lib/i18n";
import { ThemeProvider, useTheme } from "./lib/theme";
import { App } from "./App";
import { installStaleVersionReload } from "./lib/reload";

installStaleVersionReload();

const queryClient = new QueryClient({
  queryCache: new QueryCache({
    onError: (err) => {
      if (err instanceof ApiError && err.status === 0)
        toast.error(err.message, { id: "network" });
    },
  }),
  mutationCache: new MutationCache({
    onError: (err, _vars, _ctx, mutation) => {
      // Forms handle their own field errors; everything else gets a toast.
      if (mutation.options.meta?.silent) return;
      const e = err as ApiError;
      if (
        e instanceof ApiError &&
        e.code === "invalid" &&
        e.fields &&
        Object.keys(e.fields).length
      )
        return;
      // A patient whose details or signed form are missing: say so in the person's language.
      if (e instanceof ApiError && (e.code === "patient_not_ready" || e.code === "patient_incomplete")) {
        toast.warning(i18n.t("identity.notReadyToast"));
        return;
      }
      toast.error(e.message || i18n.t("errors.generic"));
    },
  }),
  defaultOptions: {
    queries: {
      retry: (count, err) =>
        !(err instanceof ApiError && err.status >= 400 && err.status < 500) &&
        count < 2,
      refetchOnWindowFocus: true,
      staleTime: 15_000,
    },
  },
});

declare module "@tanstack/react-query" {
  interface Register {
    mutationMeta: { silent?: boolean };
  }
}

// The animation features ship with the app itself. Loading them later meant that, if that small file failed to
// arrive (a slow connection, or a page left open across an update), pages stayed invisible: a "blank screen".
const motionFeatures = domMax;

function ThemedToaster() {
  const { resolvedMode } = useTheme();
  return (
    <Toaster
      theme={resolvedMode}
      position="bottom-right"
      richColors
      closeButton
      offset={{ bottom: "112px", right: "20px" }}
      mobileOffset={{ bottom: "104px" }}
      toastOptions={{ className: "font-sans" }}
    />
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ThemeProvider>
      <LazyMotion features={motionFeatures}>
        <QueryClientProvider client={queryClient}>
          <TooltipProvider>
            <ConfirmProvider>
              <App />
              <ThemedToaster />
            </ConfirmProvider>
          </TooltipProvider>
        </QueryClientProvider>
      </LazyMotion>
    </ThemeProvider>
  </StrictMode>,
);
