import { Router, bad, json } from "../http";
import {
  createReservation,
  createRoom,
  findAvailableRooms,
  getReservation,
  getRoomsWithAvailability,
  listReservations,
  updateReservation,
  updateRoom,
} from "../tools";
import { today } from "../util";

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

export function registerHotel(router: Router) {
  router.get("/api/hotel/rooms", (ctx) => {
    const q = ctx.url.searchParams;
    const checkIn = q.get("check_in") || undefined;
    const checkOut = q.get("check_out") || undefined;
    const guestsRaw = q.get("guests");
    const guestsNum = guestsRaw ? Number(guestsRaw) : undefined;
    const guests = guestsNum && Number.isFinite(guestsNum) && guestsNum > 0 ? Math.floor(guestsNum) : undefined;
    return { rooms: getRoomsWithAvailability(checkIn, checkOut, guests) };
  });

  router.post(
    "/api/hotel/rooms",
    async (ctx) => {
      const body = await readBody(ctx);
      const room = createRoom(body, actorOf(ctx.user));
      return json({ room }, 201);
    },
    { roles: ["admin", "manager"] },
  );

  router.patch(
    "/api/hotel/rooms/:id",
    async (ctx) => {
      const id = parseId(ctx.params.id);
      const body = await readBody(ctx);
      const room = updateRoom(id, body, actorOf(ctx.user));
      return { room };
    },
    { roles: ["admin", "manager"] },
  );

  router.get("/api/hotel/availability", (ctx) => {
    const q = ctx.url.searchParams;
    const checkIn = q.get("check_in");
    const checkOut = q.get("check_out");
    if (!checkIn || !checkOut) bad("check_in and check_out are required");
    const guestsRaw = q.get("guests");
    const guestsNum = guestsRaw ? Number(guestsRaw) : 1;
    const guests = Number.isFinite(guestsNum) && guestsNum > 0 ? Math.floor(guestsNum) : 1;
    return { rooms: findAvailableRooms(checkIn, checkOut, guests) };
  });

  router.get("/api/hotel/reservations", (ctx) => {
    const q = ctx.url.searchParams;
    const status = q.get("status") || undefined;
    const search = q.get("q") || undefined;
    return { reservations: listReservations({ status, q: search }) };
  });

  router.post("/api/hotel/reservations", async (ctx) => {
    const body = await readBody(ctx);
    const reservation = createReservation({
      ...body,
      source: body.source || "dashboard",
      actor: actorOf(ctx.user),
    });
    return json({ reservation }, 201);
  });

  router.get("/api/hotel/reservations/:id", (ctx) => {
    const id = parseId(ctx.params.id);
    const reservation = getReservation(id);
    if (!reservation) bad("Reservation not found", 404);
    return { reservation };
  });

  router.patch("/api/hotel/reservations/:id", async (ctx) => {
    const id = parseId(ctx.params.id);
    const body = await readBody(ctx);
    const reservation = updateReservation(id, body, actorOf(ctx.user));
    return { reservation };
  });

  router.get("/api/hotel/calendar", (ctx) => {
    const monthParam = ctx.url.searchParams.get("month");
    const month = monthParam || today().slice(0, 7);
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) bad("Month must be formatted as YYYY-MM");
    const [yearStr, monthStr] = month.split("-");
    const year = Number(yearStr);
    const monthNum = Number(monthStr);
    const start = `${month}-01`;
    const nextStart = monthNum === 12
      ? `${year + 1}-01-01`
      : `${year}-${String(monthNum + 1).padStart(2, "0")}-01`;
    const reservations = listReservations({ limit: 1000 })
      .filter((r) => r.check_in < nextStart && r.check_out > start)
      .sort((a, b) => String(a.check_in).localeCompare(String(b.check_in)) || a.id - b.id);
    return { reservations };
  });
}
