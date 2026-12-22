import { test, expect, beforeAll } from "bun:test";

process.env.DB_PATH = `/tmp/palmcourt-test-${Date.now()}-${Math.random()}.db`;

const { seedDatabase } = await import("../db");
await seedDatabase();
const { fetchHandler } = await import("../server");
const { addDays, today } = await import("../util");

let adminToken = "";
let managerToken = "";
let staffToken = "";

let room501: any;
let room502: any;
let menuItem: any;
let tables: any[];

const baseToday = today();
const targetMonth = addDays(baseToday, 60).slice(0, 7);
const checkInDate = `${targetMonth}-10`;
const checkOutDate = `${targetMonth}-12`;
const secondCheckIn = `${targetMonth}-15`;
const secondCheckOut = `${targetMonth}-17`;

async function login(email: string, password = "demo1234") {
  const res = await fetchHandler(
    new Request("http://localhost/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password }),
    }),
  );
  const data: any = await res.json().catch(() => null);
  return { status: res.status, data };
}

async function api(method: string, path: string, token: string | null, body?: any) {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetchHandler(
    new Request(`http://localhost${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    }),
  );
  const data: any = await res.json().catch(() => null);
  return { status: res.status, data };
}

beforeAll(async () => {
  adminToken = (await login("admin@palmcourt.demo")).data.token;
  managerToken = (await login("manager@palmcourt.demo")).data.token;
  staffToken = (await login("staff@palmcourt.demo")).data.token;

  const r1 = await api("POST", "/api/hotel/rooms", adminToken, {
    number: "501",
    type: "Standard",
    floor: 5,
    capacity: 2,
    rate: 50000,
    amenities: "Wi-Fi",
  });
  if (r1.status !== 201) throw new Error(`setup room 501 failed: ${r1.status} ${JSON.stringify(r1.data)}`);
  room501 = r1.data.room;

  const r2 = await api("POST", "/api/hotel/rooms", adminToken, {
    number: "502",
    type: "Deluxe",
    floor: 5,
    capacity: 3,
    rate: 70000,
    amenities: "Balcony",
  });
  if (r2.status !== 201) throw new Error(`setup room 502 failed: ${r2.status} ${JSON.stringify(r2.data)}`);
  room502 = r2.data.room;

  const menuRes = await api("GET", "/api/restaurant/menu", adminToken);
  const allItems = (menuRes.data.categories as any[]).flatMap((c: any) => c.items);
  menuItem =
    allItems.find((i: any) => i.available && i.name === "Smoked Jollof Rice") ||
    allItems.find((i: any) => i.available);

  const tablesRes = await api("GET", "/api/restaurant/tables", adminToken);
  tables = tablesRes.data.tables;
});

test("auth, login and room role permissions", async () => {
  const noAuth = await api("GET", "/api/hotel/rooms", null);
  expect(noAuth.status).toBe(401);

  const badLogin = await login("admin@palmcourt.demo", "wrong-password");
  expect(badLogin.status).toBe(401);

  const missing = await fetchHandler(
    new Request("http://localhost/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "admin@palmcourt.demo" }),
    }),
  );
  expect(missing.status).toBe(400);

  const me = await api("GET", "/api/auth/me", adminToken);
  expect(me.status).toBe(200);
  expect(me.data.user.role).toBe("admin");

  const staffRooms = await api("GET", "/api/hotel/rooms", staffToken);
  expect(staffRooms.status).toBe(200);
  expect(Array.isArray(staffRooms.data.rooms)).toBe(true);

  const staffCreate = await api("POST", "/api/hotel/rooms", staffToken, {
    number: "601",
    type: "Standard",
    floor: 6,
    capacity: 2,
    rate: 50000,
  });
  expect(staffCreate.status).toBe(403);

  const managerCreate = await api("POST", "/api/hotel/rooms", managerToken, {
    number: "601",
    type: "Standard",
    floor: 6,
    capacity: 2,
    rate: 50000,
    amenities: "AC",
  });
  expect(managerCreate.status).toBe(201);
  expect(managerCreate.data.room.number).toBe("601");

  const dup = await api("POST", "/api/hotel/rooms", adminToken, {
    number: "601",
    type: "Standard",
    floor: 6,
    capacity: 2,
    rate: 50000,
  });
  expect(dup.status).toBe(409);

  const patched = await api("PATCH", `/api/hotel/rooms/${managerCreate.data.room.id}`, managerToken, {
    rate: 55000,
  });
  expect(patched.status).toBe(200);
  expect(patched.data.room.rate).toBe(55000);
  expect(patched.data.room.number).toBe("601");

  const staffPatch = await api("PATCH", `/api/hotel/rooms/${managerCreate.data.room.id}`, staffToken, {
    rate: 1,
  });
  expect(staffPatch.status).toBe(403);

  const missingRoom = await api("PATCH", "/api/hotel/rooms/999999", adminToken, { rate: 1000 });
  expect(missingRoom.status).toBe(404);
});

test("hotel availability validates params and lists rooms", async () => {
  const missing = await api("GET", "/api/hotel/availability", staffToken);
  expect(missing.status).toBe(400);

  const missingOne = await api("GET", `/api/hotel/availability?check_in=${checkInDate}`, staffToken);
  expect(missingOne.status).toBe(400);

  const availability = await api(
    "GET",
    `/api/hotel/availability?check_in=${checkInDate}&check_out=${checkOutDate}&guests=2`,
    staffToken,
  );
  expect(availability.status).toBe(200);
  expect(Array.isArray(availability.data.rooms)).toBe(true);
  expect(availability.data.rooms.some((r: any) => r.id === room501.id)).toBe(true);
  for (const r of availability.data.rooms) expect(r.available).toBe(true);

  const rooms = await api(
    "GET",
    `/api/hotel/rooms?check_in=${checkInDate}&check_out=${checkOutDate}&guests=2`,
    staffToken,
  );
  expect(rooms.status).toBe(200);
  const r501 = rooms.data.rooms.find((r: any) => r.id === room501.id);
  expect(r501.available).toBe(true);
});

test("hotel reservation create, double-book conflict, calendar and check-in/out room status", async () => {
  const created = await api("POST", "/api/hotel/reservations", staffToken, {
    room_id: room501.id,
    guest_name: "Calendar Guest",
    phone: "+234 800 000 1111",
    check_in: checkInDate,
    check_out: checkOutDate,
    guests: 2,
  });
  expect(created.status).toBe(201);
  const reservation = created.data.reservation;
  expect(reservation.code).toMatch(/^RSV-/);
  expect(reservation.source).toBe("dashboard");
  expect(reservation.status).toBe("confirmed");
  expect(reservation.total).toBe(room501.rate * 2);

  const fetched = await api("GET", `/api/hotel/reservations/${reservation.id}`, staffToken);
  expect(fetched.status).toBe(200);
  expect(fetched.data.reservation.code).toBe(reservation.code);

  const missingGet = await api("GET", "/api/hotel/reservations/999999", staffToken);
  expect(missingGet.status).toBe(404);

  const conflict = await api("POST", "/api/hotel/reservations", staffToken, {
    room_id: room501.id,
    guest_name: "Other Guest",
    phone: "+234 800 000 1112",
    check_in: checkInDate,
    check_out: checkOutDate,
    guests: 1,
  });
  expect(conflict.status).toBe(409);

  const listByStatus = await api("GET", "/api/hotel/reservations?status=confirmed", staffToken);
  expect(listByStatus.status).toBe(200);
  expect(listByStatus.data.reservations.every((r: any) => r.status === "confirmed")).toBe(true);
  expect(listByStatus.data.reservations.some((r: any) => r.id === reservation.id)).toBe(true);

  const search = await api("GET", "/api/hotel/reservations?q=Calendar%20Guest", staffToken);
  expect(search.status).toBe(200);
  expect(search.data.reservations.some((r: any) => r.id === reservation.id)).toBe(true);

  const availability = await api(
    "GET",
    `/api/hotel/availability?check_in=${checkInDate}&check_out=${checkOutDate}&guests=2`,
    staffToken,
  );
  expect(availability.data.rooms.some((r: any) => r.id === room501.id)).toBe(false);

  const roomsWithAvailability = await api(
    "GET",
    `/api/hotel/rooms?check_in=${checkInDate}&check_out=${checkOutDate}`,
    staffToken,
  );
  expect(roomsWithAvailability.data.rooms.find((r: any) => r.id === room501.id).available).toBe(false);

  const calendar = await api("GET", `/api/hotel/calendar?month=${targetMonth}`, staffToken);
  expect(calendar.status).toBe(200);
  const calRes = calendar.data.reservations.find((r: any) => r.id === reservation.id);
  expect(calRes).toBeTruthy();
  expect(calRes.room_number).toBe("501");
  expect(calRes.room_type).toBe("Standard");

  const badCalendar = await api("GET", "/api/hotel/calendar?month=2026-13", staffToken);
  expect(badCalendar.status).toBe(400);

  const defaultCalendar = await api("GET", "/api/hotel/calendar", staffToken);
  expect(defaultCalendar.status).toBe(200);
  expect(Array.isArray(defaultCalendar.data.reservations)).toBe(true);

  const checkedIn = await api("PATCH", `/api/hotel/reservations/${reservation.id}`, staffToken, {
    status: "checked_in",
  });
  expect(checkedIn.status).toBe(200);
  expect(checkedIn.data.reservation.status).toBe("checked_in");

  let rooms = await api("GET", "/api/hotel/rooms", staffToken);
  expect(rooms.data.rooms.find((r: any) => r.id === room501.id).status).toBe("occupied");

  const checkedOut = await api("PATCH", `/api/hotel/reservations/${reservation.id}`, staffToken, {
    status: "checked_out",
  });
  expect(checkedOut.status).toBe(200);
  expect(checkedOut.data.reservation.status).toBe("checked_out");

  rooms = await api("GET", "/api/hotel/rooms", staffToken);
  expect(rooms.data.rooms.find((r: any) => r.id === room501.id).status).toBe("cleaning");

  const invalidStatus = await api("PATCH", `/api/hotel/reservations/${reservation.id}`, staffToken, {
    status: "bogus",
  });
  expect(invalidStatus.status).toBe(400);

  const missingPatch = await api("PATCH", "/api/hotel/reservations/999999", staffToken, {
    status: "confirmed",
  });
  expect(missingPatch.status).toBe(404);

  const restoreRoom = await api("PATCH", `/api/hotel/rooms/${room501.id}`, adminToken, {
    status: "available",
  });
  expect(restoreRoom.status).toBe(200);
  expect(restoreRoom.data.room.status).toBe("available");
});

test("restaurant menu management and role checks", async () => {
  const menu = await api("GET", "/api/restaurant/menu", staffToken);
  expect(menu.status).toBe(200);
  expect(Array.isArray(menu.data.categories)).toBe(true);
  expect(menu.data.categories.length).toBeGreaterThan(0);
  expect(Array.isArray(menu.data.categories[0].items)).toBe(true);

  const staffCategory = await api("POST", "/api/restaurant/menu/categories", staffToken, {
    name: "Test Category",
  });
  expect(staffCategory.status).toBe(403);

  const category = await api("POST", "/api/restaurant/menu/categories", managerToken, {
    name: "Test Category",
    description: "Category for tests",
  });
  expect(category.status).toBe(201);
  expect(category.data.category.name).toBe("Test Category");

  const staffItem = await api("POST", "/api/restaurant/menu/items", staffToken, {
    category_id: category.data.category.id,
    name: "Test Dish",
    price: 5000,
  });
  expect(staffItem.status).toBe(403);

  const item = await api("POST", "/api/restaurant/menu/items", adminToken, {
    category_id: category.data.category.id,
    name: "Test Dish",
    description: "Tasty",
    price: 5000,
    tags: ["test"],
    prep_minutes: 12,
  });
  expect(item.status).toBe(201);
  expect(item.data.item.name).toBe("Test Dish");

  const updated = await api("PATCH", `/api/restaurant/menu/items/${item.data.item.id}`, managerToken, {
    price: 6000,
    available: false,
  });
  expect(updated.status).toBe(200);
  expect(updated.data.item.price).toBe(6000);
  expect(updated.data.item.available).toBe(0);

  const missingItem = await api("PATCH", "/api/restaurant/menu/items/999999", managerToken, {
    price: 100,
  });
  expect(missingItem.status).toBe(404);

  const menuAfter = await api("GET", "/api/restaurant/menu", staffToken);
  const foundCat = menuAfter.data.categories.find((c: any) => c.id === category.data.category.id);
  expect(foundCat).toBeTruthy();
  expect(foundCat.items.some((i: any) => i.id === item.data.item.id)).toBe(true);
});

test("restaurant orders create, status transitions and table freeing", async () => {
  const t1 = tables.find((t: any) => t.name === "T1");
  expect(t1).toBeTruthy();

  const emptyOrder = await api("POST", "/api/restaurant/orders", staffToken, {
    type: "dine_in",
    table_id: t1.id,
    items: [],
  });
  expect(emptyOrder.status).toBe(400);

  const created = await api("POST", "/api/restaurant/orders", staffToken, {
    type: "dine_in",
    table_id: t1.id,
    customer: { name: "Order Guest", phone: "+234 800 000 2222" },
    items: [{ item_id: menuItem.id, qty: 2 }],
    notes: "test order",
  });
  expect(created.status).toBe(201);
  const order = created.data.order;
  expect(order.code).toMatch(/^ORD-/);
  expect(order.status).toBe("new");
  expect(order.source).toBe("dashboard");
  expect(order.total).toBe(menuItem.price * 2);
  expect(order.items.length).toBe(1);
  expect(order.items[0].qty).toBe(2);

  const fetched = await api("GET", `/api/restaurant/orders/${order.id}`, staffToken);
  expect(fetched.status).toBe(200);
  expect(fetched.data.order.code).toBe(order.code);

  const missingOrder = await api("GET", "/api/restaurant/orders/999999", staffToken);
  expect(missingOrder.status).toBe(404);

  let tableList = await api("GET", "/api/restaurant/tables", staffToken);
  expect(tableList.data.tables.find((t: any) => t.id === t1.id).status).toBe("occupied");

  const bySearch = await api("GET", `/api/restaurant/orders?q=${order.code}`, staffToken);
  expect(bySearch.status).toBe(200);
  expect(bySearch.data.orders.some((o: any) => o.id === order.id)).toBe(true);

  const byStatus = await api("GET", "/api/restaurant/orders?status=new", staffToken);
  expect(byStatus.data.orders.every((o: any) => o.status === "new")).toBe(true);
  expect(byStatus.data.orders.some((o: any) => o.id === order.id)).toBe(true);

  const todayOrders = await api("GET", `/api/restaurant/orders?date=${baseToday}`, staffToken);
  expect(todayOrders.status).toBe(200);
  expect(todayOrders.data.orders.some((o: any) => o.id === order.id)).toBe(true);

  const invalidStatus = await api("PATCH", `/api/restaurant/orders/${order.id}`, staffToken, {
    status: "flying",
  });
  expect(invalidStatus.status).toBe(400);

  const missingStatus = await api("PATCH", `/api/restaurant/orders/${order.id}`, staffToken, {});
  expect(missingStatus.status).toBe(400);

  const preparing = await api("PATCH", `/api/restaurant/orders/${order.id}`, staffToken, {
    status: "preparing",
  });
  expect(preparing.status).toBe(200);
  expect(preparing.data.order.status).toBe("preparing");

  const ready = await api("PATCH", `/api/restaurant/orders/${order.id}`, staffToken, {
    status: "ready",
  });
  expect(ready.data.order.status).toBe("ready");

  const served = await api("PATCH", `/api/restaurant/orders/${order.id}`, staffToken, {
    status: "served",
  });
  expect(served.status).toBe(200);
  expect(served.data.order.status).toBe("served");

  tableList = await api("GET", "/api/restaurant/tables", staffToken);
  expect(tableList.data.tables.find((t: any) => t.id === t1.id).status).toBe("free");

  const missingPatch = await api("PATCH", "/api/restaurant/orders/999999", staffToken, {
    status: "preparing",
  });
  expect(missingPatch.status).toBe(404);
});

test("restaurant table availability and table reservation conflicts", async () => {
  const missing = await api("GET", "/api/restaurant/table-availability", staffToken);
  expect(missing.status).toBe(400);

  const availability = await api(
    "GET",
    `/api/restaurant/table-availability?date=${checkInDate}&time=19:00&party_size=4`,
    staffToken,
  );
  expect(availability.status).toBe(200);
  expect(Array.isArray(availability.data.tables)).toBe(true);
  const availTable = availability.data.tables.find((t: any) => t.name === "T3");
  expect(availTable).toBeTruthy();
  expect(availTable.available).toBe(true);

  const t3 = tables.find((t: any) => t.name === "T3");
  expect(t3).toBeTruthy();

  const created = await api("POST", "/api/restaurant/table-reservations", staffToken, {
    name: "Table Guest",
    phone: "+234 800 000 3333",
    table_id: t3.id,
    date: checkInDate,
    time: "19:00",
    party_size: 4,
  });
  expect(created.status).toBe(201);
  const reservation = created.data.reservation;
  expect(reservation.code).toMatch(/^TR-/);
  expect(reservation.source).toBe("dashboard");
  expect(reservation.status).toBe("confirmed");
  expect(reservation.table_name).toBe("T3");

  const conflict = await api("POST", "/api/restaurant/table-reservations", staffToken, {
    name: "Second Guest",
    phone: "+234 800 000 3334",
    table_id: t3.id,
    date: checkInDate,
    time: "19:00",
    party_size: 2,
  });
  expect(conflict.status).toBe(409);

  const badTable = await api("POST", "/api/restaurant/table-reservations", staffToken, {
    name: "Bad Table Guest",
    date: checkInDate,
    time: "19:00",
    party_size: 2,
    table_id: 999999,
  });
  expect(badTable.status).toBe(404);

  const byDate = await api(
    "GET",
    `/api/restaurant/table-reservations?date=${checkInDate}`,
    staffToken,
  );
  expect(byDate.status).toBe(200);
  expect(byDate.data.reservations.some((r: any) => r.id === reservation.id)).toBe(true);

  const byStatus = await api(
    "GET",
    `/api/restaurant/table-reservations?date=${checkInDate}&status=confirmed`,
    staffToken,
  );
  expect(byStatus.data.reservations.every((r: any) => r.status === "confirmed")).toBe(true);

  const seated = await api("PATCH", `/api/restaurant/table-reservations/${reservation.id}`, staffToken, {
    status: "seated",
  });
  expect(seated.status).toBe(200);
  expect(seated.data.reservation.status).toBe("seated");

  let tableList = await api("GET", "/api/restaurant/tables", staffToken);
  expect(tableList.data.tables.find((t: any) => t.id === t3.id).status).toBe("occupied");

  const invalid = await api("PATCH", `/api/restaurant/table-reservations/${reservation.id}`, staffToken, {
    status: "not_a_status",
  });
  expect(invalid.status).toBe(400);

  const cancelled = await api("PATCH", `/api/restaurant/table-reservations/${reservation.id}`, staffToken, {
    status: "cancelled",
  });
  expect(cancelled.status).toBe(200);
  expect(cancelled.data.reservation.status).toBe("cancelled");

  tableList = await api("GET", "/api/restaurant/tables", staffToken);
  expect(tableList.data.tables.find((t: any) => t.id === t3.id).status).toBe("free");

  const missingPatch = await api("PATCH", "/api/restaurant/table-reservations/999999", staffToken, {
    status: "seated",
  });
  expect(missingPatch.status).toBe(404);
});

test("customers create, search, update and profile timeline", async () => {
  const search = await api("GET", "/api/customers?q=Ada", staffToken);
  expect(search.status).toBe(200);
  expect(search.data.customers.some((c: any) => c.name === "Ada Obi")).toBe(true);

  const missingInput = await api("POST", "/api/customers", staffToken, {});
  expect(missingInput.status).toBe(400);

  const created = await api("POST", "/api/customers", staffToken, {
    name: "Timeline Guest",
    phone: "+234 800 000 4444",
    email: "timeline.guest@example.com",
    notes: "first note",
    tags: "vip",
  });
  expect(created.status).toBe(201);
  const customer = created.data.customer;
  expect(customer.id).toBeTruthy();
  expect(customer.name).toBe("Timeline Guest");
  expect(customer.notes).toBe("first note");
  expect(customer.tags).toBe("vip");

  const patched = await api("PATCH", `/api/customers/${customer.id}`, staffToken, {
    notes: "updated note",
    tags: "vip,repeat",
  });
  expect(patched.status).toBe(200);
  expect(patched.data.customer.notes).toBe("updated note");
  expect(patched.data.customer.tags).toBe("vip,repeat");

  const hotelRes = await api("POST", "/api/hotel/reservations", staffToken, {
    room_id: room502.id,
    guest_name: "Timeline Guest",
    phone: "+234 800 000 4444",
    check_in: secondCheckIn,
    check_out: secondCheckOut,
    guests: 2,
  });
  expect(hotelRes.status).toBe(201);

  const orderRes = await api("POST", "/api/restaurant/orders", staffToken, {
    type: "takeaway",
    customer: { name: "Timeline Guest", phone: "+234 800 000 4444" },
    items: [{ item_id: menuItem.id, qty: 1 }],
  });
  expect(orderRes.status).toBe(201);

  const profileRes = await api("GET", `/api/customers/${customer.id}`, staffToken);
  expect(profileRes.status).toBe(200);
  const profile = profileRes.data.profile;
  expect(profile.customer.id).toBe(customer.id);
  expect(profile.stats.stays).toBeGreaterThanOrEqual(1);
  expect(profile.stats.orders).toBeGreaterThanOrEqual(1);
  expect(profile.stats.totalSpend).toBeGreaterThan(0);
  expect(profile.reservations.length).toBeGreaterThanOrEqual(1);
  expect(profile.orders.length).toBeGreaterThanOrEqual(1);
  expect(profile.orders[0].items.length).toBeGreaterThanOrEqual(1);
  expect(Array.isArray(profile.tableReservations)).toBe(true);
  expect(Array.isArray(profile.conversations)).toBe(true);
  expect(Array.isArray(profile.calls)).toBe(true);
  expect(profile.timeline.some((t: any) => t.type === "hotel")).toBe(true);
  expect(profile.timeline.some((t: any) => t.type === "order")).toBe(true);

  const missing = await api("GET", "/api/customers/999999", staffToken);
  expect(missing.status).toBe(404);
});

test("staff creation admin-only, login linking and audit log", async () => {
  const staffList = await api("GET", "/api/staff", staffToken);
  expect(staffList.status).toBe(403);

  const managerList = await api("GET", "/api/staff", managerToken);
  expect(managerList.status).toBe(200);
  expect(Array.isArray(managerList.data.employees)).toBe(true);
  const adaeze = managerList.data.employees.find((e: any) => e.name === "Adaeze Balogun");
  expect(adaeze).toBeTruthy();
  expect(adaeze.login).toBeTruthy();
  expect(adaeze.login.role).toBe("admin");
  expect(typeof adaeze.login.user_id).toBe("number");
  for (const e of managerList.data.employees) expect("login" in e).toBe(true);

  const managerCreate = await api("POST", "/api/staff", managerToken, {
    name: "Blocked Employee",
    role: "Waiter",
    department: "Food & Beverage",
  });
  expect(managerCreate.status).toBe(403);

  const noLogin = await api("POST", "/api/staff", adminToken, {
    name: "Nora NoLogin",
    role: "Waiter",
    department: "Food & Beverage",
    phone: "+234 800 000 5555",
    email: "nora@palmcourt.demo",
    shift: "Evening",
    notes: "No login employee",
  });
  expect(noLogin.status).toBe(201);
  expect(noLogin.data.employee.name).toBe("Nora NoLogin");
  expect(noLogin.data.employee.login).toBeNull();
  expect(noLogin.data.employee.status).toBe("active");

  const withLogin = await api("POST", "/api/staff", adminToken, {
    name: "Liam Login",
    role: "Front Desk",
    department: "Front Office",
    phone: "+234 800 000 5556",
    email: "liam@palmcourt.demo",
    shift: "Morning",
    login_role: "staff",
    password: "staffpass1",
  });
  expect(withLogin.status).toBe(201);
  const liam = withLogin.data.employee;
  expect(liam.login).toBeTruthy();
  expect(liam.login.email).toBe("liam@palmcourt.demo");
  expect(liam.login.role).toBe("staff");
  expect(liam.login.active).toBe(1);

  const dupLogin = await api("POST", "/api/staff", adminToken, {
    name: "Duplicate Login",
    role: "Waiter",
    department: "Food & Beverage",
    email: "liam@palmcourt.demo",
    login_role: "staff",
  });
  expect(dupLogin.status).toBe(409);

  const badRole = await api("POST", "/api/staff", adminToken, {
    name: "Bad Role",
    role: "Waiter",
    department: "Food & Beverage",
    email: "badrole@palmcourt.demo",
    login_role: "superuser",
  });
  expect(badRole.status).toBe(400);

  const missingFields = await api("POST", "/api/staff", adminToken, {
    name: "No Role",
    department: "Kitchen",
  });
  expect(missingFields.status).toBe(400);

  const liamLogin = await login("liam@palmcourt.demo", "staffpass1");
  expect(liamLogin.status).toBe(200);
  expect(liamLogin.data.user.role).toBe("staff");

  const managerPatch = await api("PATCH", `/api/staff/${liam.id}`, managerToken, {
    shift: "Night",
  });
  expect(managerPatch.status).toBe(403);

  const patched = await api("PATCH", `/api/staff/${liam.id}`, adminToken, {
    shift: "Night",
    status: "on_leave",
    login_role: "manager",
    login_active: true,
  });
  expect(patched.status).toBe(200);
  expect(patched.data.employee.shift).toBe("Night");
  expect(patched.data.employee.status).toBe("on_leave");
  expect(patched.data.employee.login.role).toBe("manager");
  expect(patched.data.employee.login.active).toBe(1);

  const deactivated = await api("PATCH", `/api/staff/${liam.id}`, adminToken, {
    login_active: false,
  });
  expect(deactivated.status).toBe(200);
  expect(deactivated.data.employee.login.active).toBe(0);

  const blockedLogin = await login("liam@palmcourt.demo", "staffpass1");
  expect(blockedLogin.status).toBe(401);

  const addLogin = await api("PATCH", `/api/staff/${noLogin.data.employee.id}`, adminToken, {
    login_role: "staff",
    login_active: true,
  });
  expect(addLogin.status).toBe(200);
  expect(addLogin.data.employee.login).toBeTruthy();
  expect(addLogin.data.employee.login.role).toBe("staff");
  expect(addLogin.data.employee.login.email).toBe("nora@palmcourt.demo");
  expect(addLogin.data.employee.login.active).toBe(1);

  const noraLogin = await login("nora@palmcourt.demo", "demo1234");
  expect(noraLogin.status).toBe(200);
  expect(noraLogin.data.user.role).toBe("staff");

  const noLoginAgain = await api("PATCH", `/api/staff/${noLogin.data.employee.id}`, adminToken, {
    login_role: "none",
  });
  expect(noLoginAgain.status).toBe(200);
  expect(noLoginAgain.data.employee.login.active).toBe(0);

  const badStatus = await api("PATCH", `/api/staff/${liam.id}`, adminToken, {
    status: "zzz",
  });
  expect(badStatus.status).toBe(400);

  const missingPatch = await api("PATCH", "/api/staff/999999", adminToken, { shift: "Night" });
  expect(missingPatch.status).toBe(404);

  const auditStaff = await api("GET", "/api/audit?limit=5", staffToken);
  expect(auditStaff.status).toBe(403);

  const audit = await api("GET", "/api/audit?limit=30", managerToken);
  expect(audit.status).toBe(200);
  expect(Array.isArray(audit.data.entries)).toBe(true);
  expect(audit.data.entries.length).toBeLessThanOrEqual(30);
  expect(audit.data.entries.some((e: any) => e.action === "staff.created")).toBe(true);
  const withDetail = audit.data.entries.find((e: any) => e.detail != null);
  expect(withDetail).toBeTruthy();
  expect(typeof withDetail.detail).toBe("object");

  const limited = await api("GET", "/api/audit?limit=2", managerToken);
  expect(limited.status).toBe(200);
  expect(limited.data.entries.length).toBeLessThanOrEqual(2);
});

test("dashboard overview returns expected fields", async () => {
  const noAuth = await api("GET", "/api/dashboard/overview", null);
  expect(noAuth.status).toBe(401);

  const res = await api("GET", "/api/dashboard/overview", staffToken);
  expect(res.status).toBe(200);
  const data = res.data;
  expect(data.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  expect(data.rooms.total).toBeGreaterThanOrEqual(11);
  expect(typeof data.rooms.occupancyRate).toBe("number");
  expect(typeof data.rooms.inHouse).toBe("number");
  expect(typeof data.rooms.statusCounts).toBe("object");
  expect(typeof data.ordersToday).toBe("number");
  expect(typeof data.revenueToday).toBe("number");
  expect(typeof data.restaurantRevenueToday).toBe("number");
  expect(typeof data.hotelRevenueToday).toBe("number");
  expect(typeof data.activeConversations).toBe("number");
  expect(typeof data.humanTakeovers).toBe("number");
  expect(data.humanTakeovers).toBeGreaterThanOrEqual(1);
  expect(typeof data.callsToday).toBe("number");
  expect(typeof data.pendingPosts).toBe("number");
  expect(typeof data.scheduledPosts).toBe("number");
  expect(Array.isArray(data.arrivalsToday)).toBe(true);
  expect(Array.isArray(data.departuresToday)).toBe(true);
  expect(Array.isArray(data.weekly)).toBe(true);
  expect(data.weekly.length).toBe(7);
  expect(Array.isArray(data.recentBookings)).toBe(true);
  expect(Array.isArray(data.recentOrders)).toBe(true);
  expect(Array.isArray(data.activity)).toBe(true);
  expect(Array.isArray(data.topItems)).toBe(true);
});

test("settings FAQs CRUD, business profile and integrations", async () => {
  const faqs = await api("GET", "/api/settings/faqs", staffToken);
  expect(faqs.status).toBe(200);
  expect(faqs.data.faqs.length).toBeGreaterThanOrEqual(9);
  expect(faqs.data.faqs[0].question).toBeTruthy();

  const staffCreate = await api("POST", "/api/settings/faqs", staffToken, {
    question: "Staff FAQ?",
    answer: "No.",
    keywords: "staff",
  });
  expect(staffCreate.status).toBe(403);

  const invalid = await api("POST", "/api/settings/faqs", managerToken, {
    question: "",
    answer: "Missing question",
  });
  expect(invalid.status).toBe(400);

  const created = await api("POST", "/api/settings/faqs", managerToken, {
    question: "Do you have airport pickup?",
    answer: "Yes, on request.",
    keywords: "airport,pickup,transfer",
  });
  expect(created.status).toBe(201);
  const faq = created.data.faq;
  expect(faq.id).toBeTruthy();
  expect(faq.question).toBe("Do you have airport pickup?");
  expect(faq.keywords).toBe("airport,pickup,transfer");

  const staffPatch = await api("PATCH", `/api/settings/faqs/${faq.id}`, staffToken, {
    answer: "Hacked",
  });
  expect(staffPatch.status).toBe(403);

  const patched = await api("PATCH", `/api/settings/faqs/${faq.id}`, managerToken, {
    answer: "Yes, airport pickup is available on request.",
    keywords: ["airport", "pickup", "transfer", "taxi"],
  });
  expect(patched.status).toBe(200);
  expect(patched.data.faq.answer).toBe("Yes, airport pickup is available on request.");
  expect(patched.data.faq.keywords).toBe("airport,pickup,transfer,taxi");
  expect(patched.data.faq.question).toBe("Do you have airport pickup?");

  const emptyPatch = await api("PATCH", `/api/settings/faqs/${faq.id}`, managerToken, {
    answer: "   ",
  });
  expect(emptyPatch.status).toBe(400);

  const missingPatch = await api("PATCH", "/api/settings/faqs/999999", managerToken, {
    answer: "Nope",
  });
  expect(missingPatch.status).toBe(404);

  const staffDelete = await api("DELETE", `/api/settings/faqs/${faq.id}`, staffToken);
  expect(staffDelete.status).toBe(403);

  const deleted = await api("DELETE", `/api/settings/faqs/${faq.id}`, managerToken);
  expect(deleted.status).toBe(200);
  expect(deleted.data.ok).toBe(true);

  const deletedAgain = await api("DELETE", `/api/settings/faqs/${faq.id}`, managerToken);
  expect(deletedAgain.status).toBe(404);

  const faqsAfter = await api("GET", "/api/settings/faqs", staffToken);
  expect(faqsAfter.data.faqs.some((f: any) => f.id === faq.id)).toBe(false);

  const business = await api("GET", "/api/settings/business", staffToken);
  expect(business.status).toBe(200);
  expect(business.data.business).toEqual({
    name: "Palmcourt Hotel & Kitchen",
    address: "14 Adeola Odeku Street, Victoria Island, Lagos",
    phone: "+234 803 111 2202",
    whatsapp: "+234 803 111 2200",
    email: "hello@palmcourt.demo",
    currency: "NGN",
    check_in: "14:00",
    check_out: "12:00",
    restaurant_hours: "Breakfast 6:30–11:00, Lunch 12:00–16:00, Dinner 18:30–22:30",
    room_service_until: "22:00",
  });

  const integrationsStaff = await api("GET", "/api/settings/integrations", staffToken);
  expect(integrationsStaff.status).toBe(403);

  const integrations = await api("GET", "/api/settings/integrations", managerToken);
  expect(integrations.status).toBe(200);
  expect(integrations.data.whatsapp.webhook).toBe("/api/whatsapp/webhook");
  expect(typeof integrations.data.whatsapp.configured).toBe("boolean");
  expect(integrations.data.voice.webhook).toBe("/api/voice/webhook");
  expect(typeof integrations.data.voice.configured).toBe("boolean");
  expect(typeof integrations.data.llm.configured).toBe("boolean");
  expect(typeof integrations.data.llm.model).toBe("string");

  const audit = await api("GET", "/api/audit?limit=100", adminToken);
  expect(audit.status).toBe(200);
  const actions = (audit.data.entries as any[]).map((e: any) => e.action);
  expect(actions).toContain("settings.faq.created");
  expect(actions).toContain("settings.faq.updated");
  expect(actions).toContain("settings.faq.deleted");
});
