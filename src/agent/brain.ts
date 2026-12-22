import {
  findAvailableRooms,
  createReservation,
  getMenu,
  createOrder,
  checkTableAvailability,
  createTableReservation,
  lookupFaq,
  listRooms,
  listOrders,
} from "../tools";
import { addDays, formatMoney, nightsBetween, today } from "../util";
import { llmAvailable, llmText } from "./llm";
import { getBusinessProfile } from "../config";
import { canonicalize, detectLanguage, explicitLanguageRequest, localizeFaq, localizeReply, type Lang } from "./lang";

export interface BrainInput {
  text: string;
  state: Record<string, any>;
  history?: { sender: string; content: string }[];
  channel: "whatsapp" | "voice";
  customer?: { name?: string | null; phone?: string | null; customer_id?: number | null };
  onToolCall?: (name: string, args: any, result: any) => void;
}

export interface BrainResult {
  reply: string;
  state: Record<string, any>;
  handoff?: boolean;
  handoffReason?: string;
  toolCalls?: { name: string; args: any; result: any }[];
  outcome?: "booked" | "order" | "table_booked" | "info" | "transferred";
}

export function greeting(channel: "whatsapp" | "voice"): string {
  const biz = getBusinessProfile();
  if (channel === "voice") {
    const hr = new Date().getHours();
    const salutation = hr < 12 ? "Good morning" : hr < 17 ? "Good afternoon" : "Good evening";
    return `${salutation}, thank you for calling ${biz.name}. How can I help you today?`;
  }
  return `Hello! Welcome to ${biz.name} — I can book a room, take a food order, reserve a table, or answer any questions. How can I help?`;
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function cloneState(state: any): Record<string, any> {
  if (!state) return {};
  if (typeof state === "string") {
    try {
      const parsed = JSON.parse(state);
      return parsed && typeof parsed === "object" ? parsed : {};
    } catch {
      return {};
    }
  }
  try {
    const copy = JSON.parse(JSON.stringify(state));
    return copy && typeof copy === "object" && !Array.isArray(copy) ? copy : {};
  } catch {
    return {};
  }
}

function normPhone(p?: string | null): string {
  return String(p || "").replace(/[^\d]/g, "");
}

function escapeReg(s: string): string {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const MONTHS: Record<string, number> = {
  jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4,
  may: 5, jun: 6, june: 6, jul: 7, july: 7, aug: 8, august: 8, sep: 9, sept: 9,
  september: 9, oct: 10, october: 10, nov: 11, november: 11, dec: 12, december: 12,
};
const MONTH_RE =
  "(january|february|march|april|may|june|july|august|september|october|november|december|sept|jan|feb|mar|apr|jun|jul|aug|sep|oct|nov|dec)";
const WEEKDAY_RE =
  "(sunday|monday|tuesday|wednesday|thursday|friday|saturday|sun|mon|tue|tues|wed|thu|thur|thurs|fri|sat)";

function weekdayIndex(word: string): number {
  const w = word.toLowerCase();
  if (w.startsWith("sun")) return 0;
  if (w.startsWith("mon")) return 1;
  if (w.startsWith("tue")) return 2;
  if (w.startsWith("wed")) return 3;
  if (w.startsWith("thu")) return 4;
  if (w.startsWith("fri")) return 5;
  return 6;
}

function makeIso(y: number, m: number, d: number): string | null {
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  const dt = new Date(y, m - 1, d, 12, 0, 0);
  if (dt.getFullYear() !== y || dt.getMonth() !== m - 1 || dt.getDate() !== d) return null;
  return `${y}-${pad2(m)}-${pad2(d)}`;
}

function weekdayOf(iso: string): number {
  return new Date(iso + "T12:00:00").getDay();
}

function nextWeekday(fromIso: string, target: number, allowSame: boolean): string {
  const cur = weekdayOf(fromIso);
  let diff = (target - cur + 7) % 7;
  if (diff === 0 && !allowSame) diff = 7;
  return addDays(fromIso, diff);
}

function weekendRange(base: string): { checkIn: string; checkOut: string } {
  const day = weekdayOf(base);
  if (day === 5) return { checkIn: base, checkOut: addDays(base, 2) };
  if (day === 6) return { checkIn: base, checkOut: addDays(base, 1) };
  if (day === 0) return { checkIn: base, checkOut: addDays(base, 1) };
  const fri = nextWeekday(base, 5, true);
  return { checkIn: fri, checkOut: addDays(fri, 2) };
}

function dateInCurrentMonthOrNext(day: number): string | null {
  const now = new Date();
  let y = now.getFullYear();
  let m = now.getMonth() + 1;
  let iso = makeIso(y, m, day);
  if (!iso) return null;
  if (iso < today()) {
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
    iso = makeIso(y, m, day);
  }
  return iso;
}

function adjustYearIfPast(iso: string | null, yearExplicit: boolean): string | null {
  if (!iso) return null;
  if (yearExplicit) return iso;
  if (iso < today()) {
    const y = Number(iso.slice(0, 4)) + 1;
    return `${y}${iso.slice(4)}`;
  }
  return iso;
}

interface DateInfo {
  checkIn?: string;
  checkOut?: string;
  nights?: number;
  impliedCheckOut?: boolean;
}

function parseDateInfo(text: string): DateInfo {
  const t = String(text || "").toLowerCase();
  const base = today();
  let checkIn: string | undefined;
  let checkOut: string | undefined;
  let impliedCheckOut = false;

  if (/\bnext\s+weekend\b/.test(t)) {
    const w = weekendRange(base);
    checkIn = addDays(w.checkIn, 7);
    checkOut = addDays(w.checkOut, 7);
  } else if (/\b(this\s+weekend|the\s+weekend|weekend)\b/.test(t)) {
    const w = weekendRange(base);
    checkIn = w.checkIn;
    checkOut = w.checkOut;
  }

  if (!checkIn) {
    const wdRange = t.match(
      new RegExp("\\b" + WEEKDAY_RE + "\\s*(?:to|until|till|through|-|–|—)\\s*" + WEEKDAY_RE + "\\b", "i"),
    );
    if (wdRange) {
      const startDay = weekdayIndex(wdRange[1]);
      const endDay = weekdayIndex(wdRange[2]);
      checkIn = nextWeekday(base, startDay, true);
      let diff = (endDay - weekdayOf(checkIn) + 7) % 7;
      if (diff === 0) diff = 7;
      checkOut = addDays(checkIn, diff);
    }
  }

  if (!checkIn) {
    const isoAll = [...t.matchAll(/\b(\d{4})-(\d{1,2})-(\d{1,2})\b/g)]
      .map((m) => makeIso(Number(m[1]), Number(m[2]), Number(m[3])))
      .filter((x): x is string => Boolean(x));
    if (isoAll.length >= 2) {
      checkIn = isoAll[0];
      checkOut = isoAll[1];
    } else if (isoAll.length === 1) {
      checkIn = isoAll[0];
    }
  }

  if (!checkIn) {
    const re = new RegExp(
      "\\b" + MONTH_RE +
        "\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:\\s*,?\\s*(\\d{4}))?(?:\\s*(?:to|until|till|through|-|–|—)\\s*(?:" +
        MONTH_RE +
        "\\.?\\s*)?(\\d{1,2})(?:st|nd|rd|th)?(?:\\s*,?\\s*(\\d{4}))?)?",
      "i",
    );
    const m = t.match(re);
    if (m) {
      const yNow = Number(base.slice(0, 4));
      const m1 = MONTHS[m[1].toLowerCase()] ?? 1;
      const d1 = Number(m[2]);
      const y1 = m[3] ? Number(m[3]) : yNow;
      let ci = adjustYearIfPast(makeIso(y1, m1, d1), Boolean(m[3]));
      if (ci) {
        checkIn = ci;
        if (m[5]) {
          const m2 = m[4] ? MONTHS[m[4].toLowerCase()] ?? m1 : m1;
          const d2 = Number(m[5]);
          const y2 = m[6] ? Number(m[6]) : Number(ci.slice(0, 4));
          let co = adjustYearIfPast(makeIso(y2, m2, d2), Boolean(m[6]));
          if (co && co <= ci && !m[6]) {
            co = adjustYearIfPast(makeIso(y2 + 1, m2, d2), true);
          }
          if (co) checkOut = co;
        }
      }
    }
  }

  if (!checkIn) {
    const reC = new RegExp(
      "\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+" + MONTH_RE +
        "\\.?(?:\\s*,?\\s*(\\d{4}))?(?:\\s*(?:to|until|till|through|-|–|—)\\s*(\\d{1,2})(?:st|nd|rd|th)?\\s+" +
        MONTH_RE + "\\.?(?:\\s*,?\\s*(\\d{4}))?)?",
      "i",
    );
    const m = t.match(reC);
    if (m) {
      const yNow = Number(base.slice(0, 4));
      const d1 = Number(m[1]);
      const m1 = MONTHS[m[2].toLowerCase()] ?? 1;
      const y1 = m[3] ? Number(m[3]) : yNow;
      const ci = adjustYearIfPast(makeIso(y1, m1, d1), Boolean(m[3]));
      if (ci) {
        checkIn = ci;
        if (m[4]) {
          const d2 = Number(m[4]);
          const m2 = MONTHS[m[5].toLowerCase()] ?? m1;
          const y2 = m[6] ? Number(m[6]) : Number(ci.slice(0, 4));
          let co = adjustYearIfPast(makeIso(y2, m2, d2), Boolean(m[6]));
          if (co && co <= ci && !m[6]) co = adjustYearIfPast(makeIso(y2 + 1, m2, d2), true);
          if (co) checkOut = co;
        }
      }
    }
  }

  if (!checkIn) {
    const ordRange = t.match(
      /\b(\d{1,2})(?:st|nd|rd|th)\s*(?:to|until|till|through|-|–|—)\s*(\d{1,2})(?:st|nd|rd|th)\b/i,
    );
    if (ordRange) {
      const a = dateInCurrentMonthOrNext(Number(ordRange[1]));
      if (a) {
        checkIn = a;
        const y = Number(a.slice(0, 4));
        const mo = Number(a.slice(5, 7));
        const b = makeIso(y, mo, Number(ordRange[2]));
        if (b && b > a) checkOut = b;
        else if (b) {
          const nextMo = mo === 12 ? 1 : mo + 1;
          const nextY = mo === 12 ? y + 1 : y;
          checkOut = makeIso(nextY, nextMo, Number(ordRange[2])) ?? undefined;
        }
      }
    } else if (/\b\d{1,2}(?:st|nd|rd|th)\b/i.test(t)) {
      const single = t.match(/\b(\d{1,2})(?:st|nd|rd|th)\b/i);
      if (single) {
        const iso = dateInCurrentMonthOrNext(Number(single[1]));
        if (iso) checkIn = iso;
      }
    }
  }

  if (!checkIn) {
    if (/\bday after tomorrow\b/.test(t)) {
      checkIn = addDays(base, 2);
      checkOut = addDays(base, 3);
      impliedCheckOut = true;
    } else if (/\b(tonight|today)\b/.test(t)) {
      checkIn = base;
      checkOut = addDays(base, 1);
      impliedCheckOut = true;
    } else if (/\btomorrow\b/.test(t)) {
      checkIn = addDays(base, 1);
      checkOut = addDays(base, 2);
      impliedCheckOut = true;
    }
  }

  if (!checkIn) {
    const wd = t.match(new RegExp("\\b" + WEEKDAY_RE + "\\b", "i"));
    if (wd && !/\b(weekend|today|tomorrow|tonight)\b/.test(t)) {
      checkIn = nextWeekday(base, weekdayIndex(wd[1]), true);
    }
  }

  const nights = parseNights(t);
  if (checkIn && nights && (!checkOut || impliedCheckOut)) checkOut = addDays(checkIn, nights);

  return { checkIn, checkOut, nights, impliedCheckOut };
}

const WORD_NUM: Record<string, number> = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7,
  eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, a: 1, an: 1,
};
const NUM_WORD_RE = "one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|a|an";

function toNumberWordOrDigit(v: string | undefined): number | null {
  if (v == null) return null;
  const k = String(v).toLowerCase().trim();
  if (k in WORD_NUM) return WORD_NUM[k];
  const n = Number(k);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : null;
}

function parseNights(text: string): number | undefined {
  const m = String(text || "").match(new RegExp("\\b(?:for\\s+)?(\\d+|" + NUM_WORD_RE + ")\\s*-?\\s*(?:nights?|days?)\\b", "i"));
  if (!m) return undefined;
  const n = toNumberWordOrDigit(m[1]);
  if (n && n >= 1 && n <= 30) return n;
  return undefined;
}

function parseGuests(text: string): number | undefined {
  const t = String(text || "").toLowerCase();
  const explicit = t.match(new RegExp("\\b(\\d+|" + NUM_WORD_RE + ")\\s*(?:guest|guests|people|persons?|adults?|pax)\\b", "i"));
  if (explicit) {
    const n = toNumberWordOrDigit(explicit[1]);
    if (n && n >= 1 && n <= 50) return n;
  }
  const group = t.match(new RegExp("\\b(?:party of|group of|family of|table for|we are|we're|we have|reservation for)\\s+(\\d+|" + NUM_WORD_RE + ")\\b(?!\\s*nights?)", "i"));
  if (group) {
    const n = toNumberWordOrDigit(group[1]);
    if (n && n >= 1 && n <= 50) return n;
  }
  if (/\bjust me\b|\bonly me\b|\bsolo\b|\bmyself\b/.test(t)) return 1;
  if (/\bcouple\b|\bmy partner and i\b|\bme and my\b/.test(t)) return 2;
  const ofUs = t.match(new RegExp("\\b(\\d+|" + NUM_WORD_RE + ")\\s+of us\\b", "i"));
  if (ofUs) {
    const n = toNumberWordOrDigit(ofUs[1]);
    if (n && n >= 1 && n <= 50) return n;
  }
  const forN = t.match(new RegExp("\\bfor\\s+(\\d+|" + NUM_WORD_RE + ")\\b(?!\\s*(?:night|nights|hour|hours|min|mins|minutes|am|pm|o'clock))", "i"));
  if (forN) {
    const n = toNumberWordOrDigit(forN[1]);
    if (n && n >= 1 && n <= 50) return n;
  }
  return undefined;
}

function parseRoomType(text: string): string | null {
  const m = String(text || "").match(/\b(standard|deluxe|suite|family)\b/i);
  if (!m) return null;
  return m[1][0].toUpperCase() + m[1].slice(1).toLowerCase();
}

function parseTime(text: string): string | null {
  const t = String(text || "").toLowerCase();
  let m = t.match(/\b(\d{1,2})(?::(\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)\b/i);
  if (m) {
    let h = Number(m[1]);
    const min = Number(m[2] || 0);
    const ap = m[3].toLowerCase();
    if (min < 60 && h >= 1 && h <= 12) {
      if (ap.startsWith("p") && h < 12) h += 12;
      if (ap.startsWith("a") && h === 12) h = 0;
      return `${pad2(h)}:${pad2(min)}`;
    }
  }
  m = t.match(/\b([01]?\d|2[0-3]):([0-5]\d)\b/);
  if (m) {
    let h = Number(m[1]);
    const min = Number(m[2]);
    if (h >= 1 && h <= 11 && !/\b(breakfast|morning)\b/.test(t)) h += 12;
    return `${pad2(h)}:${pad2(min)}`;
  }
  m = t.match(/\b(?:at|around|by)\s+(\d{1,2})\s*(?:o'?clock)?\b(?!\s*(?:st|nd|rd|th|nights?|guests?|people))/);
  if (m) {
    const h = Number(m[1]);
    if (h >= 0 && h <= 23) {
      let hh = h;
      if (h >= 1 && h <= 11 && !/\b(breakfast|morning)\b/.test(t)) hh = h + 12;
      return `${pad2(hh)}:00`;
    }
  }
  return null;
}

const NAME_STOP = new Set([
  "book", "reserve", "reservation", "order", "please", "pls", "i", "i'd", "i'm", "im",
  "my", "want", "need", "would", "like", "for", "from", "to", "a", "an", "the", "room",
  "rooms", "table", "tonight", "tomorrow", "today", "at", "on", "this", "weekend", "yes",
  "yeah", "yep", "no", "nope", "and", "can", "could", "make", "change", "move", "it",
  "cancel", "time", "am", "pm", "takeaway", "take", "away", "dine", "dine-in", "pickup",
  "deliver", "delivery", "service", "ok", "okay", "sure", "actually", "instead", "for",
  "is", "are", "we", "you", "your", "there", "here", "just", "only",
]);

function extractName(text: string, allowPlain: boolean): string | null {
  const rawInput = String(text || "").trim();
  if (!rawInput) return null;
  let candidate: string | null = null;
  const explicit = rawInput.match(
    /(?:my\s+name\s+is|name\s+is|under(?:\s+the\s+name)?|this\s+is|it'?s|it\s+is|i\s+am|i'?m|im)\s+(.+)/i,
  );
  if (explicit) candidate = explicit[1];
  else if (allowPlain) candidate = rawInput;
  if (!candidate) return null;
  candidate = candidate.replace(/^["'“”]+|["'“”]+$/g, "").trim();
  const words = candidate.split(/\s+/);
  const kept: string[] = [];
  for (const w of words) {
    const clean = w.replace(/[^A-Za-zÀ-ÿ'’.-]/g, "");
    if (!clean) continue;
    const lower = clean.toLowerCase();
    if (NAME_STOP.has(lower)) {
      if (kept.length) break;
      continue;
    }
    kept.push(clean);
    if (kept.length >= 4) break;
  }
  if (!kept.length) return null;
  const name = kept.join(" ").replace(/[.,]+$/, "").trim();
  if (name.length < 2) return null;
  if (/^(yes|no|ok|okay|sure|thanks|thank you)$/i.test(name)) return null;
  return name;
}

function extractPlainName(text: string): string | null {
  const t = String(text || "").trim();
  if (!t || /\d/.test(t)) return null;
  const words = t.split(/\s+/);
  if (words.length < 2 || words.length > 4) return null;
  if (words.some((w) => !/^[A-Za-zÀ-ÿ'’-]+$/.test(w))) return null;
  const lower = t.toLowerCase();
  if (
    /\b(book|booking|room|rooms|table|food|menu|order|reserve|reservation|yes|no|okay|ok|sure|thanks|thank|you|deluxe|standard|suite|family|first|second|third|fourth|last|option|number|dine|takeaway|take|away|delivery|deliver|room service|check|checkout|today|tomorrow|tonight|weekend|guest|guests|night|nights|please|any|specific|different)\b/.test(
      lower,
    )
  ) {
    return null;
  }
  const cap = (w: string) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();
  return words.map((w) => cap(w.replace(/[’']s$/, ""))).join(" ").trim() || null;
}

function isKnownGuestName(name?: string | null): boolean {
  const n = String(name || "").trim();
  if (!n) return false;
  if (/^(guest|demo guest|whatsapp guest|new guest|unknown)$/i.test(n)) return false;
  return true;
}

// ---------------------------------------------------------------------------
// Menu / food parsing
// ---------------------------------------------------------------------------

function normText(s: string): string {
  return String(s || "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9'\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const ITEM_STOP = new Set([
  "a", "an", "the", "some", "and", "with", "of", "for", "on", "in", "to", "me", "my",
  "please", "pls", "order", "want", "like", "would", "id", "i", "get", "have", "take",
  "can", "could", "just", "also", "too", "one", "two", "three", "four", "five", "six",
  "seven", "eight", "nine", "ten", "is", "are", "what", "how", "much", "does", "do",
]);

const GENERIC_FOOD_WORDS = new Set([
  "menu", "food", "eat", "eating", "order", "something", "anything", "please", "pls",
  "to", "i", "i'd", "i'm", "im", "like", "would", "want", "see", "show", "me", "the",
  "whats", "what's", "what", "on", "available", "meals", "meal", "dishes", "dish",
  "lunch", "dinner", "breakfast", "hungry", "get", "have", "can", "could", "today",
  "tonight", "for", "a", "an", "some", "is", "there", "do", "you", "your", "kitchen",
  "restaurant", "option", "options", "list", "full", "view", "my", "need", "tell",
  "about", "in", "at", "here", "now", "right", "drink", "drinks", "beverage",
  "beverages", "foods", "am", "of", "and", "with",
]);

function stripOrderFiller(input: string): string {
  let t = String(input || "").trim();
  let prev = "";
  while (t !== prev) {
    prev = t;
    t = t.replace(/^(?:hi|hello|hey)[,\s!]+/i, "").trim();
    t = t.replace(/^(?:please|pls|kindly)[,\s]+/i, "").trim();
    t = t.replace(
      /^(?:i(?:'d| would)\s+(?:like|love|want)(?:\s+to)?|i\s+(?:want|need)(?:\s+to)?|can\s+i|could\s+i|may\s+i|can\s+you|could\s+you|would\s+you)\b[\s,]*/i,
      "",
    ).trim();
    t = t.replace(/^(?:order|get|have|take|add|grab|buy|give)\b[\s,]*/i, "").trim();
    t = t.replace(/^(?:me|us)\b[\s,]*/i, "").trim();
  }
  return t;
}

interface ParsedClause {
  qty: number;
  explicit: boolean;
  query: string;
}

function parseClauseQty(raw: string): ParsedClause | null {
  let t = stripOrderFiller(raw);
  t = t.replace(/[.!?]+$/g, "").trim();

  let qty: number | null = null;
  let explicit = false;
  let m = t.match(/^(.*?)\s*(?:x|×|\*)\s*(\d{1,2})$/i);
  if (m) {
    qty = Number(m[2]);
    explicit = true;
    t = m[1].trim();
  } else {
    m = t.match(/^(.*?)\s+(\d{1,2})$/);
    if (m && /[a-z]/i.test(m[1])) {
      qty = Number(m[2]);
      explicit = true;
      t = m[1].trim();
    }
  }
  if (qty == null) {
    m = t.match(/^(\d{1,2})\s*(?:x|×)?\s+(.+)$/i) || t.match(/^(\d{1,2})(?:x|×)\s*(.+)$/i);
    if (m) {
      qty = Number(m[1]);
      explicit = true;
      t = m[2].trim();
    }
  }
  if (qty == null) {
    m = t.match(new RegExp("^(one|two|three|four|five|six|seven|eight|nine|ten|a|an)\\s+(.+)$", "i"));
    if (m) {
      qty = WORD_NUM[m[1].toLowerCase()] ?? 1;
      explicit = true;
      t = m[2].trim();
    }
  }
  if (!t) return null;
  let prev = "";
  while (t !== prev) {
    prev = t;
    t = t
      .replace(/\s+(?:please|pls|thanks|thank\s+you|too|as\s+well|for\s+me|to\s+go|for\s+takeaway|for\s+pickup)\s*$/i, "")
      .trim();
  }
  t = t.replace(/^(?:a|an|the|some)\s+/i, "").trim();
  if (!t) return null;
  return { qty: Math.max(1, qty ?? 1), explicit, query: t };
}

function matchMenuItemClause(raw: string, items: any[]): { item: any; qty: number; explicit: boolean } | null {
  const parsed = parseClauseQty(raw);
  if (!parsed) return null;
  const qNorm = normText(parsed.query);
  const tokens = qNorm.split(" ").filter((w) => w && !ITEM_STOP.has(w));
  if (!tokens.length) return null;
  const qJoined = tokens.join(" ");

  let best: { item: any; score: number } | null = null;
  for (const item of items) {
    const iNorm = normText(item.name);
    const iTokens = iNorm.split(" ").filter(Boolean);
    let score = 0;
    for (const tok of new Set(tokens)) {
      let bestTok = 0;
      for (const it of iTokens) {
        if (it === tok) bestTok = Math.max(bestTok, 3);
        else if (it.length >= 3 && tok.length >= 3 && (it.startsWith(tok) || tok.startsWith(it))) {
          bestTok = Math.max(bestTok, 1.8);
        } else if (it.length >= 4 && tok.length >= 4 && (it.includes(tok) || tok.includes(it))) {
          bestTok = Math.max(bestTok, 1.2);
        }
      }
      score += bestTok;
    }
    if (score <= 0) continue;
    const iJoined = iTokens.filter((t) => !ITEM_STOP.has(t)).join(" ");
    if (qJoined && iJoined) {
      if (iJoined === qJoined) score += 12;
      else if (iJoined.includes(qJoined) || qJoined.includes(iJoined)) score += 4;
    }
    score -= Math.max(0, iJoined.split(" ").filter(Boolean).length - qJoined.split(" ").filter(Boolean).length) * 0.15;
    if (
      !best ||
      score > best.score + 1e-9 ||
      (Math.abs(score - best.score) < 1e-9 && Boolean(item.available) && !best.item.available)
    ) {
      best = { item, score };
    }
  }
  if (!best || best.score < 2.5) return null;
  return { item: best.item, qty: parsed.qty, explicit: parsed.explicit };
}

function splitClauses(text: string): string[] {
  return String(text || "")
    .split(/\s*(?:,|\+|;|\n|\band\b|\bplus\b|\bwith\b|\balso\b)\s*/i)
    .map((s) => s.trim())
    .filter(Boolean);
}

function parseOrderItems(text: string, items: any[]): { matched: { item: any; qty: number }[]; unmatched: string[] } {
  const clauses = splitClauses(text);
  const matched: { item: any; qty: number }[] = [];
  const unmatched: string[] = [];
  for (const clause of clauses) {
    const m = matchMenuItemClause(clause, items);
    if (!m) {
      const metaTokens = normText(stripOrderFiller(clause))
        .split(" ")
        .filter((w) => w && !ITEM_STOP.has(w) && !GENERIC_FOOD_WORDS.has(w));
      if (metaTokens.length) unmatched.push(clause.trim());
      continue;
    }
    const existing = matched.find((x) => x.item.id === m.item.id);
    if (existing) {
      if (m.explicit) existing.qty += m.qty;
    } else {
      matched.push({ item: m.item, qty: m.qty });
    }
  }
  return { matched, unmatched };
}

function itemsList(items: any[]): string {
  return items.map((i) => `${i.qty}× ${i.name}`).join(", ");
}

function flattenMenu(menu: any[]): any[] {
  const out: any[] = [];
  for (const c of menu || []) {
    for (const it of c?.items || []) out.push(it);
  }
  return out;
}

function buildMenuSummary(menu: any[], channel: "whatsapp" | "voice"): string {
  if (channel === "voice") {
    const popular: any[] = [];
    for (const cat of menu) {
      for (const it of cat.items || []) {
        if (it.available && String(it.tags || "").includes("popular")) popular.push(it);
      }
    }
    const pool = popular.length
      ? popular
      : menu.flatMap((c: any) => (c.items || []).filter((i: any) => i.available));
    const chosen = pool.slice(0, 5);
    if (!chosen.length) return "Our kitchen is updating the menu right now. What can I help you with?";
    return `We have ${chosen.map((i: any) => `${i.name} at ${formatMoney(i.price)}`).join(", ")} and more. What would you like to order?`;
  }
  const lines = ["Here's what's cooking at Palmcourt:"];
  for (const cat of menu) {
    const its = (cat.items || [])
      .slice(0, 4)
      .map((i: any) => `${i.name} ${formatMoney(i.price)}${i.available ? "" : " (sold out)"}`);
    if (its.length) lines.push(`${cat.name}: ${its.join(", ")}`);
  }
  lines.push("Just tell me what you'd like — for example, \"2 jollof rice and 1 Chapman\".");
  return lines.join("\n");
}

function quickSuggestions(menu: any[]): string {
  const picks: string[] = [];
  for (const cat of menu) {
    for (const it of cat.items || []) {
      if (it.available && picks.length < 3) picks.push(`${it.name} ${formatMoney(it.price)}`);
    }
  }
  return picks.length ? `Popular picks: ${picks.join(", ")}.` : "";
}

function parseFulfillment(text: string): { type?: "dine_in" | "takeaway" | "room_service"; room_number?: string } {
  const t = String(text || "").toLowerCase();
  const out: { type?: "dine_in" | "takeaway" | "room_service"; room_number?: string } = {};
  const roomNum = t.match(/\broom\s*(?:number\s*)?#?\s*(\d{1,4})\b/);
  if (
    /\b(room[ -]?service|to my room|in my room|deliver(?:ed|y)?\s+(?:it\s+)?to\s+(?:my\s+|room\s+)?|room delivery|bring it to)\b/i.test(t) ||
    (/\broom\b/.test(t) && roomNum && !/\b(book|reserve|stay)\b/.test(t))
  ) {
    out.type = "room_service";
    if (roomNum) out.room_number = roomNum[1];
  } else if (/\b(take[ -]?away|take[ -]?out|to go|pickup|pick[ -]?up|grab it)\b/i.test(t)) {
    out.type = "takeaway";
  } else if (/\b(dine[ -]?in|eat[ -]?in|sit[ -]?in|eat here|dine here|for here|eat in|in the restaurant|at the restaurant|on a table|here)\b/i.test(t)) {
    out.type = "dine_in";
  }
  if (out.type === "room_service" && !out.room_number) {
    const m = t.match(/\b(?:room|suite)\s*#?\s*(\d{1,4})\b/);
    if (m) out.room_number = m[1];
  }
  return out;
}

function fulfillmentLabel(f: any): string {
  if (f.order_type === "room_service") return `room service to Room ${f.room_number || ""}`.trim();
  if (f.order_type === "takeaway") return "takeaway";
  return "dine-in";
}

function isDoneAdding(text: string): boolean {
  return /\b(that'?s all|thats all|that'?s it|thats it|done|no more|nothing else|no thanks|no thank you|finished?|complete|that will be all)\b/i.test(text);
}

function isNegative(text: string): boolean {
  return /^\s*(no|nope|nah|cancel|stop|never ?mind|nevermind|forget it|don'?t|do not|not now)\b/i.test(text);
}

function isConfirmYes(text: string): boolean {
  if (isNegative(text)) return false;
  return /\b(yes|yeah|yep|yup|ok|okay|sure|confirm|confirmed|go ahead|book it|do it|proceed|sounds good|that works|please do|fine|correct|right)\b/i.test(text);
}

function isConfirmYesOrder(text: string): boolean {
  if (isNegative(text)) return false;
  return /\b(yes|yeah|yep|yup|ok|okay|sure|confirm|confirmed|go ahead|place (?:it|the order|my order)|order it|do it|proceed|that'?s (?:all|it)|that will be all|sounds good|looks good|correct|right|all good|perfect)\b/i.test(text);
}

function isGenericFoodRequest(text: string): boolean {
  const t = normText(stripOrderFiller(text));
  const tokens = t.split(" ").filter(Boolean);
  if (!tokens.length) return true;
  return tokens.every((tok) => GENERIC_FOOD_WORDS.has(tok));
}

// ---------------------------------------------------------------------------
// Intent detection
// ---------------------------------------------------------------------------

function detectHandoff(text: string): boolean {
  const t = String(text || "").toLowerCase();
  if (/\b(human|real person|live agent|agent|representative|operator|manager|supervisor|complaint|complain|refund|emergency)\b/.test(t)) {
    return true;
  }
  if (
    /\b(speak|talk|connect me|transfer me|put me through|get me)\b/.test(t) &&
    /\b(someone|somebody|person|human|agent|manager|staff|team|supervisor|representative|operator)\b/.test(t)
  ) {
    return true;
  }
  if (/\b(connect|transfer)\s+me\b/.test(t)) return true;
  return false;
}

function handoffReasonFor(text: string): string {
  const t = String(text || "").toLowerCase();
  if (/\bemergency\b|\burgent\b/.test(t)) return "Urgent request — guest needs immediate help";
  if (/\brefund\b/.test(t)) return "Refund request from guest";
  if (/\bcomplaint\b|\bcomplain\b/.test(t)) return "Guest raised a complaint";
  if (/\bmanager\b|\bsupervisor\b/.test(t)) return "Guest asked for a manager";
  return "Guest asked to speak with a human";
}

function isOrderStatusQuery(text: string): boolean {
  return /\b(where('?s| is) my (order|food)|order status|status of (?:my )?order|track (?:my )?order|is my order (?:ready|on its way)|my order (?:status|ready)|check (?:my |the )?order|order update)\b/i.test(
    String(text || ""),
  );
}

function isPriceQuestion(text: string): boolean {
  return /\b(how much|what(?:'s| is) the (?:price|cost|rate)|price of|cost of|price list|rates?|how many naira|what do(?:es)? .* cost)\b/i.test(
    String(text || ""),
  );
}

function isTableRequest(t: string): boolean {
  if (/\b(book|reserve|make|need|want|get|have|hold)\b[^.?]*\btable\b/.test(t)) return true;
  if (/\btable\s+(reservation|booking)\b/.test(t)) return true;
  if (/\btable\s+for\s+\w+/.test(t) && !/\b(room|rooms|hotel)\b/.test(t)) return true;
  if (/\b(dinner|lunch|brunch|breakfast)\s+(reservation|booking)\b/.test(t)) return true;
  if (
    /\b(dinner|lunch|brunch|breakfast)\s+for\s+\w+/.test(t) &&
    (parseTime(t) ||
      /\b(today|tonight|tomorrow|weekend|monday|tuesday|wednesday|thursday|friday|saturday|sunday|\d{1,2}(?:st|nd|rd|th)|january|february|march|april|may|june|july|august|september|october|november|december|dec|jan|feb|mar|apr|jun|jul|aug|sep|oct|nov)\b/.test(
        t,
      ))
  ) {
    return true;
  }
  return false;
}

function isHotelRequest(t: string): boolean {
  if (/\broom[ -]?service\b/.test(t) && !/\b(book|reserve|stay)\b/.test(t)) return false;
  if (
    /\b(book|reserve|reservation|stay)\b/.test(t) &&
    /\b(room|rooms|suite|suites|stay|hotel|night|nights)\b/.test(t)
  ) {
    return true;
  }
  if (/\b(do you have|is there|are there|have you got|got any|any)\b[^?]*\b(room|rooms|suite|suites)\b/.test(t)) {
    return true;
  }
  if (
    /\b(room|rooms|suite|suites)\b[^?]*\b(tonight|tomorrow|weekend|available|availability|vacant|for\s+\w+|from\s+\w+)\b/.test(
      t,
    )
  ) {
    return true;
  }
  if (
    /\b(need|want|looking for|get|like)\b\s+(?:a|an|the)?\s*(?:(?:standard|deluxe|family|double|single)\s+)?(?:room|suite)\b/.test(
      t,
    )
  ) {
    return true;
  }
  if (/\b(hotel|accommodation|lodging)\b.*\b(book|reserve|availability|room)\b/.test(t)) return true;
  if (/\b(room|suite)\s+(availability|booking|reservation)\b/.test(t)) return true;
  if (/\b(place to stay|somewhere to stay|spend the night|overnight|a bed for|need a bed)\b/.test(t)) return true;
  return false;
}

function isFoodRequest(t: string): boolean {
  if (/\b(menu|food|eat|eating|hungry|starving|starved|something to eat|something to drink|order food|place (?:an?|my) order|food order|drinks?|what can i eat|takeaway|take[\s-]?away|pickup|pick[\s-]?up|room service|to go|delivery)\b/.test(t)) {
    return true;
  }
  if (/\b(i(?:'d| would)? like to order|i want to order|can i order|order (?:some|a|an|\d))\b/.test(t)) return true;
  return false;
}

function looksLikeFoodWords(text: string): boolean {
  return /\b(jollof|rice|chapman|zobo|suya|yam|egusi|pounded|plantain|tilapia|prawns|chicken|breakfast|puff|pancake|akara|juice|water|cake|ice cream|pepper soup|small chops|ofada|coconut|menu|dish|food|drink)\b/i.test(
    String(text || ""),
  );
}

function detectFlowIntent(text: string): "hotel" | "table" | "food" | null {
  const t = String(text || "").toLowerCase();
  if (isPriceQuestion(text) && !isOrderStatusQuery(text)) return null;
  if (isTableRequest(t)) return "table";
  if (isHotelRequest(t)) return "hotel";
  if (isFoodRequest(t)) return "food";
  return null;
}

function isGreetingOnly(text: string): boolean {
  return /^\s*(hi|hello|hey|hiya|good\s+(?:morning|afternoon|evening)|morning|afternoon|evening)(?:\s+there)?[\s!.,]*$/i.test(
    String(text || ""),
  );
}

function isMenuRequest(text: string): boolean {
  return /\b(menu|what'?s on the menu|whats on the menu|what do you have(?: to eat| to drink)?|what'?s cooking|whats cooking|show me the menu|show me food|what food do you have|what can i eat|what else do you have|what else is available|what drinks)\b/i.test(
    String(text || ""),
  );
}

function roomOption(r: any): any {
  return { room_id: r.id, number: r.number, type: r.type, rate: Number(r.rate), capacity: Number(r.capacity) };
}

function formatOptions(options: any[], checkIn: string, checkOut: string, channel: "whatsapp" | "voice"): string {
  const nights = nightsBetween(checkIn, checkOut);
  if (channel === "voice") {
    const parts = options.map((o) => `${o.type} Room ${o.number} at ${formatMoney(o.rate)} a night`);
    if (parts.length === 1) return `I have ${parts[0]} for those nights. Would you like me to book it?`;
    return `I have ${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}. Which one would you like?`;
  }
  const lines = [`Here's what's available for ${checkIn} to ${checkOut} (${nights} night${nights === 1 ? "" : "s"}):`];
  options.forEach((o, i) => {
    lines.push(
      `${i + 1}. ${o.type} Room ${o.number} — ${formatMoney(o.rate)}/night, ${formatMoney(o.rate * nights)} total`,
    );
  });
  lines.push("Which one would you like? Reply with a number or room number.");
  return lines.join("\n");
}

function parseRoomSelection(text: string, options: any[]): any | null {
  if (!Array.isArray(options) || !options.length) return null;
  const t = String(text || "").toLowerCase();
  if (options.length === 1 && isConfirmYes(text)) return options[0];

  for (const o of options) {
    if (new RegExp("\\b" + escapeReg(String(o.number)) + "\\b", "i").test(t)) return o;
  }
  const optNum = t.match(/\b(?:option|number|no\.?|room)\s*#?\s*(\d{1,3})\b/i);
  if (optNum) {
    const n = Number(optNum[1]);
    if (n >= 1 && n <= options.length) return options[n - 1];
    const byNum = options.find((o) => String(o.number) === String(optNum[1]));
    if (byNum) return byNum;
  }
  const idxWords: [RegExp, number][] = [
    [/\bfirst\b|\b1st\b/, 0],
    [/\bsecond\b|\b2nd\b/, 1],
    [/\bthird\b|\b3rd\b/, 2],
    [/\bfourth\b|\b4th\b/, 3],
    [/\blast\b/, options.length - 1],
  ];
  for (const [re, idx] of idxWords) {
    if (re.test(t) && options[idx]) return options[idx];
  }
  if (/\b(cheapest|lowest|budget|basic|least expensive)\b/i.test(t)) {
    return [...options].sort((a, b) => a.rate - b.rate)[0];
  }
  if (/\b(any|whatever|doesn'?t matter|don'?t care|surprise me|any room|any one)\b/i.test(t)) {
    return options[0];
  }
  const typeM = t.match(/\b(standard|deluxe|suite|family)\b/i);
  if (typeM) {
    const matches = options.filter((o) => String(o.type).toLowerCase() === typeM[1].toLowerCase());
    if (matches.length) return matches[0];
  }
  const bareDigit = t.match(/\b([1-9])\b/);
  if (bareDigit) {
    const n = Number(bareDigit[1]);
    if (n >= 1 && n <= options.length) return options[n - 1];
  }
  const bareWord = t.match(/\b(one|two|three)\b/);
  if (bareWord) {
    const map: Record<string, number> = { one: 0, two: 1, three: 2 };
    const idx = map[bareWord[1]];
    if (options[idx]) return options[idx];
  }
  return null;
}

// ---------------------------------------------------------------------------
// Main responder
// ---------------------------------------------------------------------------

export async function respond(input: BrainInput): Promise<BrainResult> {
  const channel: "whatsapp" | "voice" = input.channel === "voice" ? "voice" : "whatsapp";
  const rawText = String(input.text ?? "").trim();
  const state: Record<string, any> = cloneState(input.state);
  const prevLang = typeof state.lang === "string" ? (state.lang as Lang) : undefined;
  const explicitLangReq = explicitLanguageRequest(rawText);
  let lang: Lang;
  if (explicitLangReq) {
    lang = explicitLangReq;
    state.langPinned = true;
  } else if (state.langPinned && prevLang) {
    lang = prevLang;
  } else {
    lang = detectLanguage(rawText, prevLang);
  }
  state.lang = lang;
  const text = rawText ? canonicalize(rawText, lang) : "";
  const phone: string | null = input.customer?.phone || state.phone || null;
  if (phone) state.phone = phone;
  const knownName: string | null = isKnownGuestName(input.customer?.name)
    ? String(input.customer?.name).trim()
    : null;

  const toolCalls: { name: string; args: any; result: any }[] = [];
  const recordTool = (name: string, args: any, result: any) => {
    toolCalls.push({ name, args, result });
    try {
      input.onToolCall?.(name, args, result);
    } catch {
      // callback failures must never break the conversation
    }
  };

  type ToolOutcome<T> = { ok: true; value: T } | { ok: false; error: string };
  const tryTool = <T>(name: string, args: any, fn: () => T): ToolOutcome<T> => {
    try {
      const value = fn();
      recordTool(name, args, value);
      return { ok: true, value };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      recordTool(name, args, { error: message });
      return { ok: false, error: message };
    }
  };

  let menuCache: any[] | null = null;
  const menu = (): any[] => {
    if (!menuCache) {
      const r = tryTool("getMenu", {}, () => getMenu());
      menuCache = r.ok && Array.isArray(r.value) ? (r.value as any[]) : [];
    }
    return menuCache;
  };

  const finish = (reply: string, outcome: BrainResult["outcome"], extra: Partial<BrainResult> = {}): BrainResult => {
    return { reply: localizeReply(reply, lang, channel), state, toolCalls, outcome, ...extra };
  };

  if (!text) {
    return finish(channel === "voice" ? greeting("voice") : greeting("whatsapp"), "info");
  }

  // ---- Pure language-switch requests ("speak yoruba", "in igbo please") ----
  if (explicitLangReq) {
    const remainder = rawText
      .toLowerCase()
      .replace(/\b(hausa|igbo|yoruba|pidgin|english)\b/g, " ")
      .replace(/\b(speak|talk|reply|answer|write|chat|continue|switch|use|in|to|please|me|my|i|want|you|can|could|just|only|language|from|now|on)\b/g, " ")
      .replace(/[^a-z ]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    if (remainder.length <= 2) {
      const ack: Record<string, string> = {
        en: "Okay — I'll continue in English. How can I help?",
        ha: "To — zan ci gaba da Hausa. Yaya zan taimake ku?",
        ig: "Ọ dị mma — m ga-eji Igbo gaa n'ihu. Kedu ka m ga-enyere gị aka?",
        yo: "Ó dára — màá máa bá a lọ ní Yorùbá. Báwo ni mo lè ràn yín lọ́wọ́?",
        pcm: "No wahala — I go continue in Pidgin. Wetin I fit do for you?",
      };
      return finish(ack[explicitLangReq] || ack.en, "info");
    }
  }

  // ---- Human handoff (always wins) ----
  if (detectHandoff(text)) {
    const reason = handoffReasonFor(text);
    state.handoffReason = reason;
    state.lastOutcome = "transferred";
    return finish(
      "I'm connecting you with a member of our team now — someone will reply here shortly.",
      "transferred",
      { handoff: true, handoffReason: reason },
    );
  }

  // ---- Order status ----
  if (isOrderStatusQuery(text)) {
    let order: any = null;
    const codeMatch = text.match(/\b(?:ORD|RSV|TR)-[A-Z0-9]{4}\b/i);
    const phoneNorm = normPhone(phone);
    const custId = input.customer?.customer_id ?? null;

    const findInList = (list: any[]) => {
      if (!Array.isArray(list)) return null;
      if (codeMatch) {
        const byCode = list.find((o) => String(o.code || "").toLowerCase() === codeMatch[0].toLowerCase());
        if (byCode) return byCode;
      }
      if (state.lastOrder?.code) {
        const byLast = list.find((o) => String(o.code || "") === String(state.lastOrder.code));
        if (byLast) return byLast;
      }
      const byCust = list.find((o) => {
        if (custId != null && o.customer_id === custId) return true;
        if (phoneNorm && o.customer_phone && normPhone(o.customer_phone) === phoneNorm) return true;
        return false;
      });
      return byCust || null;
    };

    const listRes = tryTool("listOrders", { limit: 100 }, () => listOrders({ limit: 100 }));
    if (listRes.ok) order = findInList(listRes.value as any[]);
    if (!order && (phoneNorm || custId != null || codeMatch)) {
      const qRes = tryTool("listOrders", { q: codeMatch?.[0] || phone || "", limit: 50 }, () =>
        listOrders({ q: codeMatch?.[0] || phone || "", limit: 50 }),
      );
      if (qRes.ok) order = findInList(qRes.value as any[]);
    }

    if (!order) {
      return finish(
        "I couldn't find a recent order for you. If you have an order code (like ORD-XXXX), share it and I'll check right away.",
        "info",
      );
    }
    const status = String(order.status || "new");
    const statusLine =
      status === "new"
        ? "just received and being confirmed"
        : status === "preparing"
          ? "being prepared in the kitchen"
          : status === "ready"
            ? "ready for pickup/service"
            : status === "served"
              ? "served"
              : status === "cancelled"
                ? "cancelled"
                : status;
    const itemsText =
      Array.isArray(order.items) && order.items.length ? ` — ${itemsList(order.items)}` : "";
    return finish(
      `Order ${order.code}${itemsText} is ${statusLine}. Total: ${formatMoney(Number(order.total || 0))}.`,
      "info",
    );
  }

  const priceQuestion = isPriceQuestion(text);
  let intent: "hotel" | "table" | "food" | null = priceQuestion ? null : detectFlowIntent(text);

  // Direct food order without a trigger word, e.g. "2 jollof rice and 1 chapman"
  if (!intent && !state.flow && !priceQuestion && looksLikeFoodWords(text)) {
    const probe = parseOrderItems(text, flattenMenu(menu()));
    if (probe.matched.length > 0) intent = "food";
  }

  // If an existing flow receives a clearly different intent, switch flows.
  if (state.flow && typeof state.flow === "object" && intent && intent !== state.flow.type) {
    delete state.flow;
  }

  const startFlow = (type: "hotel" | "table" | "food"): any => {
    if (type === "food") {
      state.flow = { type: "food", stage: "items", items: [] };
    } else if (type === "table") {
      state.flow = { type: "table", stage: "details" };
    } else {
      state.flow = { type: "hotel", stage: "details" };
    }
    return state.flow;
  };

  if (!state.flow && intent) {
    startFlow(intent);
  }

  // -------------------------------------------------------------------------
  // Hotel booking flow helpers
  // -------------------------------------------------------------------------
  const hotelOptionText = (options: any[], f: any) =>
    formatOptions(options, f.check_in, f.check_out, channel);

  const bookHotel = (f: any): BrainResult => {
    const name = f.name || knownName;
    if (!name) {
      f.stage = "name";
      return finish("What name should I put the booking under?", "info");
    }
    if (!f.room_id) {
      f.stage = "details";
      return advanceHotel(f);
    }
    const args: any = {
      room_id: Number(f.room_id),
      guest_name: name,
      phone: phone || undefined,
      check_in: f.check_in,
      check_out: f.check_out,
      guests: Number(f.guests || 1),
      source: channel,
    };
    if (f.notes) args.notes = f.notes;
    const r = tryTool("createReservation", args, () => createReservation(args));
    if (!r.ok) {
      f.stage = "select";
      delete f.selected;
      delete f.room_id;
      delete f.room_number;
      delete f.option_type;
      delete f.option_rate;
      const msg = r.error || "something went wrong";
      return finish(
        `Sorry, I couldn't complete that booking: ${msg}. Would you like to pick another room or try different dates?`,
        "info",
      );
    }
    const res: any = r.value;
    const nights = nightsBetween(f.check_in, f.check_out);
    const total = Number(res?.total ?? Number(f.option_rate || 0) * nights);
    const roomNumber = res?.room_number || f.room_number;
    const roomType = res?.room_type || f.option_type || "";
    const code = res?.code;
    state.lastBooking = {
      code,
      room: roomNumber,
      check_in: f.check_in,
      check_out: f.check_out,
      total,
    };
    state.lastGuestName = name;
    state.lastGuests = Number(f.guests || 1);
    state.lastOutcome = "booked";
    delete state.flow;
    const reply =
      channel === "voice"
        ? `You're all set — reference ${code}, ${roomType ? roomType + " " : ""}Room ${roomNumber} from ${f.check_in} to ${f.check_out}, total ${formatMoney(total)}. I'll send your confirmation by WhatsApp shortly.`
        : `Booked! ${code} — ${roomType ? roomType + " " : ""}Room ${roomNumber} for ${name}, ${f.check_in} to ${f.check_out} (${nights} night${nights === 1 ? "" : "s"}, ${Number(f.guests)} guest${Number(f.guests) === 1 ? "" : "s"}). Total: ${formatMoney(total)}. We look forward to welcoming you to Palmcourt.`;
    return finish(reply, "booked");
  };

  const advanceHotel = (f: any): BrainResult => {
    if (f.check_in && f.check_out && f.check_out <= f.check_in) {
      delete f.check_out;
      return finish("Check-out needs to be after check-in. How many nights would you like to stay?", "info");
    }
    if (!f.check_in) {
      return finish("When would you like to check in?", "info");
    }
    if (!f.check_out) {
      if (f.nights) f.check_out = addDays(f.check_in, Number(f.nights));
      else return finish("How many nights would you like to stay?", "info");
    }
    if (f.check_out <= f.check_in) {
      delete f.check_out;
      return finish("Check-out needs to be after check-in. How many nights would you like to stay?", "info");
    }
    if (!f.guests) {
      const bits: string[] = [];
      if (f.room_type) bits.push(String(f.room_type).charAt(0).toUpperCase() + String(f.room_type).slice(1));
      if (f.check_in && f.check_out) {
        const n = nightsBetween(f.check_in, f.check_out);
        bits.push(`${f.check_in} → ${f.check_out} (${n} night${n === 1 ? "" : "s"})`);
      }
      const ack = bits.length ? `${bits.join(" · ")}. ` : "";
      return finish(`${ack}How many guests will be staying?`, "info");
    }

    const nights = nightsBetween(f.check_in, f.check_out);
    const args = { check_in: f.check_in, check_out: f.check_out, guests: Number(f.guests) };
    const r = tryTool("findAvailableRooms", args, () =>
      findAvailableRooms(args.check_in, args.check_out, args.guests),
    );
    if (!r.ok) {
      return finish(
        `Sorry, I couldn't check availability right now: ${r.error}. Could you try again in a moment?`,
        "info",
      );
    }
    const all = Array.isArray(r.value) ? (r.value as any[]) : [];
    let options = all;
    if (f.room_type) {
      const byType = all.filter((rm) => String(rm.type).toLowerCase() === String(f.room_type).toLowerCase());
      if (byType.length > 0) options = byType;
    }

    if (options.length === 0) {
      if (f.room_type && all.length > 0) {
        f.options = all.slice(0, 3).map(roomOption);
        f.stage = "select";
        const msg = `I don't have a ${f.room_type} available for ${f.check_in} to ${f.check_out}, but here's what I can offer:\n${hotelOptionText(f.options, f)}`;
        return finish(msg, "info");
      }
      let alt: { check_in: string; check_out: string } | null = null;
      for (let i = 1; i <= 7; i++) {
        const ci = addDays(f.check_in, i);
        const co = addDays(ci, nights);
        const aArgs = { check_in: ci, check_out: co, guests: Number(f.guests) };
        const ar = tryTool("findAvailableRooms", aArgs, () => findAvailableRooms(ci, co, Number(f.guests)));
        if (ar.ok && Array.isArray(ar.value) && ar.value.length > 0) {
          const list = ar.value as any[];
          const pool = f.room_type
            ? list.filter((rm) => String(rm.type).toLowerCase() === String(f.room_type).toLowerCase())
            : list;
          if (pool.length > 0) {
            alt = { check_in: ci, check_out: co };
            break;
          }
        }
      }
      let msg = f.room_type
        ? `Sorry, no ${f.room_type} rooms are available for ${f.check_in} to ${f.check_out}.`
        : `Sorry, we're fully booked for ${f.check_in} to ${f.check_out}.`;
      if (alt) {
        f.altDates = alt;
        msg += ` The next availability I see is ${alt.check_in} to ${alt.check_out} — would you like those dates instead?`;
      } else {
        msg += " Would you like to try different dates or a different room type?";
      }
      f.stage = "details";
      delete f.options;
      return finish(msg, "info");
    }

    f.options = options.slice(0, 3).map(roomOption);
    f.stage = "select";
    return finish(hotelOptionText(f.options, f), "info");
  };

  const applyHotelSlots = (f: any, t: string): boolean => {
    let changed = false;
    const d = parseDateInfo(t);
    if (d.checkIn || d.checkOut) {
      if (d.checkIn && d.checkOut) {
        f.check_in = d.checkIn;
        if (f.nights && d.impliedCheckOut) {
          f.check_out = addDays(d.checkIn, Number(f.nights));
        } else {
          f.check_out = d.checkOut;
        }
        if (d.nights) f.nights = d.nights;
        changed = true;
      } else if (d.checkIn) {
        if (f.check_in && !f.check_out && d.checkIn > f.check_in) {
          f.check_out = d.checkIn;
          changed = true;
        } else {
          if (f.check_in !== d.checkIn) {
            f.check_in = d.checkIn;
            changed = true;
          }
          if (f.nights && f.check_in) {
            f.check_out = addDays(f.check_in, Number(f.nights));
          } else if (f.check_out && f.check_out <= f.check_in) {
            delete f.check_out;
          }
        }
      }
      if (d.nights) {
        if (f.nights !== d.nights) {
          f.nights = d.nights;
          changed = true;
        }
        if (f.check_in && !d.checkOut) {
          const co = addDays(f.check_in, Number(d.nights));
          if (f.check_out !== co) {
            f.check_out = co;
            changed = true;
          }
        }
      }
    } else if (d.nights) {
      f.nights = d.nights;
      changed = true;
      if (f.check_in) f.check_out = addDays(f.check_in, Number(d.nights));
    }

    if (!d.checkIn && !d.checkOut && !d.nights) {
      const bare = t.trim().toLowerCase();
      if (/^(\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten)$/.test(bare)) {
        const n = toNumberWordOrDigit(bare);
        if (n && n >= 1 && n <= 30) {
          if (f.check_in && !f.check_out) {
            f.nights = n;
            f.check_out = addDays(f.check_in, n);
            changed = true;
          } else if (!f.guests) {
            f.guests = n;
            changed = true;
          }
        }
      }
    }

    const guests = parseGuests(t);
    if (guests != null && f.guests !== guests) {
      f.guests = guests;
      changed = true;
    }
    const rt = parseRoomType(t);
    if (rt && f.room_type !== rt) {
      f.room_type = rt;
      changed = true;
    } else if (/\b(any\s+(?:room|type)|no\s+preference|whatever|cheapest)\b/i.test(t)) {
      if (f.room_type) {
        delete f.room_type;
        changed = true;
      }
    }
    const nm = extractName(t, false);
    if (nm && !f.name) f.name = nm;
    return changed;
  };

  const handleHotel = (f: any, t: string): BrainResult => {
    if (f.stage === "select" && Array.isArray(f.options) && f.options.length) {
      if (
        f.altDates &&
        isConfirmYes(t) &&
        !/^\s*\d+\s*$/.test(t) &&
        !/\b(first|second|third|option)\b/i.test(t)
      ) {
        f.check_in = f.altDates.check_in;
        f.check_out = f.altDates.check_out;
        delete f.altDates;
        delete f.options;
        delete f.altKey;
        f.stage = "details";
        delete f.selected;
        applyHotelSlots(f, t);
        return advanceHotel(f);
      }
      const selection = parseRoomSelection(t, f.options);
      if (selection) {
        const nmInline = extractName(t, false);
        if (nmInline && !f.name) f.name = nmInline;
        f.selected = selection;
        f.room_id = selection.room_id;
        f.room_number = selection.number;
        f.option_type = selection.type;
        f.option_rate = selection.rate;
        f.stage = "name";
        const nm = f.name || knownName;
        if (nm) {
          f.name = nm;
          return bookHotel(f);
        }
        return finish(
          channel === "voice"
            ? "Great choice. What name should I put the booking under?"
            : `Great choice — ${selection.type} Room ${selection.number}. What name should I put the booking under?`,
          "info",
        );
      }
      const before = JSON.stringify([f.check_in, f.check_out, f.guests, f.room_type]);
      const changed = applyHotelSlots(f, t);
      const after = JSON.stringify([f.check_in, f.check_out, f.guests, f.room_type]);
      if (changed && before !== after) {
        delete f.options;
        delete f.altDates;
        f.stage = "details";
        return advanceHotel(f);
      }
      if (f.altDates && isConfirmYes(t)) {
        f.check_in = f.altDates.check_in;
        f.check_out = f.altDates.check_out;
        delete f.altDates;
        delete f.options;
        f.stage = "details";
        delete f.selected;
        return advanceHotel(f);
      }
      const plainName = !f.name ? extractPlainName(rawText) || extractPlainName(t) : null;
      if (plainName) {
        f.name = plainName;
        const ack = channel === "voice" ? `Thanks, ${plainName}. ` : `Thanks, ${plainName} — noted. `;
        return finish(ack + hotelOptionText(f.options, f), "info");
      }
      return finish(hotelOptionText(f.options, f), "info");
    }

    if (f.stage === "name") {
      const nm = extractName(rawText, true) || extractName(t, true);
      if (nm) {
        f.name = nm;
        return bookHotel(f);
      }
      const changed = applyHotelSlots(f, t);
      if (changed) {
        f.stage = "details";
        delete f.room_id;
        delete f.selected;
        return advanceHotel(f);
      }
      return finish("Sorry, what name should I put the booking under?", "info");
    }

    applyHotelSlots(f, t);
    return advanceHotel(f);
  };

  // -------------------------------------------------------------------------
  // Food ordering flow helpers
  // -------------------------------------------------------------------------
  const foodSummary = (f: any): string => {
    const total = f.items.reduce((s: number, i: any) => s + Number(i.price) * Number(i.qty), 0);
    return `${itemsList(f.items)} — total ${formatMoney(total)}`;
  };

  const askFoodFulfillment = (f: any, prefix = ""): BrainResult => {
    const summary = f.items.length ? `${foodSummary(f)}. ` : "";
    const p = prefix ? `${prefix.trim()} ` : "";
    return finish(`${p}${summary}Would you like that for dine-in, takeaway, or room service?`, "info");
  };

  const askFoodConfirmOrName = (f: any, prefix = ""): BrainResult => {
    const name = f.name || knownName;
    const p = prefix ? `${prefix.trim()} ` : "";
    if (f.order_type === "room_service" && !f.room_number) {
      f.stage = "room_number";
      return finish(`${p}Which room should we deliver to?`, "info");
    }
    if (!name) {
      f.stage = "name";
      return finish(
        `${p}${f.items.length ? foodSummary(f) + ". " : ""}What name should I put the order under?`,
        "info",
      );
    }
    f.name = name;
    f.stage = "confirm";
    return finish(`${p}${foodSummary(f)} (${fulfillmentLabel(f)}). Shall I place the order?`, "info");
  };

  const placeFoodOrder = (f: any): BrainResult => {
    const name = f.name || knownName || "Guest";
    const type = f.order_type || "dine_in";
    const roomNumber = type === "room_service" ? f.room_number : undefined;
    const args: any = {
      customer: { name, phone: phone || undefined },
      type,
      room_number: roomNumber,
      items: f.items.map((i: any) => ({ item_id: i.item_id, qty: Number(i.qty) })),
      source: channel,
    };
    if (f.notes) args.notes = f.notes;
    const r = tryTool("createOrder", args, () => createOrder(args));
    if (!r.ok) {
      return finish(
        `Sorry, I couldn't place that order: ${r.error || "something went wrong"}. Would you like to adjust it?`,
        "info",
      );
    }
    const order: any = r.value;
    const prep = Math.max(15, ...f.items.map((i: any) => Number(i.prep_minutes || 15)));
    const orderItemsSummary = f.items.map((i: any) => `${i.qty}× ${i.name}`).join(", ");
    state.lastOrder = { code: order.code, total: Number(order.total) };
    state.lastOrderSummary = orderItemsSummary;
    state.lastGuestName = name;
    state.lastOutcome = "order";
    delete state.flow;
    let where = ` It'll be ready in about ${prep} minutes.`;
    if (type === "room_service") where = ` We'll deliver it to Room ${roomNumber} in about ${prep} minutes.`;
    else if (type === "takeaway") where = ` It'll be ready for pickup in about ${prep} minutes.`;
    const reply =
      channel === "voice"
        ? `Order confirmed — ${order.code} for ${formatMoney(Number(order.total))}, ready in about ${prep} minutes.`
        : `Order confirmed! ${order.code} — ${orderItemsSummary}. Total: ${formatMoney(Number(order.total))}.${where}`;
    return finish(reply, "order");
  };

  const handleFood = async (f: any, t: string): Promise<BrainResult> => {
    const menuCategories = menu();
    const allItems = flattenMenu(menuCategories);
    if (!Array.isArray(f.items)) f.items = [];

    const cartTotals = () => {
      const total = f.items.reduce((s: number, i: any) => s + Number(i.price) * Number(i.qty), 0);
      const prep = f.items.length ? Math.max(15, ...f.items.map((i: any) => Number(i.prep_minutes || 15))) : 0;
      return { total, prep };
    };
    const lastCartItem = () =>
      f.items.find((i: any) => i.item_id === f.last_item_id) || f.items[f.items.length - 1] || null;
    const stripTarget = (s: string) =>
      String(s || "")
        .replace(/\b(please|now|thanks|thank you|for me)\b/gi, " ")
        .trim()
        .replace(/^(?:of\s+|the\s+|some\s+|a\s+|an\s+)+/i, "")
        .replace(/[.!?]+$/, "")
        .trim();
    const resolveMenuItem = (ref: string): any | null => {
      const target = stripTarget(ref);
      if (!target) return null;
      const probe = parseOrderItems(target, allItems);
      return probe.matched.length ? probe.matched[0].item : null;
    };
    const resolveCartItem = (target?: string): any | null => {
      const mi = target ? resolveMenuItem(target) : null;
      if (mi) {
        const ex = f.items.find((i: any) => i.item_id === mi.id);
        if (ex) return ex;
      }
      return null;
    };
    const afterCartEdit = (prefix = ""): BrainResult => {
      if (!f.items.length) {
        delete f.order_type;
        delete f.room_number;
        delete f.last_item_id;
        f.stage = "items";
        return finish(`${prefix ? prefix + " " : ""}Your order is empty. What would you like to order?`, "info");
      }
      f.last_item_id = (lastCartItem() || {}).item_id ?? f.last_item_id;
      if (f.order_type) {
        f.stage = "confirm";
        return askFoodConfirmOrName(f, prefix);
      }
      f.stage = "fulfillment";
      return askFoodFulfillment(f, prefix);
    };

    // ---- Information questions never change the cart ----
    if (isMenuRequest(t)) return finish(buildMenuSummary(menuCategories, channel), "info");
    if (isPriceQuestion(t)) {
      const totalQ = /\b(total|altogether|all together|so far|bill|how much (?:is|for) (?:that|it|everything|the order|all of (?:that|it))|what(?:'s| is) the (?:total|damage))\b/i.test(t);
      if (totalQ && f.items.length) {
        const { total } = cartTotals();
        return finish(`${foodSummary(f)} — total ${formatMoney(total)}.`, "info");
      }
      const ans = await answerPrice(t);
      if (ans) return finish(ans, "info");
      if (f.items.length) {
        const { total } = cartTotals();
        return finish(`${foodSummary(f)} — total ${formatMoney(total)}.`, "info");
      }
    }
    if (/\b(do you have|have you got|is there|are there|is .+? available)\b/i.test(t) && !/\b(book|reserve|room|table)\b/i.test(t)) {
      const probe = parseOrderItems(t, allItems);
      if (probe.matched.length) {
        const parts = probe.matched.map(
          (m) => `${m.item.name} is ${formatMoney(Number(m.item.price))}${m.item.available ? "" : " (not available right now)"}`,
        );
        return finish(`${parts.join(". ")}.`, "info");
      }
    }

    // ---- Cancel / start over ----
    if (/^(?:cancel|start over|restart|reset|never ?mind|forget it|forget about it|stop|scrap that|delete (?:the )?order)\b/i.test(t)) {
      delete state.flow;
      return finish("No problem — I've cancelled that order. Anything else I can help with?", "info");
    }

    // ---- Quantity edits, removals and additions on the current cart ----
    // Runs before parseOrderItems so "make it 5" / "i want 5 small chops" / "remove one"
    // update the cart instead of adding a second line.
    {
      const last = lastCartItem();
      const setQty = (cartItem: any, qty: number): BrainResult => {
        if (!cartItem) {
          return finish(`You don't have any items in your order yet. ${buildMenuSummary(menuCategories, channel)}`, "info");
        }
        if (qty <= 0) f.items = f.items.filter((i: any) => i.item_id !== cartItem.item_id);
        else cartItem.qty = qty;
        f.last_item_id = cartItem.item_id;
        return afterCartEdit("Updated.");
      };
      const addQty = (menuItem: any, qty: number): BrainResult => {
        if (!menuItem.available) return finish(`Sorry, ${menuItem.name} isn't available right now.`, "info");
        const ex = f.items.find((i: any) => i.item_id === menuItem.id);
        if (ex) ex.qty += qty;
        else
          f.items.push({
            item_id: menuItem.id,
            name: menuItem.name,
            qty,
            price: Number(menuItem.price),
            prep_minutes: Number(menuItem.prep_minutes ?? 15),
          });
        f.last_item_id = menuItem.id;
        return afterCartEdit("Added.");
      };
      const removeFromCart = (cartItem: any, count = 1): BrainResult => {
        if (!cartItem) return finish("That item isn't in your order.", "info");
        cartItem.qty -= count;
        if (cartItem.qty <= 0) f.items = f.items.filter((i: any) => i.item_id !== cartItem.item_id);
        f.last_item_id = (lastCartItem() || {}).item_id ?? f.last_item_id;
        return afterCartEdit("Updated.");
      };
      const isPronoun = (s: string) => /^(?:it|that|them|this)$/i.test(stripTarget(s));

      let m = t.match(/^(?:no[,\s]+)?(?:actually[,\s]+)?(?:please\s+)?(?:make|set)\s+(?:it|that|them|this|the order|my order)\s+(?:to\s+)?(\d{1,3})(?:\s+(?:of\s+|the\s+)?(.+?))?\s*[.!]?$/i);
      if (m) {
        const targetTxt = m[2] ? stripTarget(m[2]) : "";
        const cartTarget = targetTxt ? resolveCartItem(targetTxt) : last;
        return setQty(cartTarget, Number(m[1]));
      }
      m = t.match(/^(?:no[,\s]+)?(?:actually[,\s]+)?(?:please\s+)?(?:change|set|update)\s+(?:the\s+|my\s+)?(.+?)\s+to\s+(\d{1,3})\s*[.!]?$/i);
      if (m) {
        if (isPronoun(m[1])) return setQty(last, Number(m[2]));
        const cartTarget = resolveCartItem(m[1]);
        if (cartTarget) return setQty(cartTarget, Number(m[2]));
        const mi = resolveMenuItem(m[1]);
        if (mi) return addQty(mi, Number(m[2]));
      }
      m = t.match(/^(?:no[,\s]+)?(?:actually[,\s]+)?(?:i\s+(?:said|mean)|make (?:it|that))\s+(\d{1,3})\s+(?:of\s+|the\s+)?(.+?)\s*[.!]?$/i);
      if (m) {
        const cartTarget = resolveCartItem(m[2]);
        if (cartTarget) return setQty(cartTarget, Number(m[1]));
      }
      m = t.match(/^(?:no[,\s]+)?(?:actually[,\s]+)?(\d{1,3})\s+(.+?)\s+instead\s*[.!]?$/i);
      if (m) {
        const cartTarget = resolveCartItem(m[2]);
        if (cartTarget) return setQty(cartTarget, Number(m[1]));
        const mi = resolveMenuItem(m[2]);
        if (mi) return addQty(mi, Number(m[1]));
      }
      // "i want 5 small chops" — replaces quantity when that item is already in the cart.
      m = t.match(/^(?:no[,\s]+)?(?:actually[,\s]+)?(?:i\s+want|i\s+need|i'?d\s+like|i'?ll\s+take|give\s+me|let\s+me\s+have|can\s+i\s+get)\s+(\d{1,3})\s+(?:of\s+|the\s+)?(.+?)\s*[.!]?$/i);
      if (m && !/\b(more|another|extra|also|add)\b/i.test(t)) {
        const cartTarget = resolveCartItem(m[2]);
        if (cartTarget) return setQty(cartTarget, Number(m[1]));
      }
      // "double it" / "make it 2x"
      if (/^(?:double\s+it|double\s+(?:the\s+)?order|times\s+two|2x)$/i.test(t) && last) {
        return setQty(last, Number(last.qty) * 2);
      }
      // removals
      if (/^(?:remove|take\s+off|delete|drop|minus|subtract)\s+(?:one|1)\s*(?:off|from (?:it|that|the order))?\s*[.!]?$/i.test(t)) {
        return removeFromCart(last, 1);
      }
      m = t.match(/^(?:remove|take\s+off|delete|drop|minus|subtract|i\s+don'?t\s+want|i\s+do\s+not\s+want|no\s+more)\s+(?:the\s+|one\s+|1\s+)?(.+?)(?:\s+anymore)?\s*[.!]?$/i);
      if (m) {
        const targetItem = isPronoun(m[1]) ? last : resolveCartItem(m[1]);
        if (targetItem) return removeFromCart(targetItem, 1);
      }
      m = t.match(/^no\s+(?:more\s+)?(?:the\s+)?(.+?)\s*[.!]?$/i);
      if (m) {
        const targetItem = resolveCartItem(m[1]);
        if (targetItem) return removeFromCart(targetItem, targetItem.qty);
      }
      // additions: "add 2 jollof", "one more chapman", "another suya", "plus 1 zobo"
      if (/^(?:add|plus|one\s+more|1\s+more|more|another|extra|also)\b/i.test(t)) {
        const cleaned = t
          .replace(/^(?:add|plus|one\s+more|1\s+more|more|another|extra|also)\s*/i, "")
          .replace(/\bmore\b/g, " ")
          .replace(/\s+/g, " ")
          .trim();
        const probe = parseOrderItems(cleaned, allItems);
        if (probe.matched.length) {
          let res: BrainResult | null = null;
          for (const mm of probe.matched) res = addQty(mm.item, mm.qty);
          if (res) return res;
        }
      }
    }

    const parsed = parseOrderItems(t, allItems);
    const hasNew = parsed.matched.length > 0;

    const addMatchedToFlow = (matched: { item: any; qty: number }[]): string[] => {
      const unavailable: string[] = [];
      for (const m of matched) {
        if (!m.item.available) {
          unavailable.push(m.item.name);
          continue;
        }
        const ex = f.items.find((i: any) => i.item_id === m.item.id);
        if (ex) ex.qty += m.qty;
        else {
          f.items.push({
            item_id: m.item.id,
            name: m.item.name,
            qty: m.qty,
            price: Number(m.item.price),
            prep_minutes: Number(m.item.prep_minutes ?? 15),
          });
        }
        f.last_item_id = m.item.id;
      }
      return unavailable;
    };

    if ((isMenuRequest(t) || /^what(?:'s| is)? (?:available|on|else)/i.test(t)) && !hasNew) {
      return finish(buildMenuSummary(menuCategories, channel), "info");
    }

    if (f.stage === "items") {
      if (!hasNew && isDoneAdding(t)) {
        if (f.items.length) {
          f.stage = "fulfillment";
          return askFoodFulfillment(f);
        }
        return finish(buildMenuSummary(menuCategories, channel), "info");
      }
      if (!hasNew) {
        if (isGenericFoodRequest(t) || parsed.unmatched.length === 0) {
          return finish(buildMenuSummary(menuCategories, channel), "info");
        }
        return finish(
          `I couldn't find “${parsed.unmatched[0]}” on the menu. ${quickSuggestions(menuCategories)}\nWhat would you like to order?`,
          "info",
        );
      }
      const unavailable = addMatchedToFlow(parsed.matched);
      let note = "";
      if (unavailable.length) {
        note += `Sorry, ${unavailable.join(", ")} ${unavailable.length === 1 ? "isn't" : "aren't"} available right now.`;
      }
      if (parsed.unmatched.length) {
        note += ` I couldn't find ${parsed.unmatched.map((u) => `“${u}”`).join(", ")} on the menu.`;
      }
      if (!f.items.length) {
        return finish(
          `${note.trim()} ${quickSuggestions(menuCategories)} What would you like to order?`.trim(),
          "info",
        );
      }
      const fv = parseFulfillment(t);
      if (fv.type) {
        f.order_type = fv.type;
        if (fv.room_number) f.room_number = fv.room_number;
        const nmInline = extractName(t, false);
        if (nmInline && !f.name) f.name = nmInline;
        return askFoodConfirmOrName(f, note.trim());
      }
      f.stage = "fulfillment";
      return askFoodFulfillment(f, note.trim());
    }

    if (f.stage === "fulfillment") {
      if (hasNew) {
        const unavailable = addMatchedToFlow(parsed.matched);
        let note = "";
        if (unavailable.length) {
          note += `Sorry, ${unavailable.join(", ")} ${unavailable.length === 1 ? "isn't" : "aren't"} available right now.`;
        }
        if (parsed.unmatched.length) {
          note += ` I couldn't find ${parsed.unmatched.map((u) => `“${u}”`).join(", ")} on the menu.`;
        }
        const fv = parseFulfillment(t);
        if (fv.type) {
          f.order_type = fv.type;
          if (fv.room_number) f.room_number = fv.room_number;
          const nmInline = extractName(t, false);
          if (nmInline && !f.name) f.name = nmInline;
          return askFoodConfirmOrName(f, note.trim());
        }
        return askFoodFulfillment(f, note.trim());
      }
      const fv = parseFulfillment(t);
      if (fv.type) {
        f.order_type = fv.type;
        if (fv.room_number) f.room_number = fv.room_number;
        const nmInline = extractName(t, false);
        if (nmInline && !f.name) f.name = nmInline;
        return askFoodConfirmOrName(f);
      }
      if (isNegative(t)) {
        delete state.flow;
        return finish("No problem — I've cancelled that order. Anything else I can help with?", "info");
      }
      if (isDoneAdding(t) || isConfirmYes(t)) return askFoodFulfillment(f);
      return askFoodFulfillment(f, "Sorry, I didn't catch that.");
    }

    if (f.stage === "room_number") {
      const m = t.match(/\b(?:room\s*#?|suite\s*#?)?(\d{1,4})\b/);
      if (m) {
        f.room_number = m[1];
        const nmInline = extractName(t, false);
        if (nmInline && !f.name) f.name = nmInline;
        return askFoodConfirmOrName(f);
      }
      const fv = parseFulfillment(t);
      if (fv.type && fv.type !== "room_service") {
        f.order_type = fv.type;
        delete f.room_number;
        return askFoodConfirmOrName(f);
      }
      return finish("Which room number should we deliver to?", "info");
    }

    if (f.stage === "name") {
      const nm = extractName(rawText, true) || extractName(t, true);
      if (nm) {
        f.name = nm;
        return askFoodConfirmOrName(f);
      }
      if (isNegative(t)) {
        delete state.flow;
        return finish("No problem — I've cancelled that order. Anything else I can help with?", "info");
      }
      const fv = parseFulfillment(t);
      if (fv.type) {
        f.order_type = fv.type;
        if (fv.room_number) f.room_number = fv.room_number;
        return askFoodConfirmOrName(f);
      }
      return finish(
        `${f.items.length ? foodSummary(f) + ". " : ""}What name should I put the order under?`,
        "info",
      );
    }

    if (f.stage === "confirm") {
      if (hasNew) {
        const unavailable = addMatchedToFlow(parsed.matched);
        let note = "Added.";
        if (unavailable.length) {
          note += ` Sorry, ${unavailable.join(", ")} ${unavailable.length === 1 ? "isn't" : "aren't"} available right now.`;
        }
        if (parsed.unmatched.length) {
          note += ` I couldn't find ${parsed.unmatched.map((u) => `“${u}”`).join(", ")} on the menu.`;
        }
        f.stage = "confirm";
        return finish(`${note} ${foodSummary(f)} (${fulfillmentLabel(f)}). Shall I place the order?`, "info");
      }
      const fv = parseFulfillment(t);
      if (fv.type && (fv.type !== f.order_type || /\b(actually|change|make it|instead|rather)\b/i.test(t))) {
        f.order_type = fv.type;
        if (fv.type === "room_service") {
          if (fv.room_number) f.room_number = fv.room_number;
          else delete f.room_number;
        } else {
          delete f.room_number;
        }
        return askFoodConfirmOrName(f);
      }
      if (isNegative(t)) {
        delete state.flow;
        return finish("No problem — I've cancelled that order. Anything else I can help with?", "info");
      }
      if (isConfirmYesOrder(t)) {
        return placeFoodOrder(f);
      }
      return finish("Just to confirm — shall I place the order? Reply yes to confirm or cancel to change it.", "info");
    }

    return askFoodFulfillment(f);
  };

  // -------------------------------------------------------------------------
  // Table reservation flow helpers
  // -------------------------------------------------------------------------
  const createTableBooking = (f: any): BrainResult => {
    const name = f.name || knownName;
    if (!name) {
      f.stage = "name";
      return finish("What name should I put the reservation under?", "info");
    }
    f.name = name;
    const args: any = {
      name,
      phone: phone || undefined,
      date: f.date,
      time: f.time,
      party_size: Number(f.party_size),
      source: channel,
    };
    if (f.notes) args.notes = f.notes;
    const r = tryTool("createTableReservation", args, () => createTableReservation(args));
    if (!r.ok) {
      delete f.time;
      delete f.availKey;
      f.stage = "details";
      return finish(
        `Sorry, I couldn't confirm that table: ${r.error || "something went wrong"}. Would you like to try a different time?`,
        "info",
      );
    }
    const res: any = r.value;
    const tableName = res?.table_name || res?.table || "your table";
    const party = Number(res?.party_size || f.party_size);
    const date = res?.date || f.date;
    const time = res?.time || f.time;
    state.lastTable = { code: res?.code, table: tableName, date, time, party_size: party };
    state.lastGuestName = name;
    state.lastOutcome = "table_booked";
    delete state.flow;
    const reply =
      channel === "voice"
        ? `Your table is confirmed — ${tableName} for ${party} at ${time} on ${date}, reference ${res?.code || "confirmed"}. We look forward to seeing you.`
        : `Table confirmed! ${res?.code} — ${tableName} for ${party} ${party === 1 ? "guest" : "guests"} at ${time} on ${date} under ${name}. See you at Palmcourt.`;
    return finish(reply, "table_booked");
  };

  const advanceTable = (f: any): BrainResult => {
    if (!f.date) return finish("What day would you like to reserve the table for?", "info");
    if (!f.time) return finish("What time would you like to book?", "info");
    if (!f.party_size) return finish("How many people will be dining?", "info");
    const key = `${f.date}|${f.time}|${f.party_size}`;
    if (f.availKey !== key) {
      const args = { date: f.date, time: f.time, party_size: Number(f.party_size) };
      const r = tryTool("checkTableAvailability", args, () =>
        checkTableAvailability(args.date, args.time, args.party_size),
      );
      if (!r.ok) {
        return finish(
          `Sorry, I couldn't check table availability right now: ${r.error}. Would you like to try another time?`,
          "info",
        );
      }
      const avail = (Array.isArray(r.value) ? (r.value as any[]) : []).filter((tb) => tb.available);
      if (avail.length === 0) {
        const oldTime = f.time;
        delete f.time;
        delete f.availKey;
        f.stage = "details";
        return finish(
          `Sorry, we're fully booked for ${f.party_size} at ${oldTime} on ${f.date}. Would you like to try a different time?`,
          "info",
        );
      }
      f.availKey = key;
    }
    const name = f.name || knownName;
    if (!name) {
      f.stage = "name";
      return finish("What name should I put the reservation under?", "info");
    }
    f.name = name;
    return createTableBooking(f);
  };

  const applyTableSlots = (f: any, t: string): boolean => {
    let changed = false;
    const d = parseDateInfo(t);
    if (d.checkIn && f.date !== d.checkIn) {
      f.date = d.checkIn;
      changed = true;
    }
    const time = parseTime(t);
    let timeFilledFromBare = false;
    if (time && f.time !== time) {
      f.time = time;
      changed = true;
    } else if (!f.time) {
      const bareTime = t.trim().toLowerCase().match(/^(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/);
      if (bareTime) {
        let h = Number(bareTime[1]);
        const min = Number(bareTime[2] || 0);
        const ap = bareTime[3];
        if (min < 60 && h >= 0 && h <= 23) {
          if (ap === "pm" && h < 12) h += 12;
          else if (ap === "am" && h === 12) h = 0;
          else if (!ap && h >= 1 && h <= 11 && !/\b(breakfast|morning)\b/.test(t)) h += 12;
          f.time = `${pad2(h)}:${pad2(min)}`;
          changed = true;
          timeFilledFromBare = true;
        }
      }
    }
    const party = parseGuests(t);
    if (party != null && f.party_size !== party) {
      f.party_size = party;
      changed = true;
    } else if (f.party_size == null && !timeFilledFromBare) {
      const bare = t.trim().toLowerCase();
      if (/^(\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten)$/.test(bare)) {
        const n = toNumberWordOrDigit(bare);
        if (n && n >= 1 && n <= 30) {
          f.party_size = n;
          changed = true;
        }
      }
    }
    if (changed) delete f.availKey;
    const nm = extractName(t, false);
    if (nm && !f.name) f.name = nm;
    return changed;
  };

  const handleTable = (f: any, t: string): BrainResult => {
    if (f.stage === "name") {
      const nm = extractName(rawText, true) || extractName(t, true);
      if (nm) {
        f.name = nm;
        return advanceTable(f);
      }
      const changed = applyTableSlots(f, t);
      if (changed) {
        f.stage = "details";
        return advanceTable(f);
      }
      return finish("Sorry, what name should I put the reservation under?", "info");
    }
    applyTableSlots(f, t);
    return advanceTable(f);
  };

  // -------------------------------------------------------------------------
  // Price / info helpers
  // -------------------------------------------------------------------------
  const answerPrice = async (t: string): Promise<string | null> => {
    const lower = t.toLowerCase();
    const wantsRoom = /\b(room|rooms|suite|deluxe|standard|family|stay|night|nights|hotel)\b/i.test(lower) || /\b(how much|rate|price)\b.*\b(stay|nights?|weekend)\b/i.test(lower);
    if (wantsRoom) {
      const rr = tryTool("listRooms", {}, () => listRooms());
      if (rr.ok && Array.isArray(rr.value)) {
        const rooms = rr.value as any[];
        const typeM = parseRoomType(t);
        if (typeM && rooms.length) {
          const matching = rooms.filter((r) => String(r.type).toLowerCase() === typeM.toLowerCase());
          if (matching.length) {
            const minRate = Math.min(...matching.map((r) => Number(r.rate)));
            const cap = Math.max(...matching.map((r) => Number(r.capacity)));
            return channel === "voice"
              ? `${typeM} rooms are ${formatMoney(minRate)} per night and sleep up to ${cap} guests. Would you like me to check availability for your dates?`
              : `${typeM} rooms are ${formatMoney(minRate)} per night (sleeps up to ${cap}). Would you like me to check availability for your dates?`;
          }
        }
        if (rooms.length) {
          const byType = new Map<string, { rate: number; capacity: number }>();
          for (const r of rooms) {
            const k = String(r.type);
            const cur = byType.get(k);
            if (!cur) byType.set(k, { rate: Number(r.rate), capacity: Number(r.capacity) });
            else {
              cur.rate = Math.min(cur.rate, Number(r.rate));
              cur.capacity = Math.max(cur.capacity, Number(r.capacity));
            }
          }
          const order = ["Standard", "Deluxe", "Suite", "Family"];
          const keys = [...byType.keys()].sort(
            (a, b) => (order.indexOf(a) + 1 || 99) - (order.indexOf(b) + 1 || 99),
          );
          const parts = keys.map((k) => `${k} ${formatMoney(byType.get(k)!.rate)}/night`);
          return channel === "voice"
            ? `Our rooms start at ${formatMoney(Math.min(...rooms.map((r) => Number(r.rate))))} a night — ${parts.slice(0, 3).join(", ")}. Would you like me to check availability for your dates?`
            : `Here are our nightly rates: ${parts.join(", ")}. Check-in is from 2:00 PM and check-out is 12:00 noon. Want me to check availability for your dates?`;
        }
      }
    }
    if (looksLikeFoodWords(t)) {
      const probe = parseOrderItems(t, flattenMenu(menu()));
      if (probe.matched.length) {
        const parts = probe.matched.map(
          (m) =>
            `${m.item.name} is ${formatMoney(Number(m.item.price))}${m.item.available ? "" : " (currently unavailable)"}`,
        );
        return `${parts.join(". ")}. Would you like to order?`;
      }
    }
    return null;
  };

  // Keep an active flow alive while answering a pricing question.
  if (
    priceQuestion &&
    state.flow &&
    typeof state.flow === "object" &&
    state.flow.stage !== "name" &&
    state.flow.stage !== "confirm" &&
    state.flow.stage !== "select"
  ) {
    const ans = await answerPrice(text);
    if (ans) return finish(ans, "info");
  }

  if (state.flow && state.flow.type === "hotel") {
    return handleHotel(state.flow, text);
  }
  if (state.flow && state.flow.type === "food") {
    return await handleFood(state.flow, text);
  }
  if (state.flow && state.flow.type === "table") {
    return handleTable(state.flow, text);
  }

  // ---------------------------------------------------------------------
  // No active flow — info, greetings, small talk, fallback
  // ---------------------------------------------------------------------
  if (priceQuestion) {
    const ans = await answerPrice(text);
    if (ans) return finish(ans, "info");
  }

  const faqRes = tryTool("lookupFaq", { text }, () => lookupFaq(text));
  if (faqRes.ok && faqRes.value) {
    const faq = faqRes.value as any;
    return finish(localizeFaq(faq.question, String(faq.answer || ""), lang), "info");
  }

  const biz = getBusinessProfile();
  const low = text.toLowerCase();
  if (/\b(address|where (?:are|is) (?:you|palmcourt)|located|location|directions|find you)\b/.test(low)) {
    return finish(
      `We're at ${biz.address}. Parking is free and secure on-site.`,
      "info",
    );
  }
  if (/\b(e-?mail)\b/.test(low)) {
    return finish(`You can reach us at ${biz.email} or on WhatsApp at ${biz.whatsapp}.`, "info");
  }
  if (/\b(phone number|telephone|your number|contact number|call you)\b/.test(low)) {
    return finish(
      `You can reach the front desk at ${biz.phone} or WhatsApp us at ${biz.whatsapp}.`,
      "info",
    );
  }
  if (
    /^(?:help|what can you do|what do you do|how can you help|what can i say|options|services|what can i order|what services do you offer)[\s?.!]*$/i.test(
      low,
    )
  ) {
    const helpText =
      channel === "voice"
        ? "I can help you book a room, order food, reserve a table, or answer questions about Palmcourt. What would you like to do?"
        : "I can help you book a room, order food, reserve a table, or answer any questions about Palmcourt — or connect you with our team. What would you like to do?";
    return finish(helpText, "info");
  }
  if (/\b(how are you|how are you doing|how you dey|how is it going|hope you are well)\b/i.test(low)) {
    return finish(channel === "voice" ? greeting("voice") : greeting("whatsapp"), "info");
  }
  if (isGreetingOnly(text)) {
    const alreadyGreeted =
      channel === "voice" &&
      Array.isArray(input.history) &&
      input.history.some((m) => m.sender === "ai" && /thank you for calling/i.test(m.content));
    if (alreadyGreeted) {
      return finish(
        "Hi there! I'm listening — would you like to book a room, order food, reserve a table, or ask anything about the hotel?",
        "info",
      );
    }
    return finish(channel === "voice" ? greeting("voice") : greeting("whatsapp"), "info");
  }
  if (/^\s*(thanks|thank you|thank you very much|cheers|great,? thanks|ok,? thanks|okay,? thanks)[\s!.,]*$/i.test(text)) {
    return finish("You're welcome! Is there anything else I can help with?", "info");
  }
  if (/\b(bye|goodbye|good bye|see you)\b/i.test(text)) {
    return finish("Thanks for reaching out — see you at Palmcourt!", "info");
  }

  if (llmAvailable()) {
    const langHint =
      lang !== "en"
        ? ` The guest is writing in ${lang === "ha" ? "Hausa" : lang === "ig" ? "Igbo" : lang === "yo" ? "Yoruba" : "Nigerian Pidgin"} — reply naturally in the same language.`
        : "";
    let liveContext = "";
    try {
      const rooms = listRooms();
      const byType = new Map<string, number>();
      for (const r of rooms) {
        if (!byType.has(r.type)) byType.set(r.type, Number(r.rate));
      }
      const roomSummary = [...byType.entries()].map(([t, rate]) => `${t} ${formatMoney(rate)}/night`).join(", ");
      const menuData = getMenu();
      const menuSummary = flattenMenu(menuData)
        .filter((it: any) => it.available)
        .slice(0, 20)
        .map((it: any) => `${it.name} (${formatMoney(it.price)})`)
        .join(", ");
      liveContext =
        (roomSummary ? ` Live rooms: ${roomSummary}.` : "") +
        (menuSummary ? ` Live menu items: ${menuSummary}.` : "");
    } catch {
      // ignore context load error
    }
    const voiceSttNote =
      channel === "voice"
        ? " Note: this is a live phone call using speech-to-text, so short or slightly garbled phrases (like 'take it' or 'I won't take' for 'takeaway') may be transcription noise — use conversation context to infer what the guest meant and guide them warmly."
        : "";
    const systemPrompt =
      `You are the warm, natural, concise concierge for ${biz.name}, ${biz.address} (phone ${biz.phone}, WhatsApp ${biz.whatsapp}, email ${biz.email}). ` +
      `Check-in is ${biz.check_in}, check-out is ${biz.check_out}. Restaurant hours: ${biz.restaurant_hours}. Room service until ${biz.room_service_until}.` +
      liveContext +
      " You help guests book hotel rooms, order food from the restaurant (dine-in, takeaway, or room service), reserve restaurant tables, and answer any questions about the property. Remember everything already said in the conversation and move the guest forward naturally." +
      voiceSttNote +
      langHint +
      " " +
      (channel === "voice"
        ? "Reply in 1–2 short spoken sentences, natural conversational tone, plain text, no emoji, no bullets, no markdown."
        : "Reply in 2–4 short lines, warm conversational tone, plain text, no markdown tables, no bullets, no emoji.");
    const reply = await llmText(systemPrompt, text, input.history);
    if (reply) return finish(reply, "info");
  }

  const fallback =
    channel === "voice"
      ? "I can help you book a room, order food, reserve a table, or answer questions about Palmcourt. What would you like to do?"
      : "I can help you book a room, order food, reserve a table, or answer any questions about Palmcourt — or connect you with our team. What would you like to do?";
  return finish(fallback, "info");
}
