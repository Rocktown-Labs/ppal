import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/dashboard/communities")({
  beforeLoad: () => {
    throw redirect({ to: "/communities", replace: true });
  },
});
