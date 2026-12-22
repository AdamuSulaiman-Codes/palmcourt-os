import { fetchHandler } from "../src/server";

const handle = (req: Request) => fetchHandler(req);

export const GET = handle;
export const POST = handle;
export const PUT = handle;
export const PATCH = handle;
export const DELETE = handle;
export const HEAD = handle;
export const OPTIONS = handle;
