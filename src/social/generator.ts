import { addAudit, queryAll, run } from "../db";
import { nowIso } from "../util";

interface Template {
  kind: string;
  topic: string;
  hooks: string[];
  captions: string[];
  hashtags: string[];
  media_prompt: string;
}

const TEMPLATES: Template[] = [
  {
    kind: "rooms",
    topic: "A room that feels like a deep breath",
    hooks: [
      "Lagos is loud. Your room doesn't have to be.",
      "Check in, exhale, stay a little longer.",
      "Some weekends deserve a proper bed and a quiet floor.",
    ],
    captions: [
      "Soft linens, cold AC, and a city view to wake up to. Our Standard and Deluxe rooms start at ₦45,000 a night — breakfast at the kitchen is served until 11am.",
      "We made the rooms for the version of you that isn't checking email. Queen beds, blackout curtains, and a kettle that's already on. Book direct on WhatsApp and we'll have it ready before you arrive.",
    ],
    hashtags: ["#PalmcourtLagos", "#LagosHotels", "#Staycation", "#VictoriaIsland", "#VisitLagos"],
    media_prompt:
      "Warm minimalist hotel room with crisp white linens, soft morning light through sheer curtains, deep green and gold accents, editorial hospitality photography",
  },
  {
    kind: "suite",
    topic: "Suite Sundays at Palmcourt",
    hooks: [
      "Sundays were made for late checkout.",
      "A living room, a bathtub, and the city outside your window.",
      "One night isn't a getaway. Take the suite.",
    ],
    captions: [
      "Suite Sundays: a king bed, a separate living room, a balcony over the city, and breakfast for two. Limited rooms each week — send us a message to hold yours.",
      "The suite is for the celebration you almost talked yourself out of. Bring the champagne, we'll bring the view. From ₦120,000 a night, late checkout included on Sundays.",
    ],
    hashtags: ["#PalmcourtHotel", "#SuiteSunday", "#LagosStaycation", "#LuxuryLagos", "#WeekendGetaway"],
    media_prompt:
      "Elegant hotel suite living room with golden morning sunlight, sheer curtains, breakfast tray on a coffee table, calm warm palette, editorial interior photography",
  },
  {
    kind: "brunch",
    topic: "Weekend brunch at Palmcourt",
    hooks: [
      "Slow Saturday mornings start here.",
      "Brunch is a Lagos love language.",
      "Eggs your way, akara, and freshly pressed juice.",
    ],
    captions: [
      "Slow Saturday mornings start with our Full Palmcourt Breakfast — eggs your way, golden akara, warm pap, and freshly pressed juice. Served until 11am on the terrace.",
      "Bring the group chat, we'll keep the Chapman coming. Weekend brunch is served 6:30–11:00, with the pancakes worth the drive to Victoria Island.",
    ],
    hashtags: ["#PalmcourtLagos", "#BrunchInLagos", "#WeekendBrunch", "#LagosEats", "#LagosFoodie"],
    media_prompt:
      "Sunlit terrace table with a plated full breakfast, golden akara, juice, warm linen tones, soft morning light, editorial food photography",
  },
  {
    kind: "jollof",
    topic: "Behind the kitchen — smoked jollof",
    hooks: [
      "The pot lid lifts at noon. Every single day.",
      "Firewood, patience, and the party way.",
      "You can smell it from the lobby.",
    ],
    captions: [
      "Our smoked jollof is cooked on firewood the party way, with grilled chicken and sweet fried plantain. Come for lunch, stay for the second plate.",
      "No shortcuts, no sad rice. Smoky party jollof, grilled to order, served hot from noon until the pot says stop. ₦8,500 a plate in the restaurant or to your room.",
    ],
    hashtags: ["#SmokedJollof", "#PalmcourtKitchen", "#LagosFoodie", "#NigerianFood", "#JollofRice"],
    media_prompt:
      "Close-up of smoky party jollof rice in a copper pot with grill smoke rising, moody warm lighting, chef hands in frame, editorial food photography",
  },
  {
    kind: "suya",
    topic: "Suya night — straight off the grill",
    hooks: [
      "Yaji spice, charcoal, and a cold drink.",
      "Some dinners are better eaten with your hands.",
      "The grill is on. You should probably come.",
    ],
    captions: [
      "Beef suya dusted with our yaji blend, charred over charcoal, with onions, tomatoes, and a cold Zobo. The terrace is open late — bring your people.",
      "Suya night at Palmcourt: smoky, spicy, and made to share. Pair the platter with a Chapman and take your time. ₦9,500 from the grill.",
    ],
    hashtags: ["#Suya", "#NigerianBBQ", "#LagosStreetFood", "#PalmcourtKitchen", "#LagosEats"],
    media_prompt:
      "Beef suya on charcoal grill with spice dusting in the air, onions and tomatoes on a rustic platter, warm neon glow, editorial street food photography",
  },
  {
    kind: "chef",
    topic: "Meet Chef Tunde, the man behind the flame",
    hooks: [
      "Nine years of perfecting the grill.",
      "The kitchen has a captain. Meet him.",
      "Every plate leaves his pass.",
    ],
    captions: [
      "Chef Tunde has been running our kitchen for nine years — from the firewood jollof at noon to the last tilapia off the grill at night. Say hello when you see him at the pass.",
      "The secret isn't a secret: it's Chef Tunde plating every dish like it's for his own table. Come taste what nine years at the pass looks like.",
    ],
    hashtags: ["#MeetTheTeam", "#PalmcourtKitchen", "#HeadChef", "#LagosFood", "#BehindTheScenes"],
    media_prompt:
      "Portrait of a Nigerian head chef plating grilled tilapia in a busy kitchen, warm documentary lighting, deep green chef apron, candid moment",
  },
  {
    kind: "events",
    topic: "Your next celebration, hosted at Palmcourt",
    hooks: [
      "Birthdays, proposals, or just a Tuesday worth marking.",
      "Small room, big night. We'll set the table.",
      "Private dinners for 10, parties for 40.",
    ],
    captions: [
      "From private dinners in the terrace room to full celebrations, our team plans the menu, the space, and the timing so you can just show up. Send us your date and headcount.",
      "Planning something? Tell us the occasion and the number of guests — we'll come back with a menu and a room that fits. Private dining from ₦250,000 with a dedicated host.",
    ],
    hashtags: ["#PalmcourtEvents", "#LagosEvents", "#PrivateDining", "#LagosParty", "#VictoriaIsland"],
    media_prompt:
      "Elegant private dining room set for a celebration with gold cutlery, deep green linens, candlelight and tropical florals, warm editorial photography",
  },
  {
    kind: "weekend offer",
    topic: "The Palmcourt weekend offer",
    hooks: [
      "Two nights. Breakfast. Late checkout. One price.",
      "Friday to Sunday, sorted.",
      "Your weekend, already planned.",
    ],
    captions: [
      "Friday to Sunday at Palmcourt: a Deluxe room for two nights, breakfast each morning, a late checkout at 2pm, and a bottle of wine on arrival. Message us to book — limited rooms each weekend.",
      "Weekend offer: stay two nights, get the third late checkout free, plus breakfast for two at the kitchen. Deluxe from ₦130,000 and Family rooms for the whole crew.",
    ],
    hashtags: ["#PalmcourtOffer", "#LagosWeekend", "#StaycationLagos", "#WeekendGetaway", "#PalmcourtHotel"],
    media_prompt:
      "Lush hotel terrace at dusk with cocktail glasses, string lights, palm shadows and a deep green and gold mood, cinematic hospitality photography",
  },
  {
    kind: "family",
    topic: "The family room that fits everyone",
    hooks: [
      "Two queen beds, a kitchenette, and room for the whole crew.",
      "Family trips shouldn't need a spreadsheet.",
      "Bring the kids. Bring the snacks. There's space.",
    ],
    captions: [
      "The Family room sleeps four with two queen beds, a sofa bed, and a kitchenette for late-night cravings. From ₦95,000 a night, breakfast included for the room.",
      "Traveling with the whole family? We've got the space, the AC, and the pool-side snacks. Book the Family room on WhatsApp and we'll set up the extra pillows before you land.",
    ],
    hashtags: ["#FamilyTravel", "#LagosHotels", "#FamilySuite", "#PalmcourtHotel", "#LagosWithKids"],
    media_prompt:
      "Bright family hotel room with two queen beds, kitchenette, kids suitcases, cheerful natural light, warm neutral tones, editorial interior photography",
  },
  {
    kind: "cocktails",
    topic: "Something citrus, something smoky",
    hooks: [
      "The bar menu just got an upgrade.",
      "Chapman, but make it an event.",
      "Meet you at the bar at 7.",
    ],
    captions: [
      "New at the bar: a smoky palm cocktail, a citrus-forward Chapman, and a zobo spritz for the non-drinkers. The bar opens at noon and stays open until the last table leaves.",
      "Our bar team has been busy. Come try the new list — small-batch, fresh juice, and a bartender who remembers your order. Two-for-one sundowners on Fridays.",
    ],
    hashtags: ["#PalmcourtBar", "#LagosCocktails", "#NewMenu", "#HappyHourLagos", "#VictoriaIsland"],
    media_prompt:
      "Overhead flatlay of three craft cocktails on dark wood bar with citrus and herbs, moody warm lighting, editorial drink photography",
  },
  {
    kind: "rooms tour",
    topic: "POV: your room is ready",
    hooks: [
      "POV: you just checked in.",
      "Room 301 has a view with your name on it.",
      "The key card is in your hand. Where to first?",
    ],
    captions: [
      "POV: you just checked into Room 301 and the city is right outside your window. Suite life, if only for the weekend.",
      "The door opens, the AC is already cool, and the bed looks exactly like the photos. This is your sign to book the staycation.",
    ],
    hashtags: ["#PalmcourtHotel", "#LagosHotels", "#Staycation", "#SuiteTour", "#RoomTour"],
    media_prompt:
      "Vertical walkthrough of a warm minimalist hotel suite with balcony overlooking the Lagos city skyline at golden hour, handheld cinematic camera",
  },
];

