import { Router, bad, json } from "../http";
import {
  checkTableAvailability,
  createMenuCategory,
  createMenuItem,
  createOrder,
  createTableReservation,
  getMenu,
  getOrder,
  listOrders,
  listTableReservations,
  listTables,
  updateMenuItem,
  updateOrderStatus,
  updateTableReservation,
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

export function registerRestaurant(router: Router) {
  router.get("/api/restaurant/menu", () => ({ categories: getMenu() }));

  router.post(
    "/api/restaurant/menu/categories",
    async (ctx) => {
      const body = await readBody(ctx);
      const category = createMenuCategory(body, actorOf(ctx.user));
      return json({ category }, 201);
    },
    { roles: ["admin", "manager"] },
  );

  router.post(
    "/api/restaurant/menu/items",
    async (ctx) => {
      const body = await readBody(ctx);
      const item = createMenuItem(body, actorOf(ctx.user));
      return json({ item }, 201);
    },
    { roles: ["admin", "manager"] },
  );

  router.patch(
    "/api/restaurant/menu/items/:id",
    async (ctx) => {
      const id = parseId(ctx.params.id);
      const body = await readBody(ctx);
      const item = updateMenuItem(id, body, actorOf(ctx.user));
      return { item };
    },
    { roles: ["admin", "manager"] },
  );

  router.get("/api/restaurant/tables", () => ({ tables: listTables() }));

  router.get("/api/restaurant/table-availability", (ctx) => {
    const q = ctx.url.searchParams;
    const date = q.get("date");
    const time = q.get("time");
    if (!date || !time) bad("date and time are required");
    const partyRaw = q.get("party_size");
    const party = partyRaw ? Number(partyRaw) : 2;
    const partySize = Number.isFinite(party) && party > 0 ? Math.floor(party) : 2;
    return { tables: checkTableAvailability(date, time, partySize) };
  });

  router.get("/api/restaurant/orders", (ctx) => {
    const q = ctx.url.searchParams;
    const status = q.get("status") || undefined;
    const search = q.get("q") || undefined;
    const date = q.get("date") || undefined;
    return { orders: listOrders({ status, q: search, date }) };
  });

  router.post("/api/restaurant/orders", async (ctx) => {
    const body = await readBody(ctx);
    const order = createOrder({
      ...body,
      source: body.source || "dashboard",
      actor: actorOf(ctx.user),
    });
    return json({ order }, 201);
  });

  router.get("/api/restaurant/orders/:id", (ctx) => {
    const id = parseId(ctx.params.id);
    const order = getOrder(id);
    if (!order) bad("Order not found", 404);
    return { order };
  });

  router.patch("/api/restaurant/orders/:id", async (ctx) => {
    const id = parseId(ctx.params.id);
    const body = await readBody(ctx);
    if (!body.status) bad("Status is required");
    const order = updateOrderStatus(id, body.status, actorOf(ctx.user));
    return { order };
  });

  router.get("/api/restaurant/table-reservations", (ctx) => {
    const q = ctx.url.searchParams;
    const date = q.get("date") || undefined;
    const status = q.get("status") || undefined;
    return { reservations: listTableReservations({ date, status }) };
  });

  router.post("/api/restaurant/table-reservations", async (ctx) => {
    const body = await readBody(ctx);
    if (body.table_id && body.date && body.time) {
      const partyNum = Number(body.party_size || 2);
      const party = Number.isFinite(partyNum) && partyNum > 0 ? Math.floor(partyNum) : 2;
      const target = checkTableAvailability(body.date, body.time, party).find(
        (t: any) => t.id === Number(body.table_id),
      );
      if (target && !target.available) {
        bad(`Table ${target.name} is not available for ${party} at ${body.time} on ${body.date}`, 409);
      }
    }
    const reservation = createTableReservation({
      ...body,
      source: body.source || "dashboard",
      actor: actorOf(ctx.user),
    });
    return json({ reservation }, 201);
  });

  router.patch("/api/restaurant/table-reservations/:id", async (ctx) => {
    const id = parseId(ctx.params.id);
    const body = await readBody(ctx);
    const reservation = updateTableReservation(id, body, actorOf(ctx.user));
    return { reservation };
  });
}
