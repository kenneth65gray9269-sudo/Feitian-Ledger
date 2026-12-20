import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createRootRoute, HeadContent, Outlet, Scripts } from "@tanstack/react-router";
import { Toaster } from "sonner";
import { AuthProvider } from "@/lib/auth/provider";
import { PreviewHostBridge } from "@/components/preview-host-bridge";
import { PersistHydrate } from "@/components/persist-hydrate";
import { PwaRegister } from "@/components/pwa-register";
import { LiveWatch } from "@/components/live-watch";
import { BrandHead } from "@/components/brand-head";
import { DeviceLockHost } from "@/components/device-lock";
import appCss from "../styles.css?url";

const APP_NAME = "FEITIAN LEDGER";
const queryClient = new QueryClient({
  defaultOptions: { queries: { refetchOnWindowFocus: false } },
});

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1, viewport-fit=cover" },
      { title: APP_NAME },
      { name: "description", content: "FEITIAN LEDGER — Hardware-gated multi-chain vault for Feitian BioPass K49." },
      { name: "theme-color", content: "#06090e" },
      { name: "apple-mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-status-bar-style", content: "black-translucent" },
      { name: "apple-mobile-web-app-title", content: APP_NAME },
      { name: "mobile-web-app-capable", content: "yes" },
      { name: "format-detection", content: "telephone=no" },
    ],
    links: [
      { rel: "icon", type: "image/svg+xml", href: "/favicon.svg" },
      { rel: "icon", type: "image/png", sizes: "192x192", href: "/icon-192.png" },
      { rel: "stylesheet", href: appCss },
      { rel: "manifest", href: "/manifest.webmanifest" },
      { rel: "apple-touch-icon", sizes: "180x180", href: "/apple-touch-icon.png" },
      { rel: "apple-touch-icon-precomposed", sizes: "180x180", href: "/apple-touch-icon.png" },
      { rel: "apple-touch-startup-image", href: "/apple-splash.png" },
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;500;600&family=Poppins:wght@400;500;600;700&family=Space+Grotesk:wght@500;600;700&display=swap",
      },
    ],
  }),
  component: RootDocument,
});

function RootDocument() {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <HeadContent />
      </head>
      <body>
        <PreviewHostBridge />
        <AuthProvider>
          <QueryClientProvider client={queryClient}>
            <PersistHydrate />
            <BrandHead />
            <PwaRegister />
            <LiveWatch />
            <DeviceLockHost />
            <Outlet />
            <Toaster
              theme="dark"
              position="top-center"
              offset={{ top: "calc(var(--safe-top) + 12px)" }}
              toastOptions={{
                style: {
                  background: "#0b111c",
                  color: "#ffffff",
                  border: "1px solid rgba(5, 209, 140, 0.35)",
                },
              }}
            />
          </QueryClientProvider>
        </AuthProvider>
        <Scripts />
      </body>
    </html>
  );
}
