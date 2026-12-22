import { Database } from "bun:sqlite";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { addDays, isoDate, makeCode, nightsBetween, nowIso, today } from "./util";

const DEFAULT_DB = process.env.VERCEL
  ? "/tmp/palmcourt.db"
  : resolve(import.meta.dir, "../data/app.db");
const DB_PATH = process.env.DB_PATH || DEFAULT_DB;

if (DB_PATH !== ":memory:") {
  mkdirSync(dirname(DB_PATH), { recursive: true });
}

export const db = new Database(DB_PATH);
if (DB_PATH !== ":memory:") {
  db.exec("PRAGMA journal_mode = WAL;");
}
db.exec("PRAGMA foreign_keys = ON;");

const SCHEMA = `
CREATE TABLE IF NOT EXISTS employees (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  role TEXT NOT NULL,
  department TEXT NOT NULL,
  phone TEXT,
  email TEXT,
  shift TEXT DEFAULT 'Morning',
  status TEXT DEFAULT 'active',
  hired_at TEXT,
  notes TEXT
);

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'staff',
  employee_id INTEGER REFERENCES employees(id),
  active INTEGER DEFAULT 1,
  created_at TEXT
);

CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  created_at TEXT,
  expires_at TEXT
);

CREATE TABLE IF NOT EXISTS rooms (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  number TEXT NOT NULL UNIQUE,
  type TEXT NOT NULL,
  floor INTEGER NOT NULL,
  capacity INTEGER NOT NULL DEFAULT 2,
  rate INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'available',
  amenities TEXT,
  created_at TEXT
);

CREATE TABLE IF NOT EXISTS customers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  phone TEXT,
  email TEXT,
  notes TEXT,
  tags TEXT,
  created_at TEXT
);

CREATE TABLE IF NOT EXISTS reservations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,
  room_id INTEGER NOT NULL REFERENCES rooms(id),
  customer_id INTEGER REFERENCES customers(id),
  guest_name TEXT NOT NULL,
  phone TEXT,
  check_in TEXT NOT NULL,
  check_out TEXT NOT NULL,
  guests INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'confirmed',
  source TEXT DEFAULT 'dashboard',
  total INTEGER NOT NULL DEFAULT 0,
  notes TEXT,
  created_at TEXT,
  updated_at TEXT
);

CREATE TABLE IF NOT EXISTS restaurant_tables (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE,
  capacity INTEGER NOT NULL,
  zone TEXT NOT NULL DEFAULT 'Indoor',
  status TEXT NOT NULL DEFAULT 'free'
);

CREATE TABLE IF NOT EXISTS menu_categories (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  description TEXT,
  sort INTEGER DEFAULT 0
);

CREATE TABLE IF NOT EXISTS menu_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  category_id INTEGER NOT NULL REFERENCES menu_categories(id),
  name TEXT NOT NULL,
  description TEXT,
  price INTEGER NOT NULL,
  available INTEGER NOT NULL DEFAULT 1,
  tags TEXT,
  prep_minutes INTEGER DEFAULT 15,
  created_at TEXT
);

CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,
  customer_id INTEGER REFERENCES customers(id),
  table_id INTEGER REFERENCES restaurant_tables(id),
  room_id INTEGER,
  type TEXT NOT NULL DEFAULT 'dine_in',
  status TEXT NOT NULL DEFAULT 'new',
  total INTEGER NOT NULL DEFAULT 0,
  notes TEXT,
  source TEXT DEFAULT 'dashboard',
  created_at TEXT,
  updated_at TEXT
);

CREATE TABLE IF NOT EXISTS order_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  item_id INTEGER REFERENCES menu_items(id),
  name TEXT NOT NULL,
  qty INTEGER NOT NULL DEFAULT 1,
  unit_price INTEGER NOT NULL,
  notes TEXT
);

CREATE TABLE IF NOT EXISTS table_reservations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,
  customer_id INTEGER REFERENCES customers(id),
  name TEXT NOT NULL,
  phone TEXT,
  table_id INTEGER REFERENCES restaurant_tables(id),
  date TEXT NOT NULL,
  time TEXT NOT NULL,
  party_size INTEGER NOT NULL DEFAULT 2,
  status TEXT NOT NULL DEFAULT 'confirmed',
  notes TEXT,
  source TEXT DEFAULT 'dashboard',
  created_at TEXT
);

CREATE TABLE IF NOT EXISTS conversations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  channel TEXT NOT NULL DEFAULT 'whatsapp',
  contact TEXT NOT NULL,
  customer_id INTEGER REFERENCES customers(id),
  status TEXT NOT NULL DEFAULT 'ai',
  handoff_reason TEXT,
  agent_state TEXT,
  last_message_at TEXT,
  created_at TEXT
);

CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  conversation_id INTEGER NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  sender TEXT NOT NULL,
  content TEXT NOT NULL,
  meta TEXT,
  created_at TEXT
);

CREATE TABLE IF NOT EXISTS calls (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  caller TEXT NOT NULL,
  customer_id INTEGER REFERENCES customers(id),
  direction TEXT DEFAULT 'inbound',
  status TEXT DEFAULT 'in_progress',
  outcome TEXT,
  duration_sec INTEGER DEFAULT 0,
  summary TEXT,
  transcript TEXT,
  state TEXT,
  started_at TEXT,
  ended_at TEXT
);

CREATE TABLE IF NOT EXISTS social_posts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  platform TEXT NOT NULL,
  format TEXT NOT NULL DEFAULT 'image',
  topic TEXT,
  caption TEXT NOT NULL,
  hashtags TEXT,
  media_prompt TEXT,
  media TEXT,
  status TEXT NOT NULL DEFAULT 'draft',
  scheduled_at TEXT,
  published_at TEXT,
  metrics TEXT,
  created_by TEXT,
  created_at TEXT
);

CREATE TABLE IF NOT EXISTS faqs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  question TEXT NOT NULL,
  answer TEXT NOT NULL,
  keywords TEXT
);

CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  actor TEXT NOT NULL DEFAULT 'system',
  action TEXT NOT NULL,
  entity TEXT,
  entity_id TEXT,
  detail TEXT,
  created_at TEXT
);

CREATE TABLE IF NOT EXISTS app_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_reservations_room_dates ON reservations(room_id, check_in, check_out);
CREATE INDEX IF NOT EXISTS idx_orders_created ON orders(created_at);
CREATE INDEX IF NOT EXISTS idx_messages_conversation ON messages(conversation_id);
CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_log(created_at);
`;

