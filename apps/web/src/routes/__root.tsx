import { Toaster } from "@ppal/ui/components/sonner";
import {
  createRootRouteWithContext,
  HeadContent,
  Link,
  Outlet,
  Scripts,
  useNavigate,
} from "@tanstack/react-router";
import { TanStackRouterDevtools } from "@tanstack/react-router-devtools";
import { createMiddleware } from "@tanstack/react-start";
import { evlogErrorHandler } from "evlog/nitro/v3";
import { useEffect } from "react";

import { AuthProvider } from "@/components/auth/auth-provider";
import { AppErrorPage, NotFoundPage } from "@/components/branded-status-page";
import { authClient } from "@/lib/auth-client";
import { serializeJsonLd } from "@/lib/json-ld";
import {
  SITE_ALTERNATE_NAMES,
  SITE_DESCRIPTION,
  SITE_LOGO_ICON_URL,
  SITE_LOGO_URL,
  SITE_NAME,
  SITE_ORIGIN,
  SITE_TITLE,
} from "@/lib/seo";

import appCss from "../index.css?url";

export type RouterAppContext = Record<string, unknown>;

const securityHeaders = createMiddleware().server(async ({ next }) => {
  // oxlint-disable-next-line node/callback-return -- headers are applied after the response resolves.
  const result = await next();
  const { headers } = result.response;
  headers.set("referrer-policy", "strict-origin-when-cross-origin");
  headers.set("x-content-type-options", "nosniff");
  headers.set("x-frame-options", "DENY");
  headers.set(
    "permissions-policy",
    "camera=(), microphone=(), geolocation=(), payment=()"
  );
  headers.set(
    "strict-transport-security",
    "max-age=31536000; includeSubDomains"
  );
  return result;
});

const TanStackLinkAdapter = ({
  href,
  ...props
}: {
  href: string;
  [key: string]: unknown;
}) => <Link to={href} {...props} />;

// Registers the shared worker on every page so an installed app gets the
// offline fallback, not only after notifications are enabled. Registering the
// same script again is a no-op, so the notification flow is unaffected.
const ServiceWorkerRegistration = () => {
  useEffect(() => {
    if (!import.meta.env.PROD || !("serviceWorker" in navigator)) {
      return;
    }
    const register = async () => {
      try {
        await navigator.serviceWorker.register("/sw.js");
      } catch {
        // Offline support is progressive; the site works without it.
      }
    };
    void register();
  }, []);
  return null;
};

const RootDocument = () => {
  const navigate = useNavigate();
  const authBaseURL =
    typeof window === "undefined" ? SITE_ORIGIN : window.location.origin;

  return (
    <html className="dark" lang="en">
      <head>
        <HeadContent />
      </head>
      <body className="min-h-screen bg-zinc-950 font-sans text-zinc-100 antialiased selection:bg-emerald-500 selection:text-black">
        <AuthProvider
          Link={TanStackLinkAdapter}
          authClient={authClient}
          basePaths={{ settings: "/dashboard" }}
          baseURL={authBaseURL}
          redirectTo="/dashboard"
          socialProviders={["google"]}
          viewPaths={{
            settings: { account: "settings", security: "settings" },
          }}
          navigate={({ to, replace }) => {
            void navigate({ replace, to });
          }}
        >
          <Outlet />
        </AuthProvider>
        <Toaster richColors />
        <ServiceWorkerRegistration />
        {import.meta.env.DEV ? (
          <TanStackRouterDevtools position="bottom-left" />
        ) : null}
        <Scripts />
      </body>
    </html>
  );
};

export const Route = createRootRouteWithContext<RouterAppContext>()({
  component: RootDocument,
  errorComponent: AppErrorPage,
  notFoundComponent: NotFoundPage,

  head: () => ({
    links: [
      {
        href: appCss,
        rel: "stylesheet",
      },
      {
        href: SITE_LOGO_ICON_URL,
        rel: "icon",
        type: "image/png",
      },
      {
        href: "/apple-touch-icon.png",
        rel: "apple-touch-icon",
      },
      {
        href: "/site.webmanifest",
        rel: "manifest",
      },
    ],
    meta: [
      {
        charSet: "utf-8",
      },
      {
        // interactive-widget: the Android keyboard resizes the layout, as on
        // iOS, so bottom-pinned inputs stay visible.
        content:
          "width=device-width, initial-scale=1, interactive-widget=resizes-content",
        name: "viewport",
      },
      {
        title: SITE_TITLE,
      },
      {
        content: SITE_DESCRIPTION,
        name: "description",
      },
      // The app is dark-only, so one theme color is correct for both schemes.
      {
        content: "#09090b",
        name: "theme-color",
      },
      { content: "dark", name: "color-scheme" },
      { content: "yes", name: "mobile-web-app-capable" },
      { content: "yes", name: "apple-mobile-web-app-capable" },
      { content: SITE_NAME, name: "apple-mobile-web-app-title" },
      // Opaque bar: dashboard pages don't pad for the status bar, so
      // black-translucent would put content under it.
      { content: "black", name: "apple-mobile-web-app-status-bar-style" },
    ],
    scripts: [
      {
        children: serializeJsonLd({
          "@context": "https://schema.org",
          "@graph": [
            {
              "@type": "Organization",
              "@id": `${SITE_ORIGIN}/#organization`,
              alternateName: SITE_ALTERNATE_NAMES,
              description: SITE_DESCRIPTION,
              logo: SITE_LOGO_URL,
              name: SITE_NAME,
              url: SITE_ORIGIN,
            },
            {
              "@type": "WebSite",
              "@id": `${SITE_ORIGIN}/#website`,
              alternateName: SITE_ALTERNATE_NAMES,
              description: SITE_DESCRIPTION,
              name: SITE_NAME,
              publisher: { "@id": `${SITE_ORIGIN}/#organization` },
              url: SITE_ORIGIN,
            },
          ],
        }),
        type: "application/ld+json",
      },
    ],
  }),

  server: {
    middleware: [securityHeaders, createMiddleware().server(evlogErrorHandler)],
  },
});
