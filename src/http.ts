import type { Role, User } from "./types";

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export function json(data: unknown, status = 200, headers?: Record<string, string>): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", ...(headers ?? {}) },
  });
}

export function bad(message: string, status = 400): never {
  throw new HttpError(status, message);
}

export interface Ctx {
  req: Request;
  url: URL;
  params: Record<string, string>;
  user: User | null;
  body<T = any>(): Promise<T>;
}

export type Handler = (ctx: Ctx) => unknown | Promise<unknown>;

interface Route {
  method: string;
  parts: string[];
  handler: Handler;
  isPublic: boolean;
  roles?: Role[];
}

export class Router {
  private routes: Route[] = [];

  add(method: string, path: string, handler: Handler, opts: { public?: boolean; roles?: Role[] } = {}) {
    this.routes.push({
      method: method.toUpperCase(),
      parts: path.split("/").filter(Boolean),
      handler,
      isPublic: !!opts.public,
      roles: opts.roles,
    });
  }

  get(path: string, handler: Handler, opts?: { public?: boolean; roles?: Role[] }) {
    this.add("GET", path, handler, opts);
  }
  post(path: string, handler: Handler, opts?: { public?: boolean; roles?: Role[] }) {
    this.add("POST", path, handler, opts);
  }
  patch(path: string, handler: Handler, opts?: { public?: boolean; roles?: Role[] }) {
    this.add("PATCH", path, handler, opts);
  }
  delete(path: string, handler: Handler, opts?: { public?: boolean; roles?: Role[] }) {
    this.add("DELETE", path, handler, opts);
  }

  async handle(req: Request, url: URL, user: User | null): Promise<Response | null> {
    const reqParts = url.pathname.split("/").filter(Boolean);
    let pathMatched = false;
    for (const route of this.routes) {
      if (route.parts.length !== reqParts.length) continue;
      const params: Record<string, string> = {};
      let matched = true;
      for (let i = 0; i < route.parts.length; i++) {
        const p = route.parts[i];
        if (p.startsWith(":")) params[p.slice(1)] = decodeURIComponent(reqParts[i]);
        else if (p !== reqParts[i]) {
          matched = false;
          break;
        }
      }
      if (!matched) continue;
      pathMatched = true;
      if (route.method !== req.method.toUpperCase()) continue;
      try {
        if (!route.isPublic && !user) throw new HttpError(401, "Please sign in to continue");
        if (route.roles && (!user || !route.roles.includes(user.role))) {
          throw new HttpError(403, "Your role does not allow this action");
        }
        let cachedBody: any = null;
        const ctx: Ctx = {
          req,
          url,
          params,
          user,
          body: async <T = any>() => {
            if (cachedBody !== null) return cachedBody as T;
            try {
              cachedBody = await req.json();
              return cachedBody as T;
            } catch {
              throw new HttpError(400, "Invalid JSON body");
            }
          },
        };
        const result = await route.handler(ctx);
        if (result instanceof Response) return result;
        return json(result ?? { ok: true });
      } catch (err) {
        if (err instanceof HttpError) return json({ error: err.message }, err.status);
        console.error("[api]", route.method, url.pathname, err);
        const message = err instanceof Error ? err.message : "Something went wrong";
        return json({ error: message }, 500);
      }
    }
    if (pathMatched) return json({ error: "Method not allowed" }, 405);
    return null;
  }
}
