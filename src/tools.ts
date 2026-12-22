import { addAudit, queryAll, queryOne, run } from "./db";
import { bad } from "./http";
import { addDays, makeCode, nightsBetween, nowIso, today } from "./util";

const ACTIVE_RES = ["pending", "confirmed", "checked_in"];
const ISO_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

function normPhone(p?: string | null): string {
  return (p ?? "").replace(/[^\d+]/g, "");
}

function dateRangeError(checkIn: string, checkOut: string) {
  if (!ISO_RE.test(checkIn) || !ISO_RE.test(checkOut)) bad("Dates must be in YYYY-MM-DD format");
  if (checkOut <= checkIn) bad("Check-out must be after check-in");
}

// ---------------- ROOMS & HOTEL ----------------

export function getRoomById(id: number) {
  return queryOne<any>("SELECT * FROM rooms WHERE id = ?", id);
}

export function getRoomByNumber(number: string) {
  return queryOne<any>("SELECT * FROM rooms WHERE number = ?", number);
}

export function listRooms(): any[] {
  return queryAll<any>("SELECT * FROM rooms ORDER BY floor, number");
}

export function getRoomsWithAvailability(checkIn?: string, checkOut?: string, guests?: number): any[] {
  const rooms = listRooms();
  if (!checkIn || !checkOut) {
    return rooms.map((r) => ({ ...r, available: r.status !== "maintenance" }));
  }
  dateRangeError(checkIn, checkOut);
  return rooms.map((r) => {
    const overlap = queryOne<{ c: number }>(
      `SELECT COUNT(*) as c FROM reservations
       WHERE room_id = ? AND status IN ('pending','confirmed','checked_in')
         AND check_in < ? AND check_out > ?`,
      r.id, checkOut, checkIn,
    )!.c;
    const ok = overlap === 0 && r.status !== "maintenance" && (!guests || r.capacity >= guests);
    return { ...r, available: ok };
  });
}

export function findAvailableRooms(checkIn: string, checkOut: string, guests = 1): any[] {
  return getRoomsWithAvailability(checkIn, checkOut, guests)
    .filter((r) => r.available)
    .sort((a, b) => a.rate - b.rate);
}

export interface CreateReservationInput {
  room_id?: number | null;
  room_type?: string | null;
  guest_name: string;
  phone?: string | null;
  email?: string | null;
  check_in: string;
  check_out: string;
  guests?: number;
  status?: string;
  source?: string;
  notes?: string;
  actor?: string;
}

