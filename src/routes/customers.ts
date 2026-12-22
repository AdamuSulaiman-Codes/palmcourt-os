import { addAudit } from "../db";
import { Router, bad, json } from "../http";
import {
  getCustomerProfile,
  listCustomers,
  updateCustomer,
  upsertCustomer,
} from "../tools";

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

export function registerCustomers(router: Router) {
  router.get("/api/customers", (ctx) => {
    const q = ctx.url.searchParams.get("q") || undefined;
    return { customers: listCustomers(q) };
  });

  router.get("/api/customers/:id", (ctx) => {
    const id = parseId(ctx.params.id);
    const profile = getCustomerProfile(id);
    if (!profile) bad("Customer not found", 404);
    return { profile };
  });

  router.post("/api/customers", async (ctx) => {
    const body = await readBody(ctx);
    if (!body.name && !body.phone && !body.email) bad("Name, phone or email is required");
    const tags = Array.isArray(body.tags) ? body.tags.join(",") : body.tags;
    const id = upsertCustomer({
      name: body.name,
      phone: body.phone,
      email: body.email,
      notes: body.notes ?? null,
      tags: tags ?? null,
    });
    const profile = getCustomerProfile(id);
    const customer = profile!.customer;
    addAudit(actorOf(ctx.user), "customer.created", "customer", id, { name: customer.name });
    return json({ customer }, 201);
  });

  router.patch("/api/customers/:id", async (ctx) => {
    const id = parseId(ctx.params.id);
    const body = await readBody(ctx);
    const patch = { ...body };
    if (Array.isArray(patch.tags)) patch.tags = patch.tags.join(",");
    const customer = updateCustomer(id, patch, actorOf(ctx.user));
    return { customer };
  });
}
