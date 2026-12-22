import { test, expect, beforeAll } from "bun:test";

process.env.DB_PATH = `/tmp/palmcourt-test-smart-${Date.now()}-${Math.random().toString(36).slice(2)}.db`;
delete process.env.LLM_API_KEY;
delete process.env.OPENAI_API_KEY;
delete process.env.WHATSAPP_TOKEN;
delete process.env.WHATSAPP_PHONE_NUMBER_ID;
delete process.env.WHATSAPP_VERIFY_TOKEN;

const { seedDatabase, queryOne, queryAll } = await import("../db");
await seedDatabase();
const { fetchHandler } = await import("../server");
const { canonicalize, detectLanguage } = await import("../agent/lang");

let token = "";

async function api(path: string, opts: { method?: string; body?: any } = {}) {
  const res = await fetchHandler(
    new Request(`http://localhost${path}`, {
      method: opts.method || "GET",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    }),
  );
  const data: any = await res.json().catch(() => null);
  return { status: res.status, data };
}

async function send(contact: string, name: string, message: string) {
  const res = await api("/api/inbox/simulate", { method: "POST", body: { contact, name, message } });
  expect(res.status).toBe(200);
  return res.data as { conversation: any; messages: any[]; reply: string | null; handoff: boolean };
}

beforeAll(async () => {
  // sanity: secrets absent means deterministic brain path
  expect(process.env.LLM_API_KEY).toBeUndefined();
  const res = await fetchHandler(
    new Request("http://localhost/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "admin@palmcourt.demo", password: "demo1234" }),
    }),
  );
  const data: any = await res.json();
  token = data.token;
  expect(token).toBeTruthy();
});

test("language detection and canonicalisation understand Hausa, Igbo, Yoruba and Pidgin", () => {
  expect(detectLanguage("Sannu, ina son daki")).toBe("ha");
  expect(detectLanguage("Kedu! Achọrọ m ụlọ")).toBe("ig");
  expect(detectLanguage("Ẹ káàbọ̀, mo fẹ́ yàrá")).toBe("yo");
  expect(detectLanguage("Abeg I wan room")).toBe("pcm");
  expect(detectLanguage("I want to book a room")).toBe("en");

  expect(canonicalize("Ina son daki na dare biyu")).toContain("room");
  expect(canonicalize("Ina son daki na dare biyu")).toContain("2 nights");
  expect(canonicalize("mmadụ abụọ")).toBe("2 guests");
  expect(canonicalize("jollof meji ati chapman kan")).toBe("jollof 2 and chapman 1");
  expect(canonicalize("ba ni ruwa biyu")).toContain("2 water");
  expect(canonicalize("My name is Ola")).toBe("My name is Ola".replace("My", "my")); // protected from Yoruba "ola" -> tomorrow
});

test("food order: quantity edits update the cart instead of double-adding", async () => {
  const contact = "+234 800 777 0001";
  const name = "Ada Obi";
  await send(contact, name, "I want to order food");
  const r1 = await send(contact, name, "small chops would be soo good");
  expect(r1.reply).toContain("1× Small Chops Platter");

  const r2 = await send(contact, name, "make it 5");
  expect(r2.reply).toContain("5× Small Chops Platter");
  expect(r2.reply).toContain("₦40,000");
  expect(r2.reply).not.toContain("6×");

  const r3 = await send(contact, name, "i want 6 small chops");
  expect(r3.reply).toContain("6× Small Chops Platter");
  expect(r3.reply).toContain("₦48,000");

  const r4 = await send(contact, name, "remove one");
  expect(r4.reply).toContain("5× Small Chops Platter");

  const r5 = await send(contact, name, "make it takeaway");
  expect(r5.reply).toContain("(takeaway)");

  const r6 = await send(contact, name, "yes");
  expect(r6.reply).toContain("Order confirmed!");
  const order = queryOne<any>(
    "SELECT o.id, o.total, o.type FROM orders o JOIN customers c ON c.id = o.customer_id WHERE c.phone = ? ORDER BY o.id DESC LIMIT 1",
    contact,
  );
  expect(order.type).toBe("takeaway");
  const item = queryAll<any>("SELECT name, qty FROM order_items WHERE order_id = ?", order.id);
  expect(item.length).toBe(1);
  expect(item[0].name).toBe("Small Chops Platter");
  expect(item[0].qty).toBe(5);
});

test("food order: totals, add more and cancel are understood", async () => {
  const contact = "+234 800 777 0002";
  const name = "Tunde Bakare";
  await send(contact, name, "I want to order food");
  await send(contact, name, "2 jollof rice and 1 chapman");
  const total = await send(contact, name, "what's the total?");
  expect(total.reply).toContain("₦20,500");
  const more = await send(contact, name, "add one more chapman");
  expect(more.reply).toContain("2× Chapman");
  const change = await send(contact, name, "change the jollof to 1");
  expect(change.reply).toContain("1× Smoked Jollof Rice");
  const cancelled = await send(contact, name, "cancel");
  expect(cancelled.reply).toContain("cancelled that order");
  const order = queryOne<any>(
    "SELECT COUNT(*) as c FROM orders o JOIN customers c ON c.id = o.customer_id WHERE c.phone = ?",
    contact,
  );
  expect(order.c).toBe(0);
});

