import { createFileRoute } from "@tanstack/react-router";

import { DashboardLayout } from "@/components/dashboard-layout";
import { requireDashboardSession } from "@/lib/auth/require-dashboard-session";
import { noIndexMeta } from "@/lib/seo";

export const Route = createFileRoute("/dashboard")({
  ssr: false,
  head: () => ({ meta: [noIndexMeta] }),
  beforeLoad: ({ location }) => requireDashboardSession(location.pathname),
  component: DashboardLayout,
});