export function createReservation(input: CreateReservationInput): any {
  const checkIn = input.check_in;
  const checkOut = input.check_out;
  dateRangeError(checkIn, checkOut);
  const guests = Math.max(1, Number(input.guests || 1));
  if (!input.guest_name || !input.guest_name.trim()) bad("Guest name is required");

  let room: any = null;
  if (input.room_id) {
    room = getRoomById(Number(input.room_id));
    if (!room) bad("Room not found", 404);
    if (room.status === "maintenance") bad(`Room ${room.number} is out of service`);
    const overlap = queryOne<{ c: number }>(
      `SELECT COUNT(*) as c FROM reservations
       WHERE room_id = ? AND status IN ('pending','confirmed','checked_in')
         AND check_in < ? AND check_out > ?`,
      room.id, checkOut, checkIn,
    )!.c;
    if (overlap > 0) bad(`Room ${room.number} is not available for those dates`, 409);
  } else if (input.room_type) {
    const candidates = findAvailableRooms(checkIn, checkOut, guests).filter(
      (r) => r.type.toLowerCase() === String(input.room_type).toLowerCase(),
    );
    if (candidates.length === 0) bad(`No ${input.room_type} room is available for those dates`, 409);
    room = candidates[0];
  } else {
    bad("Choose a room or room type");
  }

  if (guests > room.capacity) bad(`Room ${room.number} fits up to ${room.capacity} guests`);

  const nights = nightsBetween(checkIn, checkOut);
  const total = nights * room.rate;
  const status = input.status && ["pending", "confirmed"].includes(input.status) ? input.status : "confirmed";

  let customerId: number | null = null;
  if (input.phone || input.email) {
    customerId = upsertCustomer({ name: input.guest_name, phone: input.phone, email: input.email });
  }

  const code = makeCode("RSV");
  const now = nowIso();
  const res = run(
    `INSERT INTO reservations (code, room_id, customer_id, guest_name, phone, check_in, check_out, guests, status, source, total, notes, created_at, updated_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    code, room.id, customerId, input.guest_name.trim(), input.phone ?? null, checkIn, checkOut, guests,
    status, input.source || "dashboard", total, input.notes ?? null, now, now,
  );
  addAudit(input.actor || input.source || "system", "reservation.created", "reservation", res.lastInsertRowid, {
    code, guest: input.guest_name, room: room.number, check_in: checkIn, check_out: checkOut, total, source: input.source || "dashboard",
  });
  return getReservation(res.lastInsertRowid)!;
}

export function getReservation(id: number): any | null {
  return queryOne<any>(
    `SELECT r.*, rm.number as room_number, rm.type as room_type, rm.rate as room_rate, c.name as customer_name
     FROM reservations r
     JOIN rooms rm ON rm.id = r.room_id
     LEFT JOIN customers c ON c.id = r.customer_id
     WHERE r.id = ?`,
    id,
  );
}

export function listReservations(filters: { status?: string; q?: string; limit?: number } = {}): any[] {
  const where: string[] = [];
  const params: any[] = [];
  if (filters.status && filters.status !== "all") {
    where.push("r.status = ?");
    params.push(filters.status);
  }
  if (filters.q) {
    where.push("(r.guest_name LIKE ? OR r.phone LIKE ? OR r.code LIKE ? OR rm.number LIKE ?)");
    const q = `%${filters.q}%`;
    params.push(q, q, q, q);
  }
  const sql = `SELECT r.*, rm.number as room_number, rm.type as room_type, rm.rate as room_rate
    FROM reservations r JOIN rooms rm ON rm.id = r.room_id
    ${where.length ? "WHERE " + where.join(" AND ") : ""}
    ORDER BY r.check_in DESC, r.id DESC LIMIT ?`;
  params.push(filters.limit ?? 200);
  return queryAll<any>(sql, ...params);
}

export interface UpdateReservationPatch {
  status?: string;
  room_id?: number;
  check_in?: string;
  check_out?: string;
  guests?: number;
  notes?: string;
  guest_name?: string;
  phone?: string;
}

export function updateReservation(id: number, patch: UpdateReservationPatch, actor = "system"): any {
  const current = getReservation(id);
  if (!current) bad("Reservation not found", 404);

  const roomId = patch.room_id ? Number(patch.room_id) : current.room_id;
  const checkIn = patch.check_in ?? current.check_in;
  const checkOut = patch.check_out ?? current.check_out;
  const guests = patch.guests ?? current.guests;
  const status = patch.status ?? current.status;

  if (!["pending", "confirmed", "checked_in", "checked_out", "cancelled"].includes(status)) {
    bad("Invalid reservation status");
  }

  const room = getRoomById(roomId);
  if (!room) bad("Room not found", 404);
  if (guests > room.capacity) bad(`Room ${room.number} fits up to ${room.capacity} guests`);

  const changingStay = roomId !== current.room_id || checkIn !== current.check_in || checkOut !== current.check_out;
  if (changingStay && ["pending", "confirmed", "checked_in"].includes(status)) {
    dateRangeError(checkIn, checkOut);
    const overlap = queryOne<{ c: number }>(
      `SELECT COUNT(*) as c FROM reservations
       WHERE room_id = ? AND id != ? AND status IN ('pending','confirmed','checked_in')
         AND check_in < ? AND check_out > ?`,
      roomId, id, checkOut, checkIn,
    )!.c;
    if (overlap > 0) bad(`Room ${room.number} is not available for those dates`, 409);
  }

  const total = nightsBetween(checkIn, checkOut) * room.rate;
  run(
    `UPDATE reservations SET room_id = ?, guest_name = ?, phone = ?, check_in = ?, check_out = ?, guests = ?,
       status = ?, total = ?, notes = ?, updated_at = ? WHERE id = ?`,
    roomId, (patch.guest_name ?? current.guest_name).trim(), patch.phone ?? current.phone, checkIn, checkOut, guests,
    status, total, patch.notes ?? current.notes, nowIso(), id,
  );

  if (status !== current.status) {
    if (status === "checked_in") {
      run("UPDATE rooms SET status = 'occupied' WHERE id = ?", roomId);
    } else if (status === "checked_out") {
      run("UPDATE rooms SET status = 'cleaning' WHERE id = ?", roomId);
    } else if (status === "cancelled") {
      const otherInHouse = queryOne<{ c: number }>(
        "SELECT COUNT(*) as c FROM reservations WHERE room_id = ? AND id != ? AND status = 'checked_in'", roomId, id,
      )!.c;
      if (!otherInHouse) run("UPDATE rooms SET status = 'available' WHERE id = ? AND status = 'occupied'", roomId);
    }
    addAudit(actor, `reservation.${status}`, "reservation", id, { code: current.code, from: current.status, to: status });
  } else {
    addAudit(actor, "reservation.updated", "reservation", id, { code: current.code });
  }
  return getReservation(id);
}

export function setRoomStatus(id: number, status: string, actor = "system") {
  const room = getRoomById(id);
  if (!room) bad("Room not found", 404);
  if (!["available", "occupied", "cleaning", "maintenance"].includes(status)) bad("Invalid room status");
  run("UPDATE rooms SET status = ? WHERE id = ?", status, id);
  addAudit(actor, "room.status", "room", room.number, { from: room.status, to: status });
  return getRoomById(id);
}

export function createRoom(input: { number: string; type: string; floor?: number; capacity?: number; rate: number; amenities?: string }, actor = "system") {
  if (!input.number || !input.type || !input.rate) bad("Room number, type and rate are required");
  const exists = queryOne<any>("SELECT id FROM rooms WHERE number = ?", input.number.trim());
  if (exists) bad(`Room ${input.number} already exists`, 409);
  const res = run(
    "INSERT INTO rooms (number, type, floor, capacity, rate, status, amenities, created_at) VALUES (?,?,?,?,?,?,?,?)",
    input.number.trim(), input.type, input.floor ?? 1, input.capacity ?? 2, input.rate, "available", input.amenities ?? null, nowIso(),
  );
  addAudit(actor, "room.created", "room", input.number, { type: input.type, rate: input.rate });
  return getRoomById(res.lastInsertRowid);
}

export function updateRoom(id: number, patch: { rate?: number; type?: string; capacity?: number; amenities?: string; status?: string }, actor = "system") {
  const room = getRoomById(id);
  if (!room) bad("Room not found", 404);
  if (patch.status) return setRoomStatus(id, patch.status, actor);
  run(
    "UPDATE rooms SET rate = ?, type = ?, capacity = ?, amenities = ? WHERE id = ?",
    patch.rate ?? room.rate, patch.type ?? room.type, patch.capacity ?? room.capacity, patch.amenities ?? room.amenities, id,
  );
  addAudit(actor, "room.updated", "room", room.number, patch);
  return getRoomById(id);
}

// ---------------- RESTAURANT ----------------

export function getMenu(): any[] {
  const categories = queryAll<any>("SELECT * FROM menu_categories ORDER BY sort, id");
  const items = queryAll<any>("SELECT * FROM menu_items ORDER BY category_id, name");
  return categories.map((c) => ({ ...c, items: items.filter((i) => i.category_id === c.id) }));
}

export function createMenuItem(input: any, actor = "system") {
  if (!input.name || !input.category_id || !input.price) bad("Name, category and price are required");
  const cat = queryOne<any>("SELECT * FROM menu_categories WHERE id = ?", input.category_id);
  if (!cat) bad("Category not found", 404);
  const res = run(
    "INSERT INTO menu_items (category_id, name, description, price, available, tags, prep_minutes, created_at) VALUES (?,?,?,?,?,?,?,?)",
    input.category_id, input.name.trim(), input.description ?? null, Number(input.price),
    input.available === false || input.available === 0 ? 0 : 1,
    Array.isArray(input.tags) ? input.tags.join(",") : (input.tags ?? ""),
    input.prep_minutes ?? 15, nowIso(),
  );
  addAudit(actor, "menu.item.created", "menu_item", res.lastInsertRowid, { name: input.name });
  return queryOne<any>("SELECT * FROM menu_items WHERE id = ?", res.lastInsertRowid);
}

export function updateMenuItem(id: number, patch: any, actor = "system") {
  const item = queryOne<any>("SELECT * FROM menu_items WHERE id = ?", id);
  if (!item) bad("Menu item not found", 404);
  const merged = {
    name: patch.name ?? item.name,
    description: patch.description ?? item.description,
    price: patch.price != null ? Number(patch.price) : item.price,
    available: patch.available != null ? (patch.available ? 1 : 0) : item.available,
    tags: patch.tags != null ? (Array.isArray(patch.tags) ? patch.tags.join(",") : patch.tags) : item.tags,
    prep_minutes: patch.prep_minutes ?? item.prep_minutes,
    category_id: patch.category_id ?? item.category_id,
  };
  run(
    "UPDATE menu_items SET name = ?, description = ?, price = ?, available = ?, tags = ?, prep_minutes = ?, category_id = ? WHERE id = ?",
    merged.name, merged.description, merged.price, merged.available, merged.tags, merged.prep_minutes, merged.category_id, id,
  );
  addAudit(actor, "menu.item.updated", "menu_item", id, { name: merged.name, price: merged.price, available: merged.available });
  return queryOne<any>("SELECT * FROM menu_items WHERE id = ?", id);
}

export function createMenuCategory(input: { name: string; description?: string }, actor = "system") {
  if (!input.name) bad("Category name is required");
  const sortRow = queryOne<{ m: number }>("SELECT COALESCE(MAX(sort), 0) as m FROM menu_categories");
  const res = run("INSERT INTO menu_categories (name, description, sort) VALUES (?,?,?)", input.name.trim(), input.description ?? null, (sortRow?.m ?? 0) + 1);
  addAudit(actor, "menu.category.created", "menu_category", res.lastInsertRowid, { name: input.name });
  return queryOne<any>("SELECT * FROM menu_categories WHERE id = ?", res.lastInsertRowid);
}

function resolveMenuItem(ref: { item_id?: number; name?: string }): any {
  if (ref.item_id) {
    const it = queryOne<any>("SELECT * FROM menu_items WHERE id = ?", ref.item_id);
    if (!it) bad(`Menu item #${ref.item_id} not found`, 404);
    return it;
  }
  if (ref.name) {
    const needle = ref.name.trim().toLowerCase();
    const items = queryAll<any>("SELECT * FROM menu_items");
    const exact = items.find((i) => i.name.toLowerCase() === needle);
    if (exact) return exact;
    const partial = items.find((i) => i.name.toLowerCase().includes(needle) || needle.includes(i.name.toLowerCase()));
    if (partial) return partial;
    bad(`Menu item not found: ${ref.name}`, 404);
  }
  bad("Each order item needs an item_id or name");
}

