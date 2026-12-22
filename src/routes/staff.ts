import { hashPassword } from "../auth";
import { addAudit, queryAll, queryOne, run } from "../db";
import { Router, bad, json } from "../http";
import { safeParse } from "../tools";
import { nowIso } from "../util";

const LOGIN_ROLES = ["admin", "manager", "staff", "none"];

function actorOf(user: any): string {
  return user?.name || "system";
}

function parseId(raw: string): number {
  const id = Number(raw);
  if (!Number.isInteger(id) || id <= 0) bad("Not found", 404);
  return id;
}

async function readBody(ctx: { body: <T = any>() => Promise<T> }): Promise<any> {
  const body = await ctx.body<any>();
  if (!body || typeof body !== "object" || Array.isArray(body)) bad("Invalid request body");
  return body;
}

function loginFor(employeeId: number) {
  const u = queryOne<any>(
    "SELECT id, email, role, active FROM users WHERE employee_id = ? ORDER BY id LIMIT 1",
    employeeId,
  );
  return u ? { user_id: u.id, email: u.email, role: u.role, active: u.active } : null;
}

function employeeWithLogin(id: number) {
  const employee = queryOne<any>("SELECT * FROM employees WHERE id = ?", id);
  if (!employee) return null;
  return { ...employee, login: loginFor(employee.id) };
}

function toActive(value: any): number {
  return value === true || value === 1 || value === "1" || value === "true" ? 1 : 0;
}

