import { createHmac, timingSafeEqual } from "node:crypto";
import { addAudit, queryOne, run } from "./db";
import { HttpError } from "./http";
import type { Role, User } from "./types";
import { nowIso } from "./util";

const SESSION_DAYS = 7;

function sessionSecret(): string {
  return process.env.SESSION_SECRET || process.env.LLM_API_KEY || "palmcourt-os-session-signing-key-v1";
}

function signSessionToken(payload: { uid: number; email: string; exp: number }): string {
  const data = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = createHmac("sha256", sessionSecret()).update(data).digest("base64url");
  return `v1.${data}.${sig}`;
}

function verifySessionToken(token: string): { uid: number; email: string; exp: number } | null {
  if (!token.startsWith("v1.")) return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [, data, sig] = parts;
  const expected = createHmac("sha256", sessionSecret()).update(data).digest("base64url");
  try {
    const a = Buffer.from(sig, "utf8");
    const b = Buffer.from(expected, "utf8");
    if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
    const parsed = JSON.parse(Buffer.from(data, "base64url").toString("utf8"));
    if (!parsed || typeof parsed.email !== "string" || typeof parsed.exp !== "number") return null;
    if (parsed.exp <= Date.now()) return null;
    return parsed;
  } catch {
    return null;
  }
}

export async function hashPassword(pw: string): Promise<string> {
  return Bun.password.hash(pw, { algorithm: "argon2id" });
}

export async function verifyPassword(pw: string, hash: string): Promise<boolean> {
  try {
    return await Bun.password.verify(pw, hash);
  } catch {
    return false;
  }
}

export function publicUser(u: any): User {
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    role: u.role as Role,
    employee_id: u.employee_id ?? null,
    active: u.active ?? 1,
  };
}

export async function login(email: string, password: string): Promise<{ token: string; user: User } | null> {
  const row = queryOne<any>("SELECT * FROM users WHERE lower(email) = lower(?) AND active = 1", email.trim());
  if (!row) return null;
  const ok = await verifyPassword(password, row.password_hash);
  if (!ok) return null;
  const expMs = Date.now() + SESSION_DAYS * 86400000;
  const token = signSessionToken({ uid: Number(row.id), email: String(row.email), exp: expMs });
  const expires = new Date(expMs).toISOString();
  run(
    "INSERT OR REPLACE INTO sessions (token, user_id, created_at, expires_at) VALUES (?,?,?,?)",
    token,
    row.id,
    nowIso(),
    expires,
  );
  addAudit(row.name, "auth.login", "user", row.id, { role: row.role });
  return { token, user: publicUser(row) };
}

export function logout(token: string) {
  run("DELETE FROM sessions WHERE token = ?", token);
}

export function tokenFromRequest(req: Request): string | null {
  const header = req.headers.get("authorization");
  if (header && header.toLowerCase().startsWith("bearer ")) return header.slice(7).trim();
  const cookie = req.headers.get("cookie");
  if (cookie) {
    const match = cookie.match(/(?:^|;\s*)pc_session=([^;]+)/);
    if (match) return decodeURIComponent(match[1]);
  }
  return null;
}

export function userFromToken(token: string | null): User | null {
  if (!token) return null;
  const row = queryOne<any>(
    `SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.token = ? AND s.expires_at > ? AND u.active = 1`,
    token,
    nowIso(),
  );
  if (row) return publicUser(row);

  // Stateless fallback for multi-instance serverless deployments (e.g. Vercel)
  const verified = verifySessionToken(token);
  if (!verified) return null;
  const userRow = queryOne<any>("SELECT * FROM users WHERE lower(email) = lower(?) AND active = 1", verified.email);
  return userRow ? publicUser(userRow) : null;
}

export function requireRole(user: User | null, roles: Role[]): User {
  if (!user) throw new HttpError(401, "Please sign in to continue");
  if (!roles.includes(user.role)) throw new HttpError(403, "Your role does not allow this action");
  return user;
}

export function actorName(user: User | null): string {
  return user?.name || "system";
}
