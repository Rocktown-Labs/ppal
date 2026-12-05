import { createFileRoute } from "@tanstack/react-router";

import { DashboardLayout } from "@/components/dashboard-layout";
import { requireDashboardSession } from "@/lib/auth/require-dashboard-session";
import { noIndexMeta } from "@/lib/seo";

export const Route = createFileRoute("/communities")({
  ssr: false,
  beforeLoad: ({ location }) => requireDashboardSession(location.pathname),
  head: () => ({ meta: [noIndexMeta] }),
  component: DashboardLayout,
});