export function registerStaff(router: Router) {
  router.get(
    "/api/staff",
    () => {
      const employees = queryAll<any>("SELECT * FROM employees ORDER BY id");
      const users = queryAll<any>(
        "SELECT id, email, role, active, employee_id FROM users WHERE employee_id IS NOT NULL ORDER BY id",
      );
      const byEmployee = new Map<number, any>();
      for (const u of users) {
        if (!byEmployee.has(u.employee_id)) byEmployee.set(u.employee_id, u);
      }
      return {
        employees: employees.map((e) => {
          const u = byEmployee.get(e.id);
          return {
            ...e,
            login: u ? { user_id: u.id, email: u.email, role: u.role, active: u.active } : null,
          };
        }),
      };
    },
    { roles: ["admin", "manager"] },
  );

  router.post(
    "/api/staff",
    async (ctx) => {
      const body = await readBody(ctx);
      const name = String(body.name ?? "").trim();
      const role = String(body.role ?? "").trim();
      const department = String(body.department ?? "").trim();
      if (!name || !role || !department) bad("Name, role and department are required");

      const loginRole = body.login_role ?? "none";
      if (!LOGIN_ROLES.includes(loginRole)) bad("Invalid login role");
      const email = body.email ? String(body.email).trim() : null;

      let passwordHash: string | null = null;
      if (loginRole !== "none") {
        if (!email) bad("An email is required to create a login");
        const clash = queryOne<any>("SELECT id FROM users WHERE lower(email) = lower(?)", email);
        if (clash) bad("A user with that email already exists", 409);
        passwordHash = await hashPassword(body.password ? String(body.password) : "demo1234");
      }

      const actor = actorOf(ctx.user);
      const res = run(
        "INSERT INTO employees (name, role, department, phone, email, shift, status, hired_at, notes) VALUES (?,?,?,?,?,?,?,?,?)",
        name,
        role,
        department,
        body.phone ?? null,
        email,
        body.shift || "Morning",
        "active",
        nowIso(),
        body.notes ?? null,
      );

      if (loginRole !== "none" && passwordHash) {
        const user = run(
          "INSERT INTO users (name, email, password_hash, role, employee_id, active, created_at) VALUES (?,?,?,?,?,1,?)",
          name,
          email,
          passwordHash,
          loginRole,
          res.lastInsertRowid,
          nowIso(),
        );
        addAudit(actor, "user.created", "user", user.lastInsertRowid, {
          email,
          role: loginRole,
          employee_id: res.lastInsertRowid,
        });
      }
      addAudit(actor, "staff.created", "employee", res.lastInsertRowid, {
        name,
        role,
        department,
        login_role: loginRole,
      });
      return json({ employee: employeeWithLogin(res.lastInsertRowid) }, 201);
    },
    { roles: ["admin"] },
  );

  router.patch(
    "/api/staff/:id",
    async (ctx) => {
      const id = parseId(ctx.params.id);
      const existing = queryOne<any>("SELECT * FROM employees WHERE id = ?", id);
      if (!existing) bad("Employee not found", 404);
      const body = await readBody(ctx);

      if (body.status !== undefined && !["active", "on_leave"].includes(body.status)) {
        bad("Invalid employee status");
      }
      const loginRole = body.login_role;
      if (loginRole !== undefined && !LOGIN_ROLES.includes(loginRole)) bad("Invalid login role");

      const next = {
        name: body.name !== undefined ? String(body.name).trim() : existing.name,
        role: body.role !== undefined ? String(body.role).trim() : existing.role,
        department: body.department !== undefined ? String(body.department).trim() : existing.department,
        phone: body.phone !== undefined ? body.phone : existing.phone,
        email: body.email !== undefined ? (body.email ? String(body.email).trim() : null) : existing.email,
        shift: body.shift !== undefined ? body.shift : existing.shift,
        status: body.status !== undefined ? body.status : existing.status,
        notes: body.notes !== undefined ? body.notes : existing.notes,
      };
      if (!next.name || !next.role || !next.department) bad("Name, role and department are required");

      const linked = queryOne<any>("SELECT * FROM users WHERE employee_id = ? ORDER BY id LIMIT 1", id);
      const wantsLogin = loginRole === "admin" || loginRole === "manager" || loginRole === "staff";
      const loginActive = body.login_active === undefined ? undefined : toActive(body.login_active);

      let newUserHash: string | null = null;
      if (wantsLogin && !linked) {
        if (!next.email) bad("An email is required to create a login");
        const clash = queryOne<any>("SELECT id FROM users WHERE lower(email) = lower(?)", next.email);
        if (clash) bad("A user with that email already exists", 409);
        newUserHash = await hashPassword(body.password ? String(body.password) : "demo1234");
      }

      run(
        "UPDATE employees SET name = ?, role = ?, department = ?, phone = ?, email = ?, shift = ?, status = ?, notes = ? WHERE id = ?",
        next.name,
        next.role,
        next.department,
        next.phone,
        next.email,
        next.shift,
        next.status,
        next.notes,
        id,
      );

      const actor = actorOf(ctx.user);
      if (linked) {
        if (loginRole === "none") {
          if (linked.active !== 0) {
            run("UPDATE users SET active = 0 WHERE id = ?", linked.id);
            addAudit(actor, "user.updated", "user", linked.id, {
              email: linked.email,
              role: linked.role,
              active: 0,
              employee_id: id,
            });
          }
        } else if (loginRole !== undefined || loginActive !== undefined) {
          const newRole = wantsLogin ? loginRole : linked.role;
          const newActive =
            loginActive !== undefined
              ? loginActive
              : wantsLogin && loginRole !== undefined
                ? 1
                : linked.active;
          if (newRole !== linked.role || newActive !== linked.active || next.name !== linked.name) {
            run("UPDATE users SET role = ?, active = ?, name = ? WHERE id = ?", newRole, newActive, next.name, linked.id);
            addAudit(actor, "user.updated", "user", linked.id, {
              email: linked.email,
              role: newRole,
              active: newActive,
              employee_id: id,
            });
          }
        }
      } else if (wantsLogin && newUserHash) {
        const created = run(
          "INSERT INTO users (name, email, password_hash, role, employee_id, active, created_at) VALUES (?,?,?,?,?,?,?)",
          next.name,
          next.email,
          newUserHash,
          loginRole,
          id,
          loginActive !== undefined ? loginActive : 1,
          nowIso(),
        );
        addAudit(actor, "user.created", "user", created.lastInsertRowid, {
          email: next.email,
          role: loginRole,
          employee_id: id,
        });
      }

      addAudit(actor, "staff.updated", "employee", id, {
        name: next.name,
        role: next.role,
        status: next.status,
      });
      return { employee: employeeWithLogin(id) };
    },
    { roles: ["admin"] },
  );

  router.get(
    "/api/audit",
    (ctx) => {
      const raw = Number(ctx.url.searchParams.get("limit") || 50);
      const limit = Number.isFinite(raw) && raw > 0 ? Math.min(Math.floor(raw), 500) : 50;
      const entries = queryAll<any>("SELECT * FROM audit_log ORDER BY id DESC LIMIT ?", limit).map((entry) => ({
        ...entry,
        detail: entry.detail ? safeParse(entry.detail) : null,
      }));
      return { entries };
    },
    { roles: ["admin", "manager"] },
  );
}
