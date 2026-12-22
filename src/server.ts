import { existsSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { db, seedDatabase } from "./db";
import { Router } from "./http";
import { tokenFromRequest, userFromToken } from "./auth";
import { registerAuth } from "./routes/auth";
import { registerHotel } from "./routes/hotel";
import { registerRestaurant } from "./routes/restaurant";
import { registerCustomers } from "./routes/customers";
import { registerStaff } from "./routes/staff";
import { registerDashboard } from "./routes/dashboard";
import { registerInbox } from "./routes/inbox";
import { registerWhatsapp } from "./routes/whatsapp";
import { registerCalls } from "./routes/calls";
import { registerSocial } from "./routes/social";
import { registerSettings } from "./routes/settings";
import { tickSocialScheduler } from "./social/generator";

await seedDatabase();

const router = new Router();
registerAuth(router);
registerHotel(router);
registerRestaurant(router);
registerCustomers(router);
registerStaff(router);
registerDashboard(router);
registerInbox(router);
registerWhatsapp(router);
registerCalls(router);
registerSocial(router);
registerSettings(router);

const DIST = resolve(import.meta.dir, "../dist");
const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".ico": "image/x-icon",
  ".json": "application/json",
  ".woff2": "font/woff2",
  ".map": "application/json",
};

export async function fetchHandler(req: Request): Promise<Response> {
  const url = new URL(req.url);

  if (url.pathname.startsWith("/api/")) {
    const user = userFromToken(tokenFromRequest(req));
    const res = await router.handle(req, url, user);
    if (res) return res;
    return Response.json({ error: "Not found" }, { status: 404 });
  }

  if (req.method !== "GET" && req.method !== "HEAD") return new Response("Method not allowed", { status: 405 });

  const clean = decodeURIComponent(url.pathname);
  let filePath = join(DIST, clean === "/" ? "index.html" : clean);
  if (!filePath.startsWith(DIST)) return new Response("Forbidden", { status: 403 });
  if (!existsSync(filePath) || statSync(filePath).isDirectory()) {
    filePath = join(DIST, "index.html");
  }
  if (!existsSync(filePath)) {
    return new Response("Palmcourt OS — frontend not built yet. Run: bun run build", {
      status: 200,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  }
  const ext = filePath.slice(filePath.lastIndexOf("."));
  const file = Bun.file(filePath);
  return new Response(file, { headers: { "Content-Type": MIME[ext] || "application/octet-stream" } });
}

if (import.meta.main) {
  const port = Number(process.env.PORT || 3000);
  const server = Bun.serve({ port, fetch: fetchHandler });
  console.log(`\n  Palmcourt OS running at http://localhost:${port}\n`);
  setInterval(() => {
    try {
      tickSocialScheduler();
    } catch (err) {
      console.error("[scheduler]", err);
    }
  }, 60_000);
  // graceful shutdown for tests/dev
  process.on("SIGINT", () => {
    server.stop(true);
    process.exit(0);
  });
}

export { db };