const GENERIC_TOPIC_TEMPLATE: Template = {
  kind: "custom",
  topic: "Life at Palmcourt",
  hooks: [
    "There's always something good happening at Palmcourt.",
    "Hotel mornings, kitchen evenings, Lagos in between.",
    "Come for one thing, stay for the rest.",
  ],
  captions: [
    "At Palmcourt Hotel & Kitchen, Victoria Island: warm rooms, a kitchen that smells like home, and a team that remembers your name. Message us to plan your next stay or dinner.",
    "Good food, quiet rooms, and a terrace made for long evenings. Book a table or a room directly on WhatsApp — we'll take care of the rest.",
  ],
  hashtags: ["#PalmcourtLagos", "#LagosHospitality", "#VictoriaIsland", "#LagosEats", "#PalmcourtHotel"],
  media_prompt:
    "Warm editorial photograph of Palmcourt Hotel & Kitchen in Victoria Island Lagos, deep green and gold accents, tropical terrace, golden hour",
};

const PLATFORM_EXTRA: Record<string, string[]> = {
  instagram: ["#InstagramLagos", "#ExploreLagos"],
  tiktok: ["#TikTokLagos", "#LagosTikTok", "#FYP"],
};

function pick<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

function tokenize(s: string): string[] {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 2);
}

