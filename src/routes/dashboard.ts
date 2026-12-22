import { Router } from "../http";
import { getDashboardOverview } from "../tools";

export function registerDashboard(router: Router) {
  router.get("/api/dashboard/overview", () => getDashboardOverview());
}