export interface CreateOrderInput {
  customer_id?: number | null;
  customer?: { name?: string; phone?: string; email?: string } | null;
  type?: "dine_in" | "takeaway" | "room_service";
  table_id?: number | null;
  room_number?: string | null;
  items: { item_id?: number; name?: string; qty?: number; notes?: string }[];
  notes?: string;
  source?: string;
  actor?: string;
  status?: string;
}

export function createOrder(input: CreateOrderInput): any {
  if (!Array.isArray(input.items) || input.items.length === 0) bad("An order needs at least one item");
  const type = input.type || "dine_in";
  if (!["dine_in", "takeaway", "room_service"].includes(type)) bad("Invalid order type");

  let tableId: number | null = null;
  if (input.table_id) {
    const table = queryOne<any>("SELECT * FROM restaurant_tables WHERE id = ?", input.table_id);
    if (!table) bad("Table not found", 404);
    tableId = table.id;
  }

  let roomId: number | null = null;
  if (input.room_number) {
    const room = getRoomByNumber(String(input.room_number).trim());
    if (!room) bad(`Room ${input.room_number} not found`, 404);
    roomId = room.id;
  }

  let customerId: number | null = input.customer_id ?? null;
  if (!customerId && input.customer && (input.customer.phone || input.customer.name)) {
    customerId = upsertCustomer({
      name: input.customer.name || input.customer.phone || "Guest",
      phone: input.customer.phone,
      email: input.customer.email,
    });
  }

  const lines = input.items.map((it) => {
    const mi = resolveMenuItem(it);
    const qty = Math.max(1, Math.floor(Number(it.qty || 1)));
    if (!mi.available) bad(`${mi.name} is not available right now`);
    return { item_id: mi.id, name: mi.name, qty, unit_price: mi.price, notes: it.notes ?? null };
  });
  const total = lines.reduce((s, l) => s + l.qty * l.unit_price, 0);
  const code = makeCode("ORD");
  const now = nowIso();
  const status = input.status && ["new", "preparing"].includes(input.status) ? input.status : "new";
  const res = run(
    `INSERT INTO orders (code, customer_id, table_id, room_id, type, status, total, notes, source, created_at, updated_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
    code, customerId, tableId, roomId, type, status, total, input.notes ?? null, input.source || "dashboard", now, now,
  );
  for (const l of lines) {
    run("INSERT INTO order_items (order_id, item_id, name, qty, unit_price, notes) VALUES (?,?,?,?,?,?)", res.lastInsertRowid, l.item_id, l.name, l.qty, l.unit_price, l.notes);
  }
  if (tableId && type === "dine_in") {
    run("UPDATE restaurant_tables SET status = 'occupied' WHERE id = ? AND status = 'free'", tableId);
  }
  addAudit(input.actor || input.source || "system", "order.created", "order", res.lastInsertRowid, { code, total, items: lines.length, type, source: input.source || "dashboard" });
  return getOrder(res.lastInsertRowid)!;
}

export function getOrder(id: number): any | null {
  const order = queryOne<any>(
    `SELECT o.*, t.name as table_name, t.zone as table_zone, c.name as customer_name, c.phone as customer_phone, rm.number as room_number
     FROM orders o
     LEFT JOIN restaurant_tables t ON t.id = o.table_id
     LEFT JOIN customers c ON c.id = o.customer_id
     LEFT JOIN rooms rm ON rm.id = o.room_id
     WHERE o.id = ?`,
    id,
  );
  if (!order) return null;
  order.items = queryAll<any>("SELECT * FROM order_items WHERE order_id = ? ORDER BY id", id);
  return order;
}

export function listOrders(filters: { status?: string; q?: string; date?: string; limit?: number } = {}): any[] {
  const where: string[] = [];
  const params: any[] = [];
  if (filters.status && filters.status !== "all") {
    where.push("o.status = ?");
    params.push(filters.status);
  }
  if (filters.date) {
    where.push("date(o.created_at) = ?");
    params.push(filters.date);
  }
  if (filters.q) {
    where.push("(o.code LIKE ? OR c.name LIKE ? OR t.name LIKE ?)");
    const q = `%${filters.q}%`;
    params.push(q, q, q);
  }
  const sql = `SELECT o.*, t.name as table_name, t.zone as table_zone, c.name as customer_name,
      rm.number as room_number,
      (SELECT COUNT(*) FROM order_items oi WHERE oi.order_id = o.id) as item_count
    FROM orders o
    LEFT JOIN restaurant_tables t ON t.id = o.table_id
    LEFT JOIN customers c ON c.id = o.customer_id
    LEFT JOIN rooms rm ON rm.id = o.room_id
    ${where.length ? "WHERE " + where.join(" AND ") : ""}
    ORDER BY o.created_at DESC LIMIT ?`;
  params.push(filters.limit ?? 200);
  const rows = queryAll<any>(sql, ...params);
  return rows.map((r) => ({ ...r, items: queryAll<any>("SELECT * FROM order_items WHERE order_id = ?", r.id) }));
}

export function updateOrderStatus(id: number, status: string, actor = "system"): any {
  const order = getOrder(id);
  if (!order) bad("Order not found", 404);
  if (!["new", "preparing", "ready", "served", "cancelled"].includes(status)) bad("Invalid order status");
  run("UPDATE orders SET status = ?, updated_at = ? WHERE id = ?", status, nowIso(), id);
  if (order.table_id) {
    if (status === "served" || status === "cancelled") {
      const otherActive = queryOne<{ c: number }>(
        "SELECT COUNT(*) as c FROM orders WHERE table_id = ? AND id != ? AND status IN ('new','preparing','ready')",
        order.table_id, id,
      )!.c;
      if (!otherActive) run("UPDATE restaurant_tables SET status = 'free' WHERE id = ?", order.table_id);
    } else {
      run("UPDATE restaurant_tables SET status = 'occupied' WHERE id = ?", order.table_id);
    }
  }
  addAudit(actor, `order.${status}`, "order", id, { code: order.code, from: order.status, to: status });
  return getOrder(id);
}

export function listTables(): any[] {
  return queryAll<any>("SELECT * FROM restaurant_tables ORDER BY zone, name");
}

export function checkTableAvailability(date: string, time: string, partySize = 2): any[] {
  if (!ISO_RE.test(date)) bad("Date must be YYYY-MM-DD");
  if (!TIME_RE.test(time)) bad("Time must be HH:MM (24h)");
  const tables = listTables();
  const bookedRes = queryAll<any>(
    "SELECT table_id FROM table_reservations WHERE date = ? AND time = ? AND status IN ('confirmed','seated')",
    date, time,
  );
  const bookedByOrder = queryAll<any>(
    "SELECT table_id FROM orders WHERE date(created_at) = ? AND table_id IS NOT NULL AND status IN ('new','preparing','ready')",
    date,
  );
  const booked = new Set<number>([
    ...bookedRes.map((r) => r.table_id),
    ...bookedByOrder.map((r) => r.table_id),
  ]);
  return tables
    .map((t) => ({
      ...t,
      available: t.capacity >= partySize && !booked.has(t.id),
    }))
    .sort((a, b) => Number(b.available) - Number(a.available) || a.capacity - b.capacity);
}

export interface CreateTableReservationInput {
  name: string;
  phone?: string | null;
  email?: string | null;
  table_id?: number | null;
  date: string;
  time: string;
  party_size?: number;
  notes?: string;
  source?: string;
  actor?: string;
  status?: string;
}

export function createTableReservation(input: CreateTableReservationInput): any {
  if (!input.name || !input.name.trim()) bad("Guest name is required");
  const date = input.date;
  const time = input.time;
  if (!ISO_RE.test(date)) bad("Date must be YYYY-MM-DD");
  if (!TIME_RE.test(time)) bad("Time must be HH:MM (24h)");
  const partySize = Math.max(1, Number(input.party_size || 2));

  const avail = checkTableAvailability(date, time, partySize);
  let table: any = null;
  if (input.table_id) {
    table = avail.find((t) => t.id === Number(input.table_id));
    if (!table) {
      const exists = queryOne<any>("SELECT * FROM restaurant_tables WHERE id = ?", input.table_id);
      if (!exists) bad("Table not found", 404);
      bad(`Table ${exists.name} is not available for ${partySize} at ${time} on ${date}`, 409);
    }
  } else {
    table = avail.find((t) => t.available);
    if (!table) bad(`No table available for ${partySize} guests at ${time} on ${date}`, 409);
  }

  let customerId: number | null = null;
  if (input.phone || input.email) {
    customerId = upsertCustomer({ name: input.name, phone: input.phone, email: input.email });
  }
  const code = makeCode("TR");
  const res = run(
    `INSERT INTO table_reservations (code, customer_id, name, phone, table_id, date, time, party_size, status, notes, source, created_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
    code, customerId, input.name.trim(), input.phone ?? null, table.id, date, time, partySize,
    input.status === "pending" ? "pending" : "confirmed", input.notes ?? null, input.source || "dashboard", nowIso(),
  );
  addAudit(input.actor || input.source || "system", "table_reservation.created", "table_reservation", res.lastInsertRowid, {
    code, name: input.name, table: table.name, date, time, party_size: partySize, source: input.source || "dashboard",
  });
  return getTableReservation(res.lastInsertRowid);
}

export function getTableReservation(id: number): any | null {
  return queryOne<any>(
    `SELECT tr.*, t.name as table_name, t.zone as table_zone, t.capacity as table_capacity
     FROM table_reservations tr LEFT JOIN restaurant_tables t ON t.id = tr.table_id WHERE tr.id = ?`,
    id,
  );
}

export function listTableReservations(filters: { date?: string; status?: string; limit?: number } = {}): any[] {
  const where: string[] = [];
  const params: any[] = [];
  if (filters.date) {
    where.push("tr.date = ?");
    params.push(filters.date);
  }
  if (filters.status && filters.status !== "all") {
    where.push("tr.status = ?");
    params.push(filters.status);
  }
  const sql = `SELECT tr.*, t.name as table_name, t.zone as table_zone, t.capacity as table_capacity
    FROM table_reservations tr LEFT JOIN restaurant_tables t ON t.id = tr.table_id
    ${where.length ? "WHERE " + where.join(" AND ") : ""}
    ORDER BY tr.date DESC, tr.time ASC LIMIT ?`;
  params.push(filters.limit ?? 200);
  return queryAll<any>(sql, ...params);
}

export function updateTableReservation(id: number, patch: { status?: string; table_id?: number; notes?: string }, actor = "system"): any {
  const current = getTableReservation(id);
  if (!current) bad("Table reservation not found", 404);
  const status = patch.status ?? current.status;
  if (!["confirmed", "seated", "cancelled", "no_show", "pending"].includes(status)) bad("Invalid reservation status");

  let tableId = current.table_id;
  if (patch.table_id && patch.table_id !== current.table_id) {
    const t = queryOne<any>("SELECT * FROM restaurant_tables WHERE id = ?", patch.table_id);
    if (!t) bad("Table not found", 404);
    if (t.capacity < current.party_size) bad(`Table ${t.name} only seats ${t.capacity}`, 409);
    const conflict = queryOne<{ c: number }>(
      "SELECT COUNT(*) as c FROM table_reservations WHERE table_id = ? AND date = ? AND time = ? AND id != ? AND status IN ('confirmed','seated')",
      patch.table_id, current.date, current.time, id,
    )!.c;
    if (conflict) bad(`Table ${t.name} is already booked at that time`, 409);
    tableId = patch.table_id;
  }

  run("UPDATE table_reservations SET status = ?, table_id = ?, notes = ? WHERE id = ?", status, tableId, patch.notes ?? current.notes, id);

  if (status === "seated" && tableId) {
    run("UPDATE restaurant_tables SET status = 'occupied' WHERE id = ?", tableId);
  } else if ((status === "cancelled" || status === "no_show") && tableId) {
    const otherSeated = queryOne<{ c: number }>(
      "SELECT COUNT(*) as c FROM table_reservations WHERE table_id = ? AND id != ? AND status = 'seated'", tableId, id,
    )!.c;
    if (!otherSeated) run("UPDATE restaurant_tables SET status = 'free' WHERE id = ? AND status = 'occupied'", tableId);
  }
  addAudit(actor, `table_reservation.${status}`, "table_reservation", id, { code: current.code, from: current.status, to: status });
  return getTableReservation(id);
}

// ---------------- CUSTOMERS ----------------

export function upsertCustomer(input: { name?: string; phone?: string | null; email?: string | null; notes?: string | null; tags?: string | null }): number {
  const phone = input.phone?.trim() || null;
  const email = input.email?.trim() || null;
  let existing: any = null;
  if (phone) {
    existing = queryOne<any>(
      "SELECT * FROM customers WHERE replace(replace(phone, ' ', ''), '-', '') = ? ORDER BY id LIMIT 1",
      normPhone(phone),
    );
  }
  if (!existing && email) {
    existing = queryOne<any>("SELECT * FROM customers WHERE lower(email) = lower(?) ORDER BY id LIMIT 1", email);
  }
  if (existing) {
    if (input.name && input.name.trim() && (!existing.name || existing.name === "Guest")) {
      run("UPDATE customers SET name = ? WHERE id = ?", input.name.trim(), existing.id);
    }
    if (email && !existing.email) run("UPDATE customers SET email = ? WHERE id = ?", email, existing.id);
    if (phone && !existing.phone) run("UPDATE customers SET phone = ? WHERE id = ?", phone, existing.id);
    return existing.id;
  }
  const res = run(
    "INSERT INTO customers (name, phone, email, notes, tags, created_at) VALUES (?,?,?,?,?,?)",
    input.name?.trim() || phone || email || "Guest", phone, email, input.notes ?? null, input.tags ?? "new", nowIso(),
  );
  return res.lastInsertRowid;
}

export function listCustomers(q?: string): any[] {
  let rows: any[];
  if (q) {
    const like = `%${q}%`;
    rows = queryAll<any>(
      "SELECT * FROM customers WHERE name LIKE ? OR phone LIKE ? OR email LIKE ? ORDER BY created_at DESC LIMIT 200",
      like, like, like,
    );
  } else {
    rows = queryAll<any>("SELECT * FROM customers ORDER BY created_at DESC LIMIT 200");
  }
  return rows.map((c) => {
    const stays = queryOne<any>("SELECT COUNT(*) as c, COALESCE(SUM(CASE WHEN status != 'cancelled' THEN total ELSE 0 END),0) as spend FROM reservations WHERE customer_id = ?", c.id);
    const orders = queryOne<any>("SELECT COUNT(*) as c, COALESCE(SUM(CASE WHEN status != 'cancelled' THEN total ELSE 0 END),0) as spend FROM orders WHERE customer_id = ?", c.id);
    return {
      ...c,
      stays: stays?.c ?? 0,
      orders: orders?.c ?? 0,
      total_spend: (stays?.spend ?? 0) + (orders?.spend ?? 0),
      last_activity: queryOne<any>(
        `SELECT MAX(t) as t FROM (
           SELECT MAX(created_at) as t FROM reservations WHERE customer_id = ?
           UNION ALL SELECT MAX(created_at) FROM orders WHERE customer_id = ?
           UNION ALL SELECT MAX(created_at) FROM table_reservations WHERE customer_id = ?
         )`, c.id, c.id, c.id,
      )?.t ?? c.created_at,
    };
  });
}

export function getCustomerProfile(id: number): any | null {
  const customer = queryOne<any>("SELECT * FROM customers WHERE id = ?", id);
  if (!customer) return null;
  const reservations = queryAll<any>(
    `SELECT r.*, rm.number as room_number, rm.type as room_type
     FROM reservations r JOIN rooms rm ON rm.id = r.room_id WHERE r.customer_id = ? ORDER BY r.check_in DESC`,
    id,
  );
  const rawOrders = queryAll<any>(
    `SELECT o.*, t.name as table_name FROM orders o LEFT JOIN restaurant_tables t ON t.id = o.table_id
     WHERE o.customer_id = ? ORDER BY o.created_at DESC`,
    id,
  );
  const orders = rawOrders.map((o) => ({
    ...o,
    items: queryAll<any>("SELECT * FROM order_items WHERE order_id = ?", o.id),
  }));
  const tableReservations = queryAll<any>(
    `SELECT tr.*, t.name as table_name, t.zone as table_zone FROM table_reservations tr
     LEFT JOIN restaurant_tables t ON t.id = tr.table_id WHERE tr.customer_id = ? ORDER BY tr.date DESC`,
    id,
  );
  const conversations = queryAll<any>("SELECT * FROM conversations WHERE customer_id = ? ORDER BY last_message_at DESC", id);
  const calls = queryAll<any>("SELECT * FROM calls WHERE customer_id = ? ORDER BY started_at DESC", id);

  const timeline: any[] = [];
  for (const r of reservations) {
    timeline.push({ type: "hotel", title: `Room ${r.room_number} · ${r.room_type}`, detail: `${r.check_in} → ${r.check_out} · ${r.status.replace(/_/g, " ")}`, at: r.created_at, amount: r.total, status: r.status });
  }
  for (const o of orders) {
    timeline.push({ type: "order", title: `Order ${o.code}`, detail: `${o.items.map((i: any) => `${i.qty}× ${i.name}`).join(", ")} · ${o.status}`, at: o.created_at, amount: o.total, status: o.status });
  }
  for (const tr of tableReservations) {
    timeline.push({ type: "table", title: `Table ${tr.table_name ?? "—"} for ${tr.party_size}`, detail: `${tr.date} at ${tr.time} · ${tr.status}`, at: tr.created_at, status: tr.status });
  }
  for (const call of calls) {
    timeline.push({ type: "call", title: `Phone call · ${call.outcome ?? call.status}`, detail: call.summary ?? "", at: call.started_at });
  }
  timeline.sort((a, b) => (b.at || "").localeCompare(a.at || ""));

  const totalHotel = reservations.filter((r) => r.status !== "cancelled").reduce((s, r) => s + r.total, 0);
  const totalDining = orders.filter((o) => o.status !== "cancelled").reduce((s, o) => s + o.total, 0);

  return {
    customer,
    stats: {
      stays: reservations.filter((r) => r.status !== "cancelled").length,
      orders: orders.filter((o) => o.status !== "cancelled").length,
      tableReservations: tableReservations.length,
      totalSpend: totalHotel + totalDining,
      hotelSpend: totalHotel,
      diningSpend: totalDining,
    },
    reservations,
    orders,
    tableReservations,
    conversations,
    calls,
    timeline,
  };
}

export function updateCustomer(id: number, patch: { name?: string; phone?: string; email?: string; notes?: string; tags?: string }, actor = "system") {
  const c = queryOne<any>("SELECT * FROM customers WHERE id = ?", id);
  if (!c) bad("Customer not found", 404);
  run(
    "UPDATE customers SET name = ?, phone = ?, email = ?, notes = ?, tags = ? WHERE id = ?",
    patch.name ?? c.name, patch.phone ?? c.phone, patch.email ?? c.email, patch.notes ?? c.notes, patch.tags ?? c.tags, id,
  );
  addAudit(actor, "customer.updated", "customer", id, patch);
  return queryOne<any>("SELECT * FROM customers WHERE id = ?", id);
}

// ---------------- FAQ ----------------

export function lookupFaq(text: string): { question: string; answer: string } | null {
  const lower = text.toLowerCase();
  const faqs = queryAll<any>("SELECT * FROM faqs");
  let best: { score: number; faq: any } | null = null;
  for (const f of faqs) {
    let score = 0;
    for (const kw of String(f.keywords || "").split(",").map((k: string) => k.trim().toLowerCase()).filter(Boolean)) {
      if (lower.includes(kw)) score += Math.max(2, kw.length);
    }
    const words = String(f.question).toLowerCase().split(/\W+/).filter((w: string) => w.length > 3);
    for (const w of words) if (lower.includes(w)) score += 1;
    if (score > 0 && (!best || score > best.score)) best = { score, faq: f };
  }
  if (best && best.score >= 4) return { question: best.faq.question, answer: best.faq.answer };
  return null;
}

// ---------------- DASHBOARD ----------------

export function getDashboardOverview() {
  const t = today();
  const rooms = listRooms();
  const roomsTotal = rooms.length;
  const statusCounts: Record<string, number> = {};
  for (const r of rooms) statusCounts[r.status] = (statusCounts[r.status] || 0) + 1;
  const sellable = roomsTotal - (statusCounts.maintenance || 0);
  const occupancyRate = sellable > 0 ? Math.round(((statusCounts.occupied || 0) / sellable) * 100) : 0;

  const arrivalsToday = queryAll<any>(
    `SELECT r.*, rm.number as room_number, rm.type as room_type FROM reservations r JOIN rooms rm ON rm.id = r.room_id
     WHERE r.check_in = ? AND r.status IN ('pending','confirmed') ORDER BY r.id`, t,
  );
  const departuresToday = queryAll<any>(
    `SELECT r.*, rm.number as room_number, rm.type as room_type FROM reservations r JOIN rooms rm ON rm.id = r.room_id
     WHERE r.check_out = ? AND r.status IN ('checked_in','confirmed','pending') ORDER BY r.id`, t,
  );
  const inHouse = queryOne<{ c: number }>("SELECT COUNT(*) as c FROM reservations WHERE status = 'checked_in'")!.c;

  const ordersTodayRows = queryAll<any>(
    `SELECT o.*, t.name as table_name, c.name as customer_name FROM orders o
     LEFT JOIN restaurant_tables t ON t.id = o.table_id LEFT JOIN customers c ON c.id = o.customer_id
     WHERE date(o.created_at) = ? AND o.status != 'cancelled' ORDER BY o.created_at DESC`, t,
  );
  const ordersToday = ordersTodayRows.length;
  const restaurantRevenueToday = ordersTodayRows.reduce((s, o) => s + o.total, 0);
  const hotelRevenueToday = queryOne<{ s: number }>(
    "SELECT COALESCE(SUM(total),0) as s FROM reservations WHERE check_in = ? AND status != 'cancelled'", t,
  )!.s;
  const revenueToday = restaurantRevenueToday + hotelRevenueToday;

  const activeConversations = queryOne<{ c: number }>("SELECT COUNT(*) as c FROM conversations WHERE status IN ('ai','human')")!.c;
  const humanTakeovers = queryOne<{ c: number }>("SELECT COUNT(*) as c FROM conversations WHERE status = 'human'")!.c;
  const callsToday = queryOne<{ c: number }>("SELECT COUNT(*) as c FROM calls WHERE date(started_at) = ?", t)!.c;
  const pendingPosts = queryOne<{ c: number }>("SELECT COUNT(*) as c FROM social_posts WHERE status IN ('pending_approval','draft')")!.c;
  const scheduledPosts = queryOne<{ c: number }>("SELECT COUNT(*) as c FROM social_posts WHERE status = 'scheduled'")!.c;

  const weekly: any[] = [];
  for (let i = 6; i >= 0; i--) {
    const d = addDays(t, -i);
    const rest = queryOne<{ s: number }>("SELECT COALESCE(SUM(total),0) as s FROM orders WHERE date(created_at) = ? AND status != 'cancelled'", d)!.s;
    const hotel = queryOne<{ s: number }>("SELECT COALESCE(SUM(total),0) as s FROM reservations WHERE check_in = ? AND status != 'cancelled'", d)!.s;
    weekly.push({
      date: d,
      label: new Date(d + "T12:00:00").toLocaleDateString("en-US", { weekday: "short" }),
      restaurant: rest,
      hotel,
      total: rest + hotel,
    });
  }

  const recentBookings = queryAll<any>(
    `SELECT r.*, rm.number as room_number, rm.type as room_type FROM reservations r JOIN rooms rm ON rm.id = r.room_id
     ORDER BY r.created_at DESC, r.id DESC LIMIT 6`,
  );
  const recentOrders = queryAll<any>(
    `SELECT o.*, t.name as table_name, c.name as customer_name,
        (SELECT COUNT(*) FROM order_items oi WHERE oi.order_id = o.id) as item_count
     FROM orders o LEFT JOIN restaurant_tables t ON t.id = o.table_id LEFT JOIN customers c ON c.id = o.customer_id
     ORDER BY o.created_at DESC LIMIT 6`,
  );
  const activity = queryAll<any>("SELECT * FROM audit_log ORDER BY id DESC LIMIT 8").map((a) => ({
    ...a,
    detail: a.detail ? safeParse(a.detail) : null,
  }));
  const topItems = queryAll<any>(
    `SELECT oi.name, SUM(oi.qty) as qty, SUM(oi.qty * oi.unit_price) as revenue
     FROM order_items oi JOIN orders o ON o.id = oi.order_id
     WHERE o.status != 'cancelled' AND o.created_at >= ?
     GROUP BY oi.name ORDER BY qty DESC LIMIT 5`,
    addDays(t, -7),
  );

  return {
    date: t,
    rooms: { total: roomsTotal, statusCounts, occupancyRate, inHouse },
    arrivalsToday,
    departuresToday,
    ordersToday,
    revenueToday,
    restaurantRevenueToday,
    hotelRevenueToday,
    activeConversations,
    humanTakeovers,
    callsToday,
    pendingPosts,
    scheduledPosts,
    weekly,
    recentBookings,
    recentOrders,
    activity,
    topItems,
  };
}

export function safeParse(s: string | null): any {
  if (!s) return null;
  try {
    return JSON.parse(s);
  } catch {
    return s;
  }
}