function findTemplate(topic?: string, kind?: string): Template {
  const k = (kind || "").trim().toLowerCase();
  if (k) {
    const exact = TEMPLATES.find((t) => t.kind === k);
    if (exact) return exact;
    const partial = TEMPLATES.find((t) => t.kind.includes(k) || k.includes(t.kind));
    if (partial) return partial;
  }
  const t = (topic || "").trim();
  if (t) {
    const words = tokenize(t);
    let best: Template | null = null;
    let bestScore = 0;
    for (const tpl of TEMPLATES) {
      const hay = tokenize(`${tpl.kind} ${tpl.topic} ${tpl.hashtags.join(" ")} ${tpl.captions.join(" ")}`);
      const hs = new Set(hay);
      let score = 0;
      for (const w of words) if (hs.has(w)) score++;
      if (score > bestScore) {
        bestScore = score;
        best = tpl;
      }
    }
    if (best && bestScore > 0) return best;
  }
  return GENERIC_TOPIC_TEMPLATE;
}

function escapeXml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function wrapTopic(text: string, maxChars = 20, maxLines = 3): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = "";
  for (const w of words) {
    const candidate = current ? `${current} ${w}` : w;
    if (candidate.length <= maxChars) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      if (w.length > maxChars) {
        let rest = w;
        while (rest.length > maxChars && lines.length < maxLines) {
          lines.push(rest.slice(0, maxChars));
          rest = rest.slice(maxChars);
        }
        current = rest;
      } else {
        current = w;
      }
      if (lines.length >= maxLines) break;
    }
  }
  if (current && lines.length < maxLines) lines.push(current);
  if (lines.length === maxLines && words.join(" ").length > lines.join(" ").length) {
    const last = lines[maxLines - 1];
    lines[maxLines - 1] = (last.length > maxChars - 1 ? last.slice(0, maxChars - 1) : last) + "…";
  }
  return lines.length ? lines : ["Palmcourt"];
}

