import { addAudit, queryOne, run } from "./db";
import { HttpError } from "./http";
import type { Role, User } from "./types";
import { nowIso } from "./util";

const SESSION_DAYS = 7;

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
  const token = crypto.randomUUID().replace(/-/g, "") + crypto.randomUUID().replace(/-/g, "");
  const expires = new Date(Date.now() + SESSION_DAYS * 86400000).toISOString();
  run("INSERT INTO sessions (token, user_id, created_at, expires_at) VALUES (?,?,?,?)", token, row.id, nowIso(), expires);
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
  return row ? publicUser(row) : null;
}

export function requireRole(user: User | null, roles: Role[]): User {
  if (!user) throw new HttpError(401, "Please sign in to continue");
  if (!roles.includes(user.role)) throw new HttpError(403, "Your role does not allow this action");
  return user;
}

export function actorName(user: User | null): string {
  return user?.name || "system";
}
