import { Router } from "../http";
import { login, logout, tokenFromRequest, userFromToken } from "../auth";
import { nowIso } from "../util";

export function registerAuth(router: Router) {
  router.get("/api/health", () => ({ ok: true, app: "Palmcourt OS", time: nowIso() }), { public: true });

  router.post(
    "/api/auth/login",
    async (ctx) => {
      const body = await ctx.body<{ email?: string; password?: string }>();
      if (!body.email || !body.password) return new Response(JSON.stringify({ error: "Email and password are required" }), { status: 400, headers: { "Content-Type": "application/json" } });
      const result = await login(body.email, body.password);
      if (!result) return Response.json({ error: "Incorrect email or password" }, { status: 401 });
      const isProd = process.env.NODE_ENV === "production";
      return new Response(JSON.stringify({ token: result.token, user: result.user }), {
        status: 200,
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Set-Cookie": `pc_session=${encodeURIComponent(result.token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${7 * 86400}${isProd ? "; Secure" : ""}`,
        },
      });
    },
    { public: true },
  );

  router.post("/api/auth/logout", (ctx) => {
    const token = tokenFromRequest(ctx.req);
    if (token) logout(token);
    return new Response(JSON.stringify({ ok: true }), {
      headers: { "Content-Type": "application/json", "Set-Cookie": "pc_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0" },
    });
  });

  router.get("/api/auth/me", (ctx) => ({ user: ctx.user }));
}