function buildTileSvg(topic: string, kind: string): string {
  const lines = wrapTopic(topic, 20, 3);
  const fontSize = lines.length >= 3 ? 56 : 64;
  const lineHeight = fontSize * 1.14;
  const startY = 258 - ((lines.length - 1) * lineHeight) / 2;
  const textEls = lines
    .map(
      (line, i) =>
        `<text x="64" y="${Math.round(startY + i * lineHeight)}" font-family="Georgia, 'Times New Roman', serif" font-size="${fontSize}" fill="#F6EFDD" font-weight="400">${escapeXml(line)}</text>`,
    )
    .join("");

  const label = escapeXml((kind || "Palmcourt").toUpperCase().slice(0, 22));
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="500" viewBox="0 0 800 500">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#07281F"/>
      <stop offset="55%" stop-color="#0C3D2E"/>
      <stop offset="100%" stop-color="#114B39"/>
    </linearGradient>
    <linearGradient id="gold" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="#E7C66B"/>
      <stop offset="55%" stop-color="#C9A227"/>
      <stop offset="100%" stop-color="#F0D68A"/>
    </linearGradient>
    <radialGradient id="glow" cx="82%" cy="18%" r="55%">
      <stop offset="0%" stop-color="#E7C66B" stop-opacity="0.28"/>
      <stop offset="100%" stop-color="#E7C66B" stop-opacity="0"/>
    </radialGradient>
    <pattern id="dots" width="26" height="26" patternUnits="userSpaceOnUse">
      <circle cx="2" cy="2" r="1.4" fill="#C9A227" fill-opacity="0.28"/>
    </pattern>
  </defs>
  <rect width="800" height="500" fill="url(#bg)"/>
  <rect width="800" height="500" fill="url(#glow)"/>
  <rect x="0" y="0" width="260" height="500" fill="url(#dots)" opacity="0.55"/>
  <circle cx="700" cy="60" r="190" fill="none" stroke="#C9A227" stroke-opacity="0.30" stroke-width="1.5"/>
  <circle cx="700" cy="60" r="140" fill="none" stroke="#C9A227" stroke-opacity="0.22" stroke-width="1.5"/>
  <circle cx="700" cy="60" r="92" fill="none" stroke="#C9A227" stroke-opacity="0.16" stroke-width="1.5"/>
  <path d="M540 500 C 600 410, 690 360, 800 340 L 800 500 Z" fill="#062018" fill-opacity="0.55"/>
  <path d="M600 500 C 650 430, 720 400, 800 392" fill="none" stroke="#C9A227" stroke-opacity="0.35" stroke-width="1.5"/>
  <path d="M640 500 C 680 452, 730 432, 800 426" fill="none" stroke="#C9A227" stroke-opacity="0.22" stroke-width="1.5"/>
  <rect x="64" y="52" width="10" height="10" fill="url(#gold)" transform="rotate(45 69 57)"/>
  <text x="88" y="64" font-family="Helvetica, Arial, sans-serif" font-size="19" letter-spacing="6" fill="#E7C66B" font-weight="700">PALMCOURT</text>
  <text x="88" y="88" font-family="Helvetica, Arial, sans-serif" font-size="10.5" letter-spacing="3.4" fill="#D9CFB4" fill-opacity="0.82">HOTEL &amp; KITCHEN · LAGOS</text>
  <text x="736" y="64" text-anchor="end" font-family="Helvetica, Arial, sans-serif" font-size="10.5" letter-spacing="2.4" fill="#E7C66B" fill-opacity="0.85">${label}</text>
  <line x1="64" y1="112" x2="736" y2="112" stroke="#C9A227" stroke-opacity="0.38" stroke-width="1"/>
  ${textEls}
  <line x1="64" y1="394" x2="170" y2="394" stroke="#E7C66B" stroke-width="2"/>
  <text x="64" y="432" font-family="Helvetica, Arial, sans-serif" font-size="13" letter-spacing="2.6" fill="#F6EFDD" fill-opacity="0.82">VICTORIA ISLAND · LAGOS</text>
  <text x="736" y="432" text-anchor="end" font-family="Georgia, 'Times New Roman', serif" font-style="italic" font-size="17" fill="#E7C66B" fill-opacity="0.92">Stay · Dine · Celebrate</text>
</svg>`;
  return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
}

async function polishCaption(system: string, user: string): Promise<string | null> {
  const spec = "../agent/llm";
  try {
    const mod: any = await import(spec).catch(() => null);
    if (!mod) return null;
    if (typeof mod.llmAvailable === "function" && !mod.llmAvailable()) return null;
    if (typeof mod.llmText !== "function") return null;
    const out = await mod.llmText(system, user);
    if (typeof out === "string" && out.trim().length > 20) {
      return out.trim().replace(/^["'`]+|["'`]+$/g, "").slice(0, 900);
    }
  } catch {
    // optional polish only — deterministic templates always work
  }
  return null;
}