test("Hausa: FAQ and full room booking are answered in Hausa", async () => {
  const contact = "+234 800 777 0010";
  const name = "Aisha Bello";
  const faq = await send(contact, name, "Kuna da wifi?");
  expect(faq.reply).toContain("Wi-Fi");
  expect(faq.reply).toContain("Kyauta");

  const r1 = await send(contact, name, "Sannu, ina son daki");
  expect(r1.reply).toContain("Yaushe");
  const r2 = await send(contact, name, "gobe");
  expect(r2.reply).toContain("Baƙi nawa");
  const r3 = await send(contact, name, "na dare 2");
  expect(r3.reply).toContain("dare 2");
  const r4 = await send(contact, name, "mutane 2");
  expect(r4.reply).toContain("Wanne kuke so");
  const r5 = await send(contact, name, "1");
  expect(r5.reply).toContain("An yi rijista");
  expect(r5.reply).toContain("Aisha Bello");

  const conv = queryOne<any>("SELECT agent_state FROM conversations WHERE contact = ? ORDER BY id DESC LIMIT 1", contact);
  const state = JSON.parse(conv.agent_state);
  expect(state.lang).toBe("ha");
  const resv = queryOne<any>(
    "SELECT r.* FROM reservations r JOIN customers c ON c.id = r.customer_id WHERE c.phone = ? AND r.status = 'confirmed' ORDER BY r.id DESC LIMIT 1",
    contact,
  );
  expect(resv).toBeTruthy();
  expect(resv.guests).toBe(2);
});

test("Igbo: complete room booking works end-to-end", async () => {
  const contact = "+234 800 777 0011";
  const name = "Ngozi Eze";
  const r1 = await send(contact, name, "Kedu! Achọrọ m ụlọ maka abalị abụọ, echi");
  expect(r1.reply).toContain("Ndị ọbịa ole");
  const r2 = await send(contact, name, "mmadụ abụọ");
  expect(r2.reply).toContain("Nke ole ka ị chọrọ");
  const r3 = await send(contact, name, "1");
  expect(r3.reply).toContain("Edebanyela");
  expect(r3.reply).toContain("Ngozi Eze");
  const resv = queryOne<any>(
    "SELECT r.* FROM reservations r JOIN customers c ON c.id = r.customer_id WHERE c.phone = ? AND r.status = 'confirmed' ORDER BY r.id DESC LIMIT 1",
    contact,
  );
  expect(resv).toBeTruthy();
  expect(resv.guests).toBe(2);
});

test("Yoruba: booking and food order work end-to-end", async () => {
  const contact = "+234 800 777 0012";
  const name = "Tunde Adeyemi";
  const r1 = await send(contact, name, "Ẹ káàbọ̀, mo fẹ́ yàrá fún orù méjì, ọ̀la");
  expect(r1.reply).toContain("Àlejò mélòó");
  const r2 = await send(contact, name, "àlejò méjì");
  expect(r2.reply).toContain("Èwo ni ẹ fẹ́");
  const r3 = await send(contact, name, "1");
  expect(r3.reply).toContain("A ti ṣe ìforúkọsílẹ̀");

  const contact2 = "+234 800 777 0013";
  const name2 = "Bisi Ogunleye";
  await send(contact2, name2, "Mo fẹ́ oúnjẹ");
  const f1 = await send(contact2, name2, "jollof meji ati chapman kan");
  expect(f1.reply).toContain("2× Smoked Jollof Rice");
  expect(f1.reply).toContain("1× Chapman");
  const f2 = await send(contact2, name2, "takeaway");
  expect(f2.reply).toContain("takeaway");
  const f3 = await send(contact2, name2, "bẹ́ẹ̀ ni");
  expect(f3.reply).toContain("A ti fọwọ́sí àṣẹ");
  const order = queryOne<any>(
    "SELECT o.id, o.total FROM orders o JOIN customers c ON c.id = o.customer_id WHERE c.phone = ? ORDER BY o.id DESC LIMIT 1",
    contact2,
  );
  expect(order.total).toBe(20500);
});

test("Local-language table booking and human handoff", async () => {
  const contact = "+234 800 777 0020";
  const name = "Musa Ibrahim";
  const t1 = await send(contact, name, "Ina son tebur don mutane 4 gobe da 7pm");
  expect(t1.reply).toContain("An tabbatar da tebur");
  const tr = queryOne<any>(
    "SELECT tr.* FROM table_reservations tr JOIN customers c ON c.id = tr.customer_id WHERE c.phone = ? ORDER BY tr.id DESC LIMIT 1",
    contact,
  );
  expect(tr).toBeTruthy();
  expect(tr.party_size).toBe(4);
  expect(tr.time).toBe("19:00");

  const contact2 = "+234 800 777 0021";
  const name2 = "Grace Eze";
  const h = await send(contact2, name2, "Ina son in yi magana da mutum");
  expect(h.handoff).toBe(true);
  expect(h.reply).toContain("haɗa ku");
  const conv = queryOne<any>("SELECT status FROM conversations WHERE contact = ? ORDER BY id DESC LIMIT 1", contact2);
  expect(conv.status).toBe("human");
});

test("Explicit language switch and help", async () => {
  const contact = "+234 800 777 0030";
  const name = "Ola Test";
  const h = await send(contact, name, "reply in yoruba");
  expect(h.reply).toContain("Yorùbá");
  const sw = await send(contact, name, "what can you do");
  expect(sw.reply).toContain("ṣe ìforúkọsílẹ̀");
  const back = await send(contact, name, "speak english");
  expect(back.reply).toContain("English");
});