db.exec(SCHEMA);

export function queryAll<T = any>(sql: string, ...params: any[]): T[] {
  return db.query(sql).all(...params) as T[];
}

export function queryOne<T = any>(sql: string, ...params: any[]): T | null {
  return (db.query(sql).get(...params) as T | null) ?? null;
}

export function run(sql: string, ...params: any[]): { lastInsertRowid: number; changes: number } {
  const res = db.query(sql).run(...params);
  return { lastInsertRowid: Number(res.lastInsertRowid), changes: Number(res.changes) };
}

export function addAudit(actor: string, action: string, entity?: string, entityId?: string | number, detail?: unknown) {
  run(
    "INSERT INTO audit_log (actor, action, entity, entity_id, detail, created_at) VALUES (?, ?, ?, ?, ?, ?)",
    actor,
    action,
    entity ?? null,
    entityId != null ? String(entityId) : null,
    detail != null ? JSON.stringify(detail) : null,
    nowIso(),
  );
}

export function isSeeded(): boolean {
  const row = queryOne<{ c: number }>("SELECT COUNT(*) as c FROM users");
  return !!row && row.c > 0;
}

export async function seedDatabase() {
  if (isSeeded()) return;
  const now = nowIso();
  const t = today();

  // ---------- Employees & users ----------
  const employees = [
    ["Adaeze Balogun", "General Manager", "Management", "+234 803 111 2201", "adaeze@palmcourt.demo", "Morning", "active", "2019-03-01", "Oversees both hotel and restaurant"],
    ["Kelechi Nwosu", "Front Desk Manager", "Front Office", "+234 803 111 2202", "kelechi@palmcourt.demo", "Morning", "active", "2021-06-14", "Rooms inventory and guest arrivals"],
    ["Tunde Bakare", "Head Chef", "Kitchen", "+234 803 111 2203", "tunde@palmcourt.demo", "Evening", "active", "2020-01-20", "Owns the menu and kitchen pass"],
    ["Chioma Eze", "Restaurant Supervisor", "Food & Beverage", "+234 803 111 2204", "chioma@palmcourt.demo", "Evening", "active", "2022-09-05", "Floor, table plan and service"],
    ["Yusuf Ibrahim", "Front Desk", "Front Office", "+234 803 111 2205", "yusuf@palmcourt.demo", "Night", "active", "2023-02-11", "Night audit and late check-ins"],
    ["Blessing Okon", "Housekeeper", "Housekeeping", "+234 803 111 2206", "blessing@palmcourt.demo", "Morning", "active", "2022-04-18", "Room turnover and cleaning board"],
    ["Emeka Obi", "Waiter", "Food & Beverage", "+234 803 111 2207", "emeka@palmcourt.demo", "Evening", "active", "2024-01-08", "Terrace section"],
    ["Halima Sani", "Social Media", "Marketing", "+234 803 111 2208", "halima@palmcourt.demo", "Morning", "on_leave", "2024-05-02", "Instagram & TikTok calendar"],
  ];
  for (const e of employees) {
    run(
      "INSERT INTO employees (name, role, department, phone, email, shift, status, hired_at, notes) VALUES (?,?,?,?,?,?,?,?,?)",
      ...e,
    );
  }

  const demoHash = await Bun.password.hash("demo1234", { algorithm: "argon2id" });
  const users = [
    ["Adaeze Balogun", "admin@palmcourt.demo", "admin", 1],
    ["Kelechi Nwosu", "manager@palmcourt.demo", "manager", 2],
    ["Yusuf Ibrahim", "staff@palmcourt.demo", "staff", 5],
  ];
  for (const u of users) {
    run(
      "INSERT INTO users (name, email, password_hash, role, employee_id, active, created_at) VALUES (?,?,?,?,?,1,?)",
      u[0], u[1], demoHash, u[2], u[3], now,
    );
  }

  // ---------- Rooms ----------
  const rooms: [string, string, number, number, number, string][] = [
    ["101", "Standard", 1, 2, 45000, "Queen bed · AC · Smart TV · Wi-Fi"],
    ["102", "Standard", 1, 2, 45000, "Queen bed · AC · Smart TV · Wi-Fi"],
    ["103", "Standard", 1, 2, 45000, "Queen bed · AC · Work desk · Wi-Fi"],
    ["201", "Deluxe", 2, 2, 65000, "King bed · Balcony · AC · Smart TV · Wi-Fi"],
    ["202", "Deluxe", 2, 2, 65000, "King bed · City view · AC · Smart TV · Wi-Fi"],
    ["203", "Deluxe", 2, 2, 65000, "King bed · AC · Smart TV · Wi-Fi"],
    ["204", "Deluxe", 2, 2, 65000, "King bed · Balcony · AC · Smart TV · Wi-Fi"],
    ["301", "Suite", 3, 3, 120000, "King bed · Living room · Bathtub · Balcony · Wi-Fi"],
    ["302", "Suite", 3, 3, 120000, "King bed · Living room · City view · Wi-Fi"],
    ["401", "Family", 4, 4, 95000, "Two queen beds · Sofa bed · Kitchenette · Wi-Fi"],
    ["402", "Family", 4, 4, 95000, "Two queen beds · Kitchenette · Balcony · Wi-Fi"],
  ];
  for (const r of rooms) {
    run(
      "INSERT INTO rooms (number, type, floor, capacity, rate, status, amenities, created_at) VALUES (?,?,?,?,?,?,?,?)",
      r[0], r[1], r[2], r[3], r[4], "available", r[5], now,
    );
  }
  const roomByNumber = (n: string) => queryOne<{ id: number; rate: number }>("SELECT id, rate FROM rooms WHERE number = ?", n)!;

  // ---------- Customers ----------
  const customers = [
    ["Ada Obi", "+234 802 100 0001", "ada.obi@example.com", "Returning guest, prefers high floor", "vip,repeat"],
    ["Tunde Bakare", "+234 802 100 0002", "tunde.b@example.com", "Books dinner reservations often", "repeat"],
    ["Grace Eze", "+234 802 100 0003", "grace.eze@example.com", "", "repeat"],
    ["Ibrahim Musa", "+234 802 100 0004", "ibrahim.musa@example.com", "Arriving with family", "new"],
    ["Ngozi Okafor", "+234 802 100 0005", "ngozi.o@example.com", "Allergic to peanuts", "repeat"],
    ["Femi Adeyemi", "+234 802 100 0006", "femi.a@example.com", "", "new"],
    ["Sarah Johnson", "+234 802 100 0007", "sarah.j@example.com", "Business traveller, needs invoice", "repeat"],
  ];
  for (const c of customers) {
    run(
      "INSERT INTO customers (name, phone, email, notes, tags, created_at) VALUES (?,?,?,?,?,?)",
      c[0], c[1], c[2], c[3], c[4], now,
    );
  }
  const custByPhone = (p: string) => queryOne<{ id: number }>("SELECT id FROM customers WHERE phone = ?", p);
  const c = (i: number) => custByPhone(customers[i][1])!.id;

  // ---------- Hotel reservations ----------
  const resv = (
    roomNumber: string, customerIdx: number, guest: string, phone: string, ci: string, co: string,
    guests: number, status: string, source: string, notes = "",
  ) => {
    const room = roomByNumber(roomNumber);
    const total = room.rate * nightsBetween(ci, co);
    run(
      `INSERT INTO reservations (code, room_id, customer_id, guest_name, phone, check_in, check_out, guests, status, source, total, notes, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      makeCode("RSV"), room.id, c(customerIdx), guest, phone, ci, co, guests, status, source, total, notes, now, now,
    );
  };
  // In-house guests (rooms get marked occupied below)
  resv("201", 0, "Ada Obi", customers[0][1], addDays(t, -1), addDays(t, 2), 2, "checked_in", "whatsapp", "Late checkout requested for final day");
  resv("301", 2, "Grace Eze", customers[2][1], addDays(t, -2), addDays(t, 1), 2, "checked_in", "dashboard");
  // Arrivals today
  resv("101", 1, "Tunde Bakare", customers[1][1], t, addDays(t, 1), 1, "confirmed", "phone", "Estimated arrival 6pm");
  // Future / pending
  resv("204", 3, "Ibrahim Musa", customers[3][1], addDays(t, 1), addDays(t, 4), 4, "confirmed", "whatsapp", "Family stay, extra pillows");
  resv("302", 5, "Femi Adeyemi", customers[5][1], addDays(t, 3), addDays(t, 5), 2, "pending", "whatsapp");
  // Past
  resv("102", 4, "Ngozi Okafor", customers[4][1], addDays(t, -6), addDays(t, -4), 1, "checked_out", "dashboard");
  resv("202", 6, "Sarah Johnson", customers[6][1], addDays(t, -3), addDays(t, -1), 1, "checked_out", "phone");
  resv("401", 1, "Tunde Bakare", customers[1][1], addDays(t, -12), addDays(t, -9), 4, "checked_out", "dashboard");

  run("UPDATE rooms SET status = 'occupied' WHERE number IN ('201','301')");
  run("UPDATE rooms SET status = 'cleaning' WHERE number = '103'");

  // ---------- Restaurant tables ----------
  const tables: [string, number, string][] = [
    ["T1", 2, "Indoor"], ["T2", 2, "Indoor"], ["T3", 4, "Indoor"], ["T4", 4, "Indoor"],
    ["T5", 4, "Terrace"], ["T6", 2, "Terrace"], ["T7", 6, "Terrace"], ["T8", 4, "Terrace"],
    ["T9", 8, "Private"], ["T10", 10, "Private"],
  ];
  for (const tb of tables) {
    run("INSERT INTO restaurant_tables (name, capacity, zone, status) VALUES (?,?,?,'free')", tb[0], tb[1], tb[2]);
  }
  const tableByName = (n: string) => queryOne<{ id: number }>("SELECT id FROM restaurant_tables WHERE name = ?", n)!.id;

  // ---------- Menu ----------
  const menu: Record<string, { desc: string; items: [string, string, number, string[], number][] }> = {
    "Rice & Mains": {
      desc: "The heart of the kitchen",
      items: [
        ["Smoked Jollof Rice", "Party-style smoky jollof with grilled chicken and fried plantain", 8500, ["signature", "popular"], 20],
        ["Pounded Yam & Egusi", "Smooth pounded yam with rich melon seed soup and assorted meat", 10500, ["popular"], 25],
        ["Ofada Rice & Ayamase", "Local ofada rice with green pepper sauce and beef", 9500, ["spicy"], 25],
        ["Coconut Fried Rice", "Coconut-scented fried rice with prawns and vegetables", 9000, [], 20],
        ["Native Pepper Soup", "Catfish pepper soup with scent leaf and calabash nutmeg", 7000, ["spicy"], 15],
      ],
    },
    "From the Grill": {
      desc: "Charcoal-grilled to order",
      items: [
        ["Grilled Tilapia", "Whole tilapia with pepper sauce and roasted potatoes", 14000, ["signature"], 30],
        ["Suya Platter", "Beef suya with yaji spice, onions and fresh tomatoes", 9500, ["spicy", "popular"], 20],
        ["Peppered Chicken", "Half chicken in scotch bonnet glaze", 9000, ["spicy"], 25],
        ["Grilled Prawns", "Tiger prawns with garlic butter and lime", 16500, [], 25],
      ],
    },
    "Small Chops": {
      desc: "For the table to share",
      items: [
        ["Small Chops Platter", "Puff puff, samosa, spring rolls and peppered gizzard", 8000, ["popular"], 15],
        ["Puff Puff (6 pcs)", "Golden fried dough balls dusted with sugar", 3000, [], 10],
        ["Fried Plantain", "Sweet ripe plantain, lightly salted", 2500, [], 10],
      ],
    },
    Breakfast: {
      desc: "Served 6:30 – 11:00",
      items: [
        ["Full Palmcourt Breakfast", "Eggs any style, sausage, baked beans, toast and fruit", 9500, ["popular"], 15],
        ["Pancake Stack", "Buttermilk pancakes with honey butter and berries", 5500, [], 15],
        ["Akara & Pap", "Crispy bean cakes with warm ogi", 4000, [], 12],
      ],
    },
    Drinks: {
      desc: "Bar and fresh juices",
      items: [
        ["Chapman", "House Chapman with cucumber and citrus", 3500, ["popular"], 5],
        ["Zobo", "Chilled hibiscus infusion with ginger", 2500, [], 5],
        ["Fresh Orange Juice", "Pressed to order", 3000, [], 6],
        ["Bottled Water", "75cl", 1000, [], 1],
      ],
    },
    Desserts: {
      desc: "Sweet finish",
      items: [
        ["Chocolate Fudge Cake", "Warm slice with vanilla sauce", 4500, ["popular"], 10],
        ["Vanilla Ice Cream", "Two scoops with caramel drizzle", 3000, [], 5],
      ],
    },
  };
  let sort = 0;
  for (const [catName, cat] of Object.entries(menu)) {
    const catRes = run("INSERT INTO menu_categories (name, description, sort) VALUES (?,?,?)", catName, cat.desc, sort++);
    for (const it of cat.items) {
      run(
        "INSERT INTO menu_items (category_id, name, description, price, available, tags, prep_minutes, created_at) VALUES (?,?,?,?,1,?,?,?)",
        catRes.lastInsertRowid, it[0], it[1], it[2], it[3].join(","), it[4], now,
      );
    }
  }
  const menuByName = (n: string) => queryOne<{ id: number; name: string; price: number }>("SELECT id, name, price FROM menu_items WHERE name = ?", n)!;

  // ---------- Orders ----------
  const order = (
    code: string, customerIdx: number | null, tableName: string | null, type: string, status: string,
    source: string, daysAgo: number, hour: number, itemsSpec: [string, number][], notes = "",
  ) => {
    let total = 0;
    const lines = itemsSpec.map(([name, qty]) => {
      const mi = menuByName(name);
      total += mi.price * qty;
      return { ...mi, qty };
    });
    const d = new Date();
    d.setDate(d.getDate() - daysAgo);
    d.setHours(hour, 15 + Math.floor(Math.random() * 40), 0, 0);
    const createdAt = d.toISOString();
    const oRes = run(
      `INSERT INTO orders (code, customer_id, table_id, type, status, total, notes, source, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?)`,
      code, customerIdx != null ? c(customerIdx) : null, tableName ? tableByName(tableName) : null,
      type, status, total, notes, source, createdAt, createdAt,
    );
    for (const l of lines) {
      run("INSERT INTO order_items (order_id, item_id, name, qty, unit_price) VALUES (?,?,?,?,?)", oRes.lastInsertRowid, l.id, l.name, l.qty, l.price);
    }
    return oRes.lastInsertRowid;
  };

  // Today
  order(makeCode("ORD"), 0, "T3", "dine_in", "new", "whatsapp", 0, 12, [["Smoked Jollof Rice", 2], ["Chapman", 2]], "Guest waiting on terrace side");
  order(makeCode("ORD"), 1, null, "room_service", "preparing", "phone", 0, 13, [["Grilled Tilapia", 1], ["Fresh Orange Juice", 1]], "Deliver to Room 201");
  order(makeCode("ORD"), 2, "T5", "dine_in", "ready", "dashboard", 0, 13, [["Suya Platter", 1], ["Puff Puff (6 pcs)", 1], ["Zobo", 1]]);
  order(makeCode("ORD"), 3, "T1", "dine_in", "served", "dashboard", 0, 11, [["Full Palmcourt Breakfast", 2], ["Fresh Orange Juice", 2]]);
  // Last 7 days for the revenue chart
  order(makeCode("ORD"), 4, "T2", "dine_in", "served", "dashboard", 1, 19, [["Smoked Jollof Rice", 1], ["Peppered Chicken", 1], ["Chapman", 1]]);
  order(makeCode("ORD"), 5, "T7", "dine_in", "served", "whatsapp", 1, 20, [["Grilled Tilapia", 2], ["Small Chops Platter", 2], ["Chapman", 4]]);
  order(makeCode("ORD"), null, null, "takeaway", "served", "phone", 2, 12, [["Pounded Yam & Egusi", 1], ["Zobo", 1]]);
  order(makeCode("ORD"), 1, "T4", "dine_in", "served", "dashboard", 2, 19, [["Suya Platter", 2], ["Grilled Prawns", 1], ["Chapman", 3]]);
  order(makeCode("ORD"), 6, "T9", "dine_in", "served", "dashboard", 3, 18, [["Grilled Tilapia", 1], ["Smoked Jollof Rice", 2], ["Chocolate Fudge Cake", 2]]);
  order(makeCode("ORD"), null, null, "takeaway", "served", "whatsapp", 3, 13, [["Small Chops Platter", 1], ["Puff Puff (6 pcs)", 2]]);
  order(makeCode("ORD"), 2, "T3", "dine_in", "served", "dashboard", 4, 14, [["Coconut Fried Rice", 2], ["Grilled Prawns", 1], ["Fresh Orange Juice", 2]]);
  order(makeCode("ORD"), 0, "T6", "dine_in", "served", "dashboard", 4, 19, [["Native Pepper Soup", 1], ["Peppered Chicken", 1], ["Chapman", 2]]);
  order(makeCode("ORD"), null, "T8", "dine_in", "served", "dashboard", 5, 19, [["Ofada Rice & Ayamase", 2], ["Fried Plantain", 2], ["Zobo", 2]]);
  order(makeCode("ORD"), 4, "T2", "dine_in", "served", "phone", 5, 12, [["Smoked Jollof Rice", 1], ["Full Palmcourt Breakfast", 1]]);
  order(makeCode("ORD"), 1, "T5", "dine_in", "served", "dashboard", 6, 19, [["Grilled Tilapia", 1], ["Suya Platter", 1], ["Chapman", 2]]);
  order(makeCode("ORD"), null, null, "takeaway", "served", "whatsapp", 6, 12, [["Smoked Jollof Rice", 1], ["Puff Puff (6 pcs)", 1]]);

  // ---------- Table reservations ----------
  const tableRes = (name: string, phone: string, tableName: string, date: string, time: string, party: number, status: string, source: string, notes = "") => {
    const cust = custByPhone(phone);
    run(
      `INSERT INTO table_reservations (code, customer_id, name, phone, table_id, date, time, party_size, status, notes, source, created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
      makeCode("TR"), cust?.id ?? null, name, phone, tableByName(tableName), date, time, party, status, notes, source, now,
    );
  };
  tableRes("Ada Obi", customers[0][1], "T5", t, "19:00", 4, "confirmed", "whatsapp", "Anniversary dinner, window table if possible");
  tableRes("Tunde Bakare", customers[1][1], "T2", t, "13:00", 2, "seated", "dashboard");
  tableRes("Grace Eze", customers[2][1], "T9", t, "20:00", 8, "confirmed", "phone", "Private room");
  tableRes("Ngozi Okafor", customers[4][1], "T3", addDays(t, 1), "19:30", 4, "confirmed", "whatsapp");
  tableRes("Sarah Johnson", customers[6][1], "T6", addDays(t, 1), "12:30", 2, "confirmed", "dashboard");

  // ---------- Conversations ----------
  const conv1 = run(
    `INSERT INTO conversations (channel, contact, customer_id, status, last_message_at, created_at)
     VALUES ('whatsapp', ?, ?, 'ai', ?, ?)`,
    customers[0][1], c(0), now, now,
  ).lastInsertRowid;
  const msg = (cid: number, sender: string, content: string, minsAgo = 0) => {
    const at = new Date(Date.now() - minsAgo * 60000).toISOString();
    run("INSERT INTO messages (conversation_id, sender, content, created_at) VALUES (?,?,?,?)", cid, sender, content, at);
  };
  msg(conv1, "customer", "Hi, do you have a deluxe room for this weekend? 👋", 42);
  msg(conv1, "ai", "Hello Ada! Yes — we have Deluxe rooms available this weekend at ₦65,000 per night. Would you like me to hold one for you?", 41);
  msg(conv1, "customer", "Yes please, Friday to Sunday for 2", 40);
  msg(conv1, "ai", "Booked! Deluxe Room 203, Friday to Sunday, 2 guests — ₦130,000 total. I've sent the confirmation to this chat. Anything else?", 39);

  const conv2 = run(
    `INSERT INTO conversations (channel, contact, customer_id, status, handoff_reason, last_message_at, created_at)
     VALUES ('whatsapp', ?, ?, 'human', 'Guest asked to speak to a manager about a refund', ?, ?)`,
    customers[2][1], c(2), now, now,
  ).lastInsertRowid;
  msg(conv2, "customer", "My room AC is not cooling properly and I have been waiting 30 minutes.", 18);
  msg(conv2, "ai", "I'm sorry about that, Grace. I'm connecting you with our front desk manager right now — someone will reply here shortly.", 17);
  msg(conv2, "staff", "Hi Grace, Kelechi here. I'm sending housekeeping up and have a fan on standby. We'll fix the AC within the next 15 minutes.", 12);

  // ---------- Calls ----------
  const call1Id = run(
    `INSERT INTO calls (caller, customer_id, direction, status, outcome, duration_sec, summary, transcript, state, started_at, ended_at)
     VALUES (?, ?, 'inbound', 'completed', 'booked', 96, ?, ?, '{}', ?, ?)`,
    customers[3][1], c(3),
    "Booked a Deluxe room for Ibrahim Musa: 1–4 nights from tomorrow for 2 guests. Confirmation sent by WhatsApp.",
    JSON.stringify([
      { role: "agent", text: "Good evening, thank you for calling Palmcourt Hotel and Kitchen. How can I help you tonight?" },
      { role: "caller", text: "Hi, I'd like to book a room for tomorrow for two nights." },
      { role: "agent", text: "I'd be happy to help. I have Deluxe rooms at ₦65,000 per night and a Family room at ₦95,000. Which would you prefer?" },
      { role: "caller", text: "The Deluxe is fine. Two guests." },
      { role: "agent", text: "Great — I have you down for a Deluxe room for two guests, checking in tomorrow. I'm sending your confirmation by WhatsApp now. Is there anything else?" },
      { role: "caller", text: "No, that's all. Thank you." },
    ]),
    new Date(Date.now() - 2 * 3600000).toISOString(),
    new Date(Date.now() - 2 * 3600000 + 96000).toISOString(),
  ).lastInsertRowid;

  run(
    `INSERT INTO calls (caller, customer_id, direction, status, outcome, duration_sec, summary, transcript, state, started_at, ended_at)
     VALUES (?, NULL, 'inbound', 'missed', 'missed', 0, 'Missed call — no answer after 5 rings.', ?, '{}', ?, ?)`,
    "+234 806 440 9912",
    JSON.stringify([]),
    new Date(Date.now() - 5 * 3600000).toISOString(),
    new Date(Date.now() - 5 * 3600000).toISOString(),
  );

  // ---------- Social posts ----------
  const socialPost = (
    platform: string, format: string, topic: string, caption: string, hashtags: string, mediaPrompt: string,
    status: string, scheduledDays: number | null, publishedDaysAgo: number | null, metrics: Record<string, number> | null, createdBy = "Halima Sani",
  ) => {
    const schedAt = scheduledDays != null ? new Date(Date.now() + scheduledDays * 86400000).toISOString() : null;
    const pubAt = publishedDaysAgo != null ? new Date(Date.now() - publishedDaysAgo * 86400000).toISOString() : null;
    run(
      `INSERT INTO social_posts (platform, format, topic, caption, hashtags, media_prompt, status, scheduled_at, published_at, metrics, created_by, created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
      platform, format, topic, caption, hashtags, mediaPrompt, status, schedAt, pubAt,
      metrics ? JSON.stringify(metrics) : null, createdBy, now,
    );
  };
  socialPost(
    "instagram", "image", "Weekend brunch at Palmcourt",
    "Slow Saturday mornings start with our Full Palmcourt Breakfast — eggs your way, golden akara, and freshly pressed juice. Served until 11am. 🌿",
    "#PalmcourtLagos #BrunchInLagos #WeekendBrunch #LagosEats",
    "Sunlit terrace table with a plated full breakfast, warm linen tones, soft morning light, editorial food photography",
    "published", null, 2, { reach: 4820, likes: 312, comments: 28, shares: 19, saves: 44 },
  );
  socialPost(
    "instagram", "image", "Behind the kitchen — smoked jollof",
    "The sound of the pot lid lifting at noon. Our smoked jollof is cooked on firewood, the party way — every single day.",
    "#SmokedJollof #PalmcourtKitchen #LagosFoodie #NigerianFood",
    "Close-up of smoky party jollof rice in a copper pot with grill smoke rising, moody warm lighting, chef hands in frame",
    "published", null, 5, { reach: 7310, likes: 540, comments: 61, shares: 38, saves: 89 },
  );
  socialPost(
    "tiktok", "reel", "POV: your room is ready",
    "POV: you just checked into room 301 and the city is right outside your window 🌇 #PalmcourtHotel #LagosStaycation",
    "#PalmcourtHotel #LagosHotels #Staycation #SuiteTour",
    "Vertical walkthrough of a warm minimalist hotel suite with balcony overlooking the city at golden hour, handheld camera",
    "published", null, 3, { reach: 12400, likes: 980, comments: 74, shares: 120, saves: 66 },
  );
  socialPost(
    "tiktok", "reel", "Suya night — 15 second recipe",
    "Suya spice, fire, and patience. Here's how our grill gets that char. 🔥",
    "#Suya #NigerianBBQ #LagosStreetFood #PalmcourtKitchen",
    "Fast-paced vertical video of beef suya being turned over charcoal grill, spice dusting in slow motion, neon street glow",
    "published", null, 7, { reach: 18900, likes: 1620, comments: 140, shares: 260, saves: 95 },
  );
  socialPost(
    "instagram", "story", "Midweek dinner offer",
    "Date night sorted — two mains and a Chapman for two, every Wednesday. Book through WhatsApp in our bio. 🍽️",
    "#PalmcourtLagos #DateNightLagos #DinnerForTwo",
    "Moody dinner table for two with shared suya platter and two Chapman cocktails, candlelight, terracotta plates",
    "published", null, 1, { reach: 2140, likes: 118, comments: 9, shares: 12, saves: 21 },
  );
  socialPost(
    "instagram", "image", "Suite Sundays",
    "Suite Sundays: late checkout at 2pm, breakfast for two, and a balcony view of the city waking up. Limited rooms each week.",
    "#PalmcourtHotel #SuiteSunday #LagosStaycation #WeekendGetaway",
    "Elegant hotel suite living room with morning sunlight through sheer curtains, breakfast tray on the coffee table, calm warm palette",
    "scheduled", 1, null, null,
  );
  socialPost(
    "tiktok", "reel", "Meet our head chef, Tunde",
    "He's been perfecting the grill for nine years. Meet Chef Tunde, the man behind the flame. 👨‍🍳",
    "#MeetTheTeam #PalmcourtKitchen #HeadChef #LagosFood",
    "Vertical portrait of a Nigerian head chef plating grilled tilapia in a busy kitchen, warm documentary lighting",
    "scheduled", 2, null, null,
  );
  socialPost(
    "instagram", "image", "New cocktail menu drop",
    "Something citrus, something smoky, something new — our bar menu lands Friday. Save this for later.",
    "#NewMenu #PalmcourtBar #LagosCocktails",
    "Overhead flatlay of three craft cocktails on a dark wood bar with citrus and herbs, editorial styling",
    "pending_approval", null, null, null,
  );
  socialPost(
    "tiktok", "reel", "Family suite room tour",
    "Traveling with the whole crew? The Family room at Palmcourt sleeps four and has a kitchenette for late-night cravings.",
    "#FamilyTravel #LagosHotels #FamilySuite #PalmcourtHotel",
    "Vertical tour of a bright family hotel room with two queen beds and a kitchenette, kids suitcases, cheerful natural light",
    "draft", null, null, null,
  );

  // ---------- FAQs ----------
  const faqs: [string, string, string][] = [
    ["Check-in and check-out times", "Check-in starts from 2:00 PM and check-out is at 12:00 noon. Early check-in and late check-out can be arranged subject to availability.", "check in,checkout,check-in,check out,arrival,departure,early,late"],
    ["Wi-Fi", "Complimentary high-speed Wi-Fi is available in all rooms and public areas. Guests receive the network name and password at check-in.", "wifi,wi-fi,internet,password,network"],
    ["Parking", "Free secure on-site parking is available for guests and restaurant visitors, with 24/7 security at the gate.", "parking,car,park,valet,security"],
    ["Restaurant opening hours", "Breakfast is served 6:30–11:00 AM, lunch 12:00–4:00 PM and dinner 6:30–10:30 PM daily. Room service is available until 10:00 PM.", "restaurant,hours,open,close,breakfast,lunch,dinner,room service"],
    ["Breakfast", "Breakfast is included for room guests on most rates and served in the restaurant from 6:30 to 11:00 AM. A Full Palmcourt Breakfast is ₦9,500 for non-resident guests.", "breakfast,included,morning,meal"],
    ["Payment methods", "We accept bank transfers, debit and credit cards, and cash. Payment links can be sent by WhatsApp for room bookings.", "pay,payment,card,transfer,cash,invoice,refund"],
    ["Cancellation policy", "Free cancellation up to 24 hours before check-in. Later cancellations attract one night's charge. Restaurant table reservations are free to cancel.", "cancel,cancellation,refund,policy,deposit"],
    ["Pets", "Pets are not allowed in guest rooms, with the exception of registered assistance animals.", "pet,pets,dog,animal"],
    ["Contact the front desk", "You can reach the front desk at +234 803 111 2202 or ask here any time.", "phone,number,contact,speak,human,agent,manager,complaint"],
  ];
  for (const f of faqs) {
    run("INSERT INTO faqs (question, answer, keywords) VALUES (?,?,?)", f[0], f[1], f[2]);
  }

  // ---------- Audit log ----------
  addAudit("system", "seed", "database", undefined, { seeded: true });
  addAudit("Adaeze Balogun", "reservation.checked_in", "reservation", 1, { guest: "Ada Obi", room: "201" });
  addAudit("Kelechi Nwosu", "room.status", "room", "103", { from: "available", to: "cleaning" });
}

if (import.meta.main) {
  await seedDatabase();
  console.log("Seeded:", queryOne<{ c: number }>("SELECT COUNT(*) as c FROM rooms")!.c, "rooms");
}