export async function generateContent(input: { platform?: string; topic?: string; kind?: string }) {
  const platform = (input.platform || "instagram").trim().toLowerCase() === "tiktok" ? "tiktok" : "instagram";
  const template = findTemplate(input.topic, input.kind);
  const useCustom = template === GENERIC_TOPIC_TEMPLATE && !!input.topic?.trim();
  const topic = input.topic?.trim() || template.topic;

  const format =
    platform === "tiktok"
      ? "reel"
      : pick(["image", "image", "story", "carousel"]);

  let caption = useCustom
    ? `${pick(template.hooks)} ${topic.trim().replace(/[.!?]+$/, "")} — ${pick(template.captions)}`
    : pick(template.captions);

  // light hook variation so captions feel fresh
  if (!useCustom && Math.random() < 0.45) {
    caption = `${pick(template.hooks)} ${caption}`;
  }

  const polished = await polishCaption(
    "You write short, warm, specific Instagram/TikTok captions for Palmcourt Hotel & Kitchen in Victoria Island, Lagos. No hashtags, no clichés, 2–3 sentences, mention one concrete detail. Return only the caption.",
    `Platform: ${platform}. Topic: ${topic}. Draft caption: ${caption}`,
  );
  if (polished) caption = polished;

  const tags: string[] = [];
  for (const h of [...template.hashtags, ...(PLATFORM_EXTRA[platform] || [])]) {
    const clean = h.startsWith("#") ? h : `#${h.replace(/\s+/g, "")}`;
    if (!tags.includes(clean)) tags.push(clean);
  }
  const hashtags = tags.slice(0, 7).join(" ");
  const media_prompt = template.media_prompt;
  const media = buildTileSvg(topic, template.kind);

  return { topic, format, caption, hashtags, media_prompt, media };
}

export function generateIdeas(platform: string, count = 6): { topic: string; hook: string; format: string }[] {
  const plat = (platform || "instagram").toLowerCase() === "tiktok" ? "tiktok" : "instagram";
  const n = Math.max(1, Math.min(20, Math.floor(Number(count) || 6)));
  const ideas: { topic: string; hook: string; format: string }[] = [];
  const start = Math.floor(Math.random() * TEMPLATES.length);
  for (let i = 0; i < n; i++) {
    const tpl = TEMPLATES[(start + i) % TEMPLATES.length];
    const format =
      plat === "tiktok" ? "reel" : ["image", "image", "story", "carousel"][i % 4];
    ideas.push({ topic: tpl.topic, hook: pick(tpl.hooks), format });
  }
  return ideas;
}

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function generateMetrics(platform: string, seed?: number) {
  const rnd = typeof seed === "number" && Number.isFinite(seed) ? mulberry32(seed * 7919 + 17) : Math.random;
  const plat = (platform || "").toLowerCase();
  const minReach = plat === "tiktok" ? 2500 : 1500;
  const maxReach = 20000;
  const reach = Math.round(minReach + rnd() * (maxReach - minReach));
  const likeRate = 0.04 + rnd() * 0.04;
  const likes = Math.max(1, Math.round(reach * likeRate));
  const comments = Math.max(0, Math.round(likes * (0.06 + rnd() * 0.08)));
  const shares = Math.max(0, Math.round(likes * (0.05 + rnd() * 0.11)));
  const saves = Math.max(0, Math.round(likes * (0.08 + rnd() * 0.14)));
  return { reach, likes, comments, shares, saves };
}

export function tickSocialScheduler(): number {
  const now = nowIso();
  let due: { id: number; platform: string }[] = [];
  try {
    due = queryAll<{ id: number; platform: string }>(
      "SELECT id, platform FROM social_posts WHERE status = 'scheduled' AND scheduled_at IS NOT NULL AND scheduled_at <= ?",
      now,
    );
  } catch {
    return 0;
  }
  if (!due.length) return 0;
  let count = 0;
  for (const post of due) {
    const metrics = generateMetrics(post.platform, post.id);
    const res = run(
      "UPDATE social_posts SET status = 'published', published_at = ?, metrics = ? WHERE id = ? AND status = 'scheduled'",
      now,
      JSON.stringify(metrics),
      post.id,
    );
    if (res.changes > 0) {
      count++;
      addAudit("system", "social.published", "social_post", post.id, {
        platform: post.platform,
        scheduled: true,
        metrics,
      });
    }
  }
  return count;
}
