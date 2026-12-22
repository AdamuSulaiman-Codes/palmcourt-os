import { fetchHandler } from "../src/server";

function handle(req: Request): Promise<Response> {
  const url = new URL(req.url);
  if (url.pathname === "/api/index" && url.searchParams.has("__path")) {
    const sub = url.searchParams.get("__path") || "";
    url.searchParams.delete("__path");
    url.pathname = `/api/${sub.replace(/^\/+/, "")}`;
    const forwarded = new Request(url.toString(), req);
    return fetchHandler(forwarded);
  }
  return fetchHandler(req);
}

export const GET = handle;
export const POST = handle;
export const PUT = handle;
export const PATCH = handle;
export const DELETE = handle;
export const HEAD = handle;
export const OPTIONS = handle;
