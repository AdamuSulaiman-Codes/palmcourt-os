export type Lang = "en" | "ha" | "ig" | "yo" | "pcm";

// ---------------------------------------------------------------------------
// Normalisation & language detection
// ---------------------------------------------------------------------------

export function normalizeForMatch(raw: string): string {
  return String(raw ?? "")
    .replace(/[’‘`´]/g, "'")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[ɗđ]/g, "d")
    .replace(/ɓ/g, "b")
    .replace(/ƙ/g, "k")
    .replace(/ƴ/g, "y")
    .replace(/ṣ/g, "s")
    .replace(/ẹ/g, "e")
    .replace(/ọ/g, "o")
    .replace(/ụ/g, "u")
    .replace(/ị/g, "i")
    .replace(/ṅ/g, "n")
    .replace(/[^\p{L}\p{N}'\s:.,?!+\-/₦]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function esc(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function wordHit(norm: string, phrase: string): boolean {
  if (phrase.includes(" ")) return norm.includes(phrase);
  return new RegExp(`(?:^|[\\s?!.,:])${esc(phrase)}(?:$|[\\s?!.,:])`).test(norm);
}

function countHits(norm: string, phrases: string[]): number {
  let n = 0;
  for (const p of phrases) {
    if (p && wordHit(norm, p)) n++;
  }
  return n;
}

const DETECT: Record<Exclude<Lang, "en">, { strong: string[]; weak: string[] }> = {
  ha: {
    strong: [
      "sannu", "ina kwana", "ina wuni", "barka da", "ina son", "ina so", "muna son", "muna so",
      "ba na son", "ba na so", "ban son", "na gode", "nagode", "yaushe", "nawa ne", "nawa",
      "daki", "dakuna", "abinci", "tebur", "gobe", "yau", "yanzu", "karshen mako", "karshen sati",
      "darare", "mutane", "mutum", "baki", "madalla", "yaya", "soke", "kudin", "don allah", "yara",
      "rijiyar", "wurin", "lafiya", "gida", "maraba",
    ],
    weak: ["eh", "ee", "zan", "muna", "kuna", "kuke", "son", "ka", "ki", "ku", "mu", "ina", "wane", "wace", "a'a", "ba", "ni", "ya", "da", "na"],
  },
  ig: {
    strong: [
      "kedu", "ndewo", "nnoo", "nno", "achoro", "achoro m", "achoghi m", "daalu", "ego ole", "ulo",
      "nri", "tebul", "tebulu", "abali", "echi", "taa", "taata", "ngwucha izu", "izu uka", "kagbuo",
      "nye m", "ndi obia", "obia", "biko", "mmadu", "mmadụ", "odi mma", "odimma", "nkwari", "mgbe",
      "ole", "gwa", "onye",
    ],
    weak: ["ee", "mba", "me", "gi", "anyi", "ha", "nke", "ka", "na", "si", "ihe", "ime", "bata", "puta", "kwuo", "no", "nwe", "otu", "abuo", "ato", "ano", "ise", "isii", "asaa", "asato", "itoolu", "iri"],
  },
  yo: {
    strong: [
      "bawo", "bawo ni", "ekaabo", "kaabo", "pele", "mo fe", "a fe", "jowo", "elo ni", "elo",
      "e se", "ese", "yara", "ounje", "tabili", "alejo", "oruko", "ipari ose", "fagile", "fagilee",
      "fun mi", "beeni", "rara", "melo", "meloo", "daradara", "daadaa", "oorun", "aaro", "osan", "irole",
    ],
    weak: ["mi", "o", "wa", "yin", "won", "ka", "ki", "ma", "ni", "si", "ti", "ati", "tabi", "fun", "lati", "de", "lo", "gba", "je", "mu", "san", "pe", "wipe", "okan", "meji", "meta", "merin", "marun", "mefa", "meje", "mejo", "mesan", "mewa"],
  },
  pcm: {
    strong: ["abeg", "wetin", "dey", "wan", "chop", "gimme", "sabi", "no wahala", "how far", "shey", "waka", "una", "dem", "pikin", "make e", "make am", "na so"],
    weak: ["na", "oya", "sha", "abi"],
  },
};

const ENGLISH_MARKERS = [
  "the", "is", "are", "want", "need", "book", "reserve", "room", "rooms", "order", "table", "menu",
  "what", "how", "much", "please", "thanks", "thank", "yes", "no", "hello", "hi", "hey", "have",
  "can", "could", "would", "should", "you", "your", "my", "me", "we", "food", "night", "nights",
  "guests", "tomorrow", "today", "tonight", "weekend", "available", "price", "cost", "where", "when",
  "time", "checkout", "breakfast", "wifi", "parking", "total", "confirm", "cancel", "still", "takeaway",
  "dine", "delivery", "deliver", "ready", "using", "speak", "talk", "reply",
];

export function explicitLanguageRequest(rawText: string): Lang | null {
  const norm = normalizeForMatch(rawText);
  const m = norm.match(/\b(?:speak|talk|reply|answer|write|chat|continue|switch|use|in)\s+(?:to\s+|in\s+)?(hausa|igbo|yoruba|pidgin|english)\b/);
  if (m) return m[1] === "english" ? "en" : m[1] === "hausa" ? "ha" : m[1] === "igbo" ? "ig" : m[1] === "yoruba" ? "yo" : "pcm";
  const only = norm.replace(/[.!,]/g, "").trim();
  if (["hausa", "igbo", "yoruba", "pidgin", "english"].includes(only)) {
    return only === "english" ? "en" : only === "hausa" ? "ha" : only === "igbo" ? "ig" : only === "yoruba" ? "yo" : "pcm";
  }
  return null;
}

export function detectLanguage(rawText: string, prev?: Lang): Lang {
  const norm = normalizeForMatch(rawText);
  const explicit = explicitLanguageRequest(rawText);
  if (explicit) return explicit;
  if (!norm) return prev || "en";

  const scores: Record<Exclude<Lang, "en">, number> = { ha: 0, ig: 0, yo: 0, pcm: 0 };
  for (const lang of Object.keys(DETECT) as Exclude<Lang, "en">[]) {
    const table = DETECT[lang];
    scores[lang] = countHits(norm, table.strong) * 2 + countHits(norm, table.weak);
  }
  // English is the default; count its markers to allow switching back from a local language.
  const enScore = countHits(norm, ENGLISH_MARKERS) >= 3 && Math.max(scores.ha, scores.ig, scores.yo) < 2;

  let bestLang: Lang = "en";
  let bestScore = 0;
  for (const lang of ["ha", "ig", "yo", "pcm"] as Exclude<Lang, "en">[]) {
    if (scores[lang] > bestScore || (scores[lang] === bestScore && scores[lang] >= 2 && lang === prev)) {
      bestLang = lang;
      bestScore = scores[lang];
    }
  }
  if (bestScore >= 2) return bestLang;
  if (enScore) return "en";
  if (prev && prev !== "en") return prev;
  return "en";
}

// ---------------------------------------------------------------------------
// Canonicalisation: turn Hausa / Igbo / Yoruba / Pidgin into English the
// existing slot parsers understand. Dish names, prices, names are preserved.
// ---------------------------------------------------------------------------

type Rule = [RegExp, string];

const NAME_INTRO_MAP: Rule[] = [
  [/\bsunana ni\b/g, "my name is"],
  [/\bsunana\b/g, "my name is"],
  [/\baha m bu\b/g, "my name is"],
  [/\baha m\b/g, "my name is"],
  [/\boruko mi ni\b/g, "my name is"],
  [/\boruko mi\b/g, "my name is"],
];

const CANON_RULES: Rule[] = [
  // ---- Handoff phrases first (so "mutum"/"mmadu" isn't read as guests) ----
  [/\bmagana da (?:wani|mutum|mai aiki)\b/g, "speak to human"],
  [/\bina son in yi magana da wani\b/g, "speak to human"],
  [/\bkorafi\b|\bkoka\b/g, "complaint"],
  [/\bmanaja\b/g, "manager"],
  [/\bmayar (?:da )?kudi\b/g, "refund"],
  [/\bgwa (?:mmadu|onye)\b/g, "speak to human"],
  [/\bonye njikwa\b|\bmaneja\b/g, "manager"],
  [/\bmkpesa\b/g, "complaint"],
  [/\bweghachi ego\b/g, "refund"],
  [/\bsoro eniyan\b|\bba eniyan\b/g, "speak to human"],
  [/\bolori\b/g, "manager"],
  [/\bejo\b/g, "complaint"],
  [/\bda (?:wo|owo)\b/g, "refund"],
  [/\bgaggawa\b/g, "emergency"],
  [/\bmberede\b/g, "emergency"],
  [/\bpajawiri\b/g, "emergency"],

  // ---- Hausa ----
  [/\bina kwana\b|\bina wuni\b|\bbarka da (?:rana|yamma|safe)\b|\bsannu(?: da (?:rana|yamma|safe))?\b|\byaya kake\b|\byaya kike\b|\byaya kuke\b|\byaya dai\b/g, "hello"],
  [/\bbarka da zuwa\b|\bmaraba\b/g, "hello welcome"],
  [/\bina son (?:in )?shiga\b/g, "i want to book a room"],
  [/\bshiga\b/g, "check in"],
  [/\bfita\b/g, "check out"],
  [/\bkarin kumallo\b/g, "breakfast"],
  [/\bwurin ajiye motoci\b/g, "parking"],
  [/\bya isa\b/g, "that's all"],
  [/\bina son\b|\bina so\b|\bmuna son\b|\bmuna so\b/g, "i want"],
  [/\bba na son\b|\bba na so\b|\bba mu son\b|\bba mu so\b|\bban son\b/g, "i don't want"],
  [/\bna gode(?:\s+sosai)?\b|\bnagode\b|\bmun gode\b/g, "thank you"],
  [/\bdon allah\b/g, "please"],
  [/\bnawa ne\b|\bkudin nawa\b|\bnawa\b/g, "how much"],
  [/\byaushe\b/g, "when"],
  [/\byau da dare\b|\bda dare\b/g, "tonight"],
  [/\bkarshen mako\b|\bkarshen sati\b/g, "weekend"],
  [/\bgobe\b/g, "tomorrow"],
  [/\bjibi\b/g, "day after tomorrow"],
  [/\byau\b/g, "today"],
  [/\bna (?:darare|dare)\b/g, "for nights"],
  [/\bna (?:mutane|baki)\b/g, "for guests"],
  [/\bdarare\b|\bdare\b/g, "nights"],
  [/\bdakuna\b|\bdaki\b/g, "room"],
  [/\babinci\b/g, "food"],
  [/\btebur\b/g, "table"],
  [/\bmutane\b|\bbaki\b/g, "guests"],
  [/\bmutum\b/g, "guest"],
  [/\bin yi rijista\b|\byi rijista\b|\brejista\b/g, "to book"],
  [/\bsoke\b/g, "cancel"],
  [/\bba ni\b/g, "give me"],
  [/\beh\b|\bee\b|\behn\b/g, "yes"],
  [/\ba'a\b|\baa\b/g, "no"],
  [/\bmadalla\b/g, "great"],
  [/\bdomin\b/g, "for"],
  [/\bshinkafa\b/g, "rice"],
  [/\bkiwo\b|\bkaza\b/g, "chicken"],
  [/\bruwa\b/g, "water"],
  [/\blitinin\b/g, "monday"],
  [/\btalata\b/g, "tuesday"],
  [/\blaraba\b/g, "wednesday"],
  [/\balhamis\b/g, "thursday"],
  [/\bjumaa\b|\bjuma'a\b/g, "friday"],
  [/\basabar\b/g, "saturday"],
  [/\blahadi\b/g, "sunday"],
  [/\bdaya\b/g, "1"],
  [/\bbiyu\b/g, "2"],
  [/\buku\b/g, "3"],
  [/\bhudu\b/g, "4"],
  [/\bbiyar\b/g, "5"],
  [/\bshida\b/g, "6"],
  [/\bbakwai\b/g, "7"],
  [/\btakwas\b/g, "8"],
  [/\btara\b/g, "9"],
  [/\bgoma\b/g, "10"],

  // ---- Igbo ----
  [/\bkedu mgbe\b|\bmgbe ole\b/g, "when"],
  [/\bkedu(?: ka (?:i|ị) mere)?\b|\bndewo\b|\bnnoo?\b/g, "hello"],
  [/\bachoro m\b|\bacho m\b|\bachoro\b|\bacho\b|\bchoro m\b|\bchoro\b/g, "i want"],
  [/\bachoghi m\b/g, "i don't want"],
  [/\bbiko\b/g, "please"],
  [/\bdaalu(?:\s+nke ukwuu)?\b/g, "thank you"],
  [/\bego ole(?:\s+ka o bu)?\b|\bugo ole\b/g, "how much"],
  [/\bulo nkwari aku\b/g, "hotel"],
  [/\bulo\b/g, "room"],
  [/\bnri\b/g, "food"],
  [/\btebulu\b|\btebul\b/g, "table"],
  [/\bndi mmadu\b|\bmmadu\b/g, "guests"],
  [/\bndi obia\b|\bobia\b/g, "guests"],
  [/\bna\b/g, "and"],
  [/\babali\b/g, "nights"],
  [/\bechi\b/g, "tomorrow"],
  [/\btaata\b|\btaa\b/g, "today"],
  [/\bngwucha izu\b|\bizu uka\b/g, "weekend"],
  [/\bachoro m (?:ibata|icho ulo)\b/g, "i want to book a room"],
  [/\bibata\b|\bmbata\b/g, "check in"],
  [/\bopupu\b/g, "check out"],
  [/\bnri ututu\b/g, "breakfast"],
  [/\bebe idoba ugboala\b/g, "parking"],
  [/\bo zuru ezu\b/g, "that's all"],
  [/\bkagbuo\b/g, "cancel"],
  [/\bnye m\b/g, "give me"],
  [/\bmaka\b/g, "for"],
  [/\bee\b/g, "yes"],
  [/\bmba\b/g, "no"],
  [/\bodi mma\b|\bodimma\b/g, "okay"],
  [/\bosikapa\b/g, "rice"],
  [/\bmmiri\b/g, "water"],
  [/\botu\b/g, "1"],
  [/\babuo\b/g, "2"],
  [/\bato\b/g, "3"],
  [/\bano\b/g, "4"],
  [/\bise\b/g, "5"],
  [/\bisii\b/g, "6"],
  [/\basaa\b/g, "7"],
  [/\basato\b/g, "8"],
  [/\bitoolu\b/g, "9"],
  [/\biri\b/g, "10"],

  // ---- Yoruba ----
  [/\bbawo ni\b|\bbawo\b|\bekaabo\b|\bkaabo\b|\bpele\b|\be pele\b/g, "hello"],
  [/\bmo fe\b|\ba fe\b/g, "i want"],
  [/\bmi o fe\b|\bn ko fe\b/g, "i don't want"],
  [/\bjowo\b/g, "please"],
  [/\bese pupo\b|\be se\b|\bese\b/g, "thank you"],
  [/\belo ni\b|\belo\b|\bmeloo\b|\bmelo\b/g, "how much"],
  [/\byara\b/g, "room"],
  [/\bounje\b/g, "food"],
  [/\btabili\b/g, "table"],
  [/\bati\b|\bpelu\b/g, "and"],
  [/\bkan\b/g, "1"],
  [/\balejo\b/g, "guests"],
  [/\boru\b/g, "nights"],
  [/\bipari ose\b/g, "weekend"],
  [/\bola\b/g, "tomorrow"],
  [/\boni\b/g, "today"],
  [/\bmo fe (?:wole|wolo)\b/g, "i want to book a room"],
  [/\biwolo\b|\bwole\b/g, "check in"],
  [/\bijade\b/g, "check out"],
  [/\bounje aaro\b/g, "breakfast"],
  [/\bo ti to\b/g, "that's all"],
  [/\bfagilee\b|\bfagile\b/g, "cancel"],
  [/\bfun mi\b/g, "give me"],
  [/\bfun\b/g, "for"],
  [/\bbeeni\b|\bbee ni\b/g, "yes"],
  [/\brara\b/g, "no"],
  [/\biresi\b/g, "rice"],
  [/\bomi\b/g, "water"],
  [/\bokan\b/g, "1"],
  [/\bmeji\b/g, "2"],
  [/\bmeta\b/g, "3"],
  [/\bmerin\b/g, "4"],
  [/\bmarun\b/g, "5"],
  [/\bmefa\b/g, "6"],
  [/\bmeje\b/g, "7"],
  [/\bmejo\b/g, "8"],
  [/\bmesan\b/g, "9"],
  [/\bmewa\b/g, "10"],

  // ---- Nigerian Pidgin ----
  [/\bhow far\b/g, "hello"],
  [/\be don do\b|\bi don hear\b/g, "that's all"],
  [/\babeg\b/g, "please"],
  [/\bi wan\b|\bi won\b/g, "i want"],
  [/\bwetin dey(?: available)?\b|\bwetin you get\b/g, "what's on the menu"],
  [/\bwetin\b/g, "what"],
  [/\bhow much e be\b|\bhow e cost\b|\bhow much be\b/g, "how much"],
  [/\bmake e\b|\bmake am\b|\bmake it be\b/g, "make it"],
  [/\bgimme\b/g, "give me"],
  [/\bno wahala\b|\boya\b/g, "okay"],
  [/\bwaka\b/g, "go"],
  [/\bchop\b/g, "food"],
  [/\bsabi\b/g, "know"],
  [/\bdey\b/g, " "],
];

function capitalizeWords(s: string): string {
  return s
    .split(/\s+/)
    .map((w) => (w ? w.charAt(0).toUpperCase() + w.slice(1) : w))
    .join(" ");
}

function applyCanonRules(t: string): string {
  let out = t;
  for (const [re, rep] of CANON_RULES) out = out.replace(re, rep);
  // Reorder number + noun pairs picked up from local word order: "nights 2" -> "2 nights".
  out = out.replace(/\b(nights?|guests?|people|persons?|adults?|pax|water|plates?|packs?|bottles?|portions?|cups?)\s+(\d{1,3})\b/g, "$2 $1");
  out = out.replace(/\btable\s+(\d{1,2})\b/g, "table for $1");
  return out.replace(/\s+/g, " ").trim();
}

export function canonicalize(rawText: string, _lang?: Lang): string {
  let t = normalizeForMatch(rawText);
  if (!t) return "";
  for (const [re, rep] of NAME_INTRO_MAP) t = t.replace(re, rep);

  // Protect an explicitly introduced name so local words inside it aren't translated.
  const nameClause = t.match(/^(.*?)\b(my name is|name is|call me)\s+([a-z][a-z' -]{1,39})$/);
  if (nameClause) {
    const prefix = applyCanonRules(nameClause[1]);
    const name = capitalizeWords(nameClause[3].trim());
    return `${prefix} ${nameClause[2]} ${name}`.replace(/\s+/g, " ").trim();
  }
  return applyCanonRules(t);
}

// ---------------------------------------------------------------------------
// Reply localisation
// ---------------------------------------------------------------------------

const HA_RULES: Rule[] = [
  [/Hello! Welcome to Palmcourt Hotel & Kitchen — I can book a room, take a food order, reserve a table, or answer any questions\. How can I help\?/g, "Sannu! Barka da zuwa Palmcourt Hotel & Kitchen — zan iya yin rijistar ɗaki, ɗaukar odar abinci, ajiye tebur, ko amsa tambayoyinku. Yaya zan taimake ku?"],
  [/Good evening, thank you for calling Palmcourt Hotel and Kitchen\. How can I help you tonight\?/g, "Barka da yamma, na gode da kira Palmcourt Hotel and Kitchen. Yaya zan taimake ku yau da daddare?"],
  [/I can help you book a room, order food, reserve a table, or answer any questions about Palmcourt — or connect you with our team\. What would you like to do\?/g, "Zan iya yin rijistar ɗaki, ɗaukar odar abinci, ajiye tebur, ko amsa tambayoyi game da Palmcourt — ko in haɗa ku da ƙungiyarmu. Me kuke so in yi?"],
  [/I can help you book a room, order food, reserve a table, or answer questions about Palmcourt\. What would you like to do\?/g, "Zan iya yin rijistar ɗaki, ɗaukar odar abinci, ajiye tebur, ko amsa tambayoyi game da Palmcourt. Me kuke so in yi?"],
  [/You're welcome! Is there anything else I can help with\?/g, "Babu komai! Ko akwai wani abu da zan taimaka muku da shi?"],
  [/Thanks for reaching out — see you at Palmcourt!/g, "Na gode da tuntuɓar mu — sai mun haɗu a Palmcourt!"],
  [/I'm connecting you with a member of our team now — someone will reply here shortly\./g, "Ina haɗa ku da wani daga ƙungiyarmu yanzu — zai ba ku amsa nan ba da jimawa ba."],
  [/No problem — I've cancelled that order\. Anything else I can help with\?/g, "Babu matsala — na soke odar. Wani abu kuma zan taimake ku?"],
  [/Sorry, I didn't catch that\./g, "Yi haƙuri, ban gane ba."],
  [/Great choice — (Standard|Deluxe|Suite|Family) Room (\d+)\.\s*/g, "Kyakkyawan zaɓi — $1 Room $2. "],
  [/\bGreat choice\.\s*/g, "Kyakkyawan zaɓi. "],
  [/What name should I put the reservation under\?/g, "Da wane suna zan yi rijistar tebur?"],
  [/Sorry, what name should I put the booking under\?/g, "Yi haƙuri, da wane suna zan yi rijistar?"],
  [/What name should I put the booking under\?/g, "Da wane suna zan yi rijistar?"],
  [/What name should I put the order under\?/g, "Da wane suna zan yi odar?"],
  [/Which room should we deliver to\?/g, "Wane ɗaki za mu kai wa?"],
  [/When would you like to check in\?/g, "Yaushe kuke son shiga (check-in)?"],
  [/Check-out needs to be after check-in\. How many nights would you like to stay\?/g, "Fitarwa (check-out) dole ta kasance bayan shigowa. Darare nawa kuke son zama?"],
  [/How many nights would you like to stay\?/g, "Darare nawa kuke son zama?"],
  [/How many guests will be staying\?/g, "Baƙi nawa za su zauna?"],
  [/\b(Standard|Deluxe|Suite|Family) it is\.\s*/g, "$1 — "],
  [/(\d{4}-\d{2}-\d{2}) → (\d{4}-\d{2}-\d{2}) \((\d+) night[s]?\)/g, "$1 zuwa $2 (dare $3)"],
  [/Here's what's available for (\S+) to (\S+) \((\d+) night[s]?\):/g, "Ga abin da ke samuwa daga $1 zuwa $2 (darare $3):"],
  [/Which one would you like\? Reply with a number or room number\./g, "Wanne kuke so? Amsa da lamba ko lambar ɗakin."],
  [/Which one would you like\?/g, "Wanne kuke so?"],
  [/^Booked! (RSV-[A-Z0-9]+) — (?:(.+?) )?Room (\S+) for (.+?), (\d{4}-\d{2}-\d{2}) to (\d{4}-\d{2}-\d{2}) \((\d+) night[s]?, (\d+) guest[s]?\)\. Total: ([^.]+)\. We look forward to welcoming you to Palmcourt\.$/,
    "An yi rijista! $1 — $2 Room $3 don $4, daga $5 zuwa $6 (darare $7, baƙi $8). Jimillar: $9. Muna sa ran maraba da ku a Palmcourt."],
  [/^You're all set — reference (\S+), (?:(.+?) )?Room (\S+) from (\S+) to (\S+), total ([^.]+)\. I'll send your confirmation by WhatsApp shortly\.$/,
    "An gama — lambar $1, $2 Room $3 daga $4 zuwa $5, jimillar $6. Zan aiko muku da tabbaci a WhatsApp nan ba da jimawa ba."],
  [/^Thanks, (.+?) — noted\. /g, "Na gode, $1. "],
  [/Updated\./g, "An sabunta."],
  [/Added\./g, "An ƙara."],
  [/Would you like that for dine-in, takeaway, or room service\?/g, "Kuna so a ci a ciki (dine-in), a ɗauka (takeaway), ko a kai ɗakinku (room service)?"],
  [/Just to confirm — shall I place the order\? Reply yes to confirm or cancel to change it\./g, "Don tabbatarwa — in sa odar? Amsa da eh don tabbatarwa ko soke don canzawa."],
  [/Shall I place the order\?/g, "In sa odar?"],
  [/^Order confirmed! (ORD-[A-Z0-9]+) — (.+?)\. Total: ([^.]+)\./g, "An tabbatar da oda! $1 — $2. Jimillar: $3."],
  [/It'll be ready for pickup in about (\d+) minutes\./g, "Zai shirya don ɗauka cikin kusan minti $1."],
  [/It'll be ready in about (\d+) minutes\./g, "Zai shirya cikin kusan minti $1."],
  [/We'll deliver it to Room (\w+) in about (\d+) minutes\./g, "Za mu kai shi Dakin $1 cikin kusan minti $2."],
  [/What day would you like to reserve the table for\?/g, "Wace rana kuke son ajiye tebur?"],
  [/What time would you like to book\?/g, "Ƙarfe nawa kuke son yin rijista?"],
  [/How many people will be dining\?/g, "Mutum nawa za su ci abinci?"],
  [/^Table confirmed! (\S+) — (.+?) for (\d+) guest[s]? at (\S+) on (\S+) under (.+?)\. See you at Palmcourt\.$/,
    "An tabbatar da tebur! $1 — $2 don mutum $3 da ƙarfe $4 a ranar $5 a sunan $6. Sai mun haɗu a Palmcourt."],
  [/^Your table is confirmed — (.+?) for (\d+) at (\S+) on (\S+), reference (\S+)\. We look forward to seeing you\.$/,
    "An tabbatar da teburinku — $1 don mutum $2 da ƙarfe $3 a ranar $4, lamba $5. Muna sa ran ganinku."],
  [/Sorry, we're fully booked for (\d+) at (\S+) on (\S+)\. Would you like to try a different time\?/g, "Yi haƙuri, mun cika wuri don mutum $1 da ƙarfe $2 a ranar $3. Kuna son gwada wani lokaci?"],
  [/Here's what's cooking at Palmcourt:/g, "Ga abin da muke dafawa a Palmcourt:"],
  [/Just tell me what you'd like — for example, "2 jollof rice and 1 Chapman"\./g, "Kawai gaya mini abin da kuke so — misali, \"2 jollof rice and 1 Chapman\"."],
  [/Here are our nightly rates:/g, "Ga farashin ɗakunanmu na dare:"],
  [/Check-in is from 2:00 PM and check-out is 12:00 noon\./g, "Shigowa daga ƙarfe 2:00 na rana, fitarwa ƙarfe 12:00 na rana."],
  [/Would you like me to check availability for your dates\?/g, "Kuna son in duba samuwa don kwanakinku?"],
  [/Want me to check availability for your dates\?/g, "Kuna son in duba samuwa don kwanakinku?"],
  [/ per night/g, " kowane dare"],
  [/\/night/g, "/dare"],
  [/ rooms are /g, " dakuna suna "],
  [/ total\b/g, " duka"],
];

const IG_RULES: Rule[] = [
  [/Hello! Welcome to Palmcourt Hotel & Kitchen — I can book a room, take a food order, reserve a table, or answer any questions\. How can I help\?/g, "Ndewo! Nnọọ na Palmcourt Hotel & Kitchen — enwere m ike ịdebanye ụlọ, ịnara order nri, idebe tebụl, ma ọ bụ zaa ajụjụ ọ bụla. Kedu ka m ga-enyere gị aka?"],
  [/Good evening, thank you for calling Palmcourt Hotel and Kitchen\. How can I help you tonight\?/g, "Ezigbo mgbede, daalụ maka ịkpọ Palmcourt Hotel and Kitchen. Kedu ka m ga-enyere gị aka n'abalị a?"],
  [/I can help you book a room, order food, reserve a table, or answer any questions about Palmcourt — or connect you with our team\. What would you like to do\?/g, "Enwere m ike ịdebanye gị ụlọ, inye ihe oriri, idebe tebụl, ma ọ bụ zaa ajụjụ banyere Palmcourt — ma ọ bụ jikọọ gị na ndị otu anyị. Gịnị ka ị chọrọ ka m mee?"],
  [/I can help you book a room, order food, reserve a table, or answer questions about Palmcourt\. What would you like to do\?/g, "Enwere m ike ịdebanye gị ụlọ, inye ihe oriri, idebe tebụl, ma ọ bụ zaa ajụjụ banyere Palmcourt. Gịnị ka ị chọrọ ka m mee?"],
  [/You're welcome! Is there anything else I can help with\?/g, "Ọ dị mma! Ọ dị ihe ọzọ m ga-enyere gị aka?"],
  [/Thanks for reaching out — see you at Palmcourt!/g, "Daalụ maka ịkpọtụrụ anyị — ka anyị hụ na Palmcourt!"],
  [/I'm connecting you with a member of our team now — someone will reply here shortly\./g, "Ana m ejikọ gị na onye otu anyị ugbu a — ha ga-aza gị ebe a n'oge na-adịghị anya."],
  [/No problem — I've cancelled that order\. Anything else I can help with\?/g, "Ọ dị mma — akagburu m order ahụ. Ọ dị ihe ọzọ m ga-enyere gị aka?"],
  [/Sorry, I didn't catch that\./g, "Ndo, aghọtaghị m nke ahụ."],
  [/Great choice — (Standard|Deluxe|Suite|Family) Room (\d+)\.\s*/g, "Ezigbo nhọrọ — $1 Room $2. "],
  [/\bGreat choice\.\s*/g, "Ezigbo nhọrọ. "],
  [/What name should I put the reservation under\?/g, "Kedu aha ka m debanye tebụl ahụ?"],
  [/Sorry, what name should I put the booking under\?/g, "Ndo, kedu aha ka m debanye ya?"],
  [/What name should I put the booking under\?/g, "Kedu aha ka m debanye ya?"],
  [/What name should I put the order under\?/g, "Kedu aha ka m debanye order ahụ?"],
  [/Which room should we deliver to\?/g, "Kedu ụlọ anyị ga-ebugara gị ya?"],
  [/When would you like to check in\?/g, "Kedu mgbe ị chọrọ ịbata (check-in)?"],
  [/Check-out needs to be after check-in\. How many nights would you like to stay\?/g, "Ọpụpụ ga-abụrịrị mgbe mbata gasịrị. Abalị ole ka ị chọrọ ịnọ?"],
  [/How many nights would you like to stay\?/g, "Abalị ole ka ị chọrọ ịnọ?"],
  [/How many guests will be staying\?/g, "Ndị ọbịa ole ga-anọ?"],
  [/\b(Standard|Deluxe|Suite|Family) it is\.\s*/g, "$1 — "],
  [/(\d{4}-\d{2}-\d{2}) → (\d{4}-\d{2}-\d{2}) \((\d+) night[s]?\)/g, "$1 ruo $2 (abalị $3)"],
  [/Here's what's available for (\S+) to (\S+) \((\d+) night[s]?\):/g, "Nke a bụ ihe dị maka $1 ruo $2 (abalị $3):"],
  [/Which one would you like\? Reply with a number or room number\./g, "Nke ole ka ị chọrọ? Zaa na nọmba ma ọ bụ nọmba ụlọ."],
  [/Which one would you like\?/g, "Nke ole ka ị chọrọ?"],
  [/^Booked! (RSV-[A-Z0-9]+) — (?:(.+?) )?Room (\S+) for (.+?), (\d{4}-\d{2}-\d{2}) to (\d{4}-\d{2}-\d{2}) \((\d+) night[s]?, (\d+) guest[s]?\)\. Total: ([^.]+)\. We look forward to welcoming you to Palmcourt\.$/,
    "Edebanyela! $1 — $2 Room $3 maka $4, $5 ruo $6 (abalị $7, ndị ọbịa $8). Ngụkọta: $9. Anyị na-atụ anya ịnabata gị na Palmcourt."],
  [/^You're all set — reference (\S+), (?:(.+?) )?Room (\S+) from (\S+) to (\S+), total ([^.]+)\. I'll send your confirmation by WhatsApp shortly\.$/,
    "Ọ dịla — nọmba $1, $2 Room $3 site $4 ruo $5, ngụkọta $6. M ga-ezite gị nkwenye na WhatsApp n'oge na-adịghị anya."],
  [/^Thanks, (.+?) — noted\. /g, "Daalụ, $1. "],
  [/Updated\./g, "Emegharịrị ya."],
  [/Added\./g, "Agbakwunyere ya."],
  [/Would you like that for dine-in, takeaway, or room service\?/g, "Ị ga-achọ ya maka dine-in, takeaway, ka anyị bugara gị n'ụlọ (room service)?"],
  [/Just to confirm — shall I place the order\? Reply yes to confirm or cancel to change it\./g, "Iji kwado — ka m tinye order ahụ? Zaa ee iji kwado ma ọ bụ kagbuo iji gbanwee ya."],
  [/Shall I place the order\?/g, "Ka m tinye order ahụ?"],
  [/^Order confirmed! (ORD-[A-Z0-9]+) — (.+?)\. Total: ([^.]+)\./g, "Ekwenyere order! $1 — $2. Ngụkọta: $3."],
  [/It'll be ready for pickup in about (\d+) minutes\./g, "Ọ ga-adị njikere maka iburu ihe dị ka nkeji $1."],
  [/It'll be ready in about (\d+) minutes\./g, "Ọ ga-adị njikere n'ihe dị ka nkeji $1."],
  [/We'll deliver it to Room (\w+) in about (\d+) minutes\./g, "Anyị ga-ebugara gị ya n'Ụlọ $1 n'ihe dị ka nkeji $2."],
  [/What day would you like to reserve the table for\?/g, "Kedu ụbọchị ị chọrọ idebe tebụl ahụ?"],
  [/What time would you like to book\?/g, "Kedu elekere ị chọrọ idebe ya?"],
  [/How many people will be dining\?/g, "Mmadu ole ka ha ga-eri nri?"],
  [/^Table confirmed! (\S+) — (.+?) for (\d+) guest[s]? at (\S+) on (\S+) under (.+?)\. See you at Palmcourt\.$/,
    "Ekwenyere tebụl! $1 — $2 maka mmadu $3 n'elekere $4 n'ụbọchị $5 n'aha $6. Ka anyị hụ na Palmcourt."],
  [/^Your table is confirmed — (.+?) for (\d+) at (\S+) on (\S+), reference (\S+)\. We look forward to seeing you\.$/,
    "Ekwenyere tebụl gị — $1 maka mmadu $2 n'elekere $3 n'ụbọchị $4, nọmba $5. Anyị na-atụ anya ịhụ gị."],
  [/Sorry, we're fully booked for (\d+) at (\S+) on (\S+)\. Would you like to try a different time\?/g, "Ndo, anyị ezughị ezu maka mmadu $1 n'elekere $2 n'ụbọchị $3. Ị chọrọ ịnwale oge ọzọ?"],
  [/Here's what's cooking at Palmcourt:/g, "Nke a bụ ihe anyị na-esi na Palmcourt:"],
  [/Just tell me what you'd like — for example, "2 jollof rice and 1 Chapman"\./g, "Gwa m naanị ihe ị chọrọ — dịka ọmụmaatụ, \"2 jollof rice and 1 Chapman\"."],
  [/Here are our nightly rates:/g, "Nke a bụ ọnụ ahịa ụlọ anyị kwa abalị:"],
  [/Check-in is from 2:00 PM and check-out is 12:00 noon\./g, "Ndebanye mbata bụ site na 2:00 PM, ọpụpụ bụ 12:00 ehihie."],
  [/Would you like me to check availability for your dates\?/g, "Ị chọrọ ka m lelee ohere maka ụbọchị gị?"],
  [/Want me to check availability for your dates\?/g, "Ị chọrọ ka m lelee ohere maka ụbọchị gị?"],
  [/ per night/g, " kwa abalị"],
  [/\/night/g, "/abalị"],
  [/ rooms are /g, " ụlọ dị "],
  [/ total\b/g, " ngụkọta"],
];

const YO_RULES: Rule[] = [
  [/Hello! Welcome to Palmcourt Hotel & Kitchen — I can book a room, take a food order, reserve a table, or answer any questions\. How can I help\?/g, "Ẹ káàbọ̀! Ẹ káàbọ̀ sí Palmcourt Hotel & Kitchen — mo lè ṣe ìforúkọsílẹ̀ yàrá, gba àṣẹ oúnjẹ, pa tábìlì mọ́, tàbí dá àwọn ìbéèrè lóhùn. Báwo ni mo lè ràn yín lọ́wọ́?"],
  [/Good evening, thank you for calling Palmcourt Hotel and Kitchen\. How can I help you tonight\?/g, "Ẹ káàárọ̀ ọjọ́, ẹ ṣé fún pípe Palmcourt Hotel and Kitchen. Báwo ni mo lè ràn yín lọ́wọ́ lálẹ́ yìí?"],
  [/I can help you book a room, order food, reserve a table, or answer any questions about Palmcourt — or connect you with our team\. What would you like to do\?/g, "Mo lè ṣe ìforúkọsílẹ̀ yàrá, gba àṣẹ oúnjẹ, pa tábìlì mọ́, tàbí dá àwọn ìbéèrè nípa Palmcourt lóhùn — tàbí so yín mọ́ ẹgbẹ́ wa. Kí ni ẹ fẹ́ kí n ṣe?"],
  [/I can help you book a room, order food, reserve a table, or answer questions about Palmcourt\. What would you like to do\?/g, "Mo lè ṣe ìforúkọsílẹ̀ yàrá, gba àṣẹ oúnjẹ, pa tábìlì mọ́, tàbí dá àwọn ìbéèrè nípa Palmcourt lóhùn. Kí ni ẹ fẹ́ kí n ṣe?"],
  [/You're welcome! Is there anything else I can help with\?/g, "Kò tọ́pẹ́! Ṣé ohun mìíràn wà tí mo lè ràn yín lọ́wọ́?"],
  [/Thanks for reaching out — see you at Palmcourt!/g, "Ẹ ṣé fún kàn sí wa — a ó rí yín ní Palmcourt!"],
  [/I'm connecting you with a member of our team now — someone will reply here shortly\./g, "Mo ń sopọ̀ yín mọ́ ọmọ ẹgbẹ́ wa báyìí — ẹnìkan yóò dá yín lóhùn níbí láìpẹ́."],
  [/No problem — I've cancelled that order\. Anything else I can help with\?/g, "Kò sí wàhálà — mo ti fagile àṣẹ náà. Ṣé ohun mìíràn mo lè ṣe fún yín?"],
  [/Sorry, I didn't catch that\./g, "Má bínú, kò yé mi."],
  [/Great choice — (Standard|Deluxe|Suite|Family) Room (\d+)\.\s*/g, "Yíyàn tó dára — $1 Room $2. "],
  [/\bGreat choice\.\s*/g, "Yíyàn tó dára. "],
  [/What name should I put the reservation under\?/g, "Orúkọ wo ni màá fi ṣe ìforúkọsílẹ̀ tábìlì náà?"],
  [/Sorry, what name should I put the booking under\?/g, "Má bínú, orúkọ wo ni màá fi ṣe ìforúkọsílẹ̀ náà?"],
  [/What name should I put the booking under\?/g, "Orúkọ wo ni màá fi ṣe ìforúkọsílẹ̀ náà?"],
  [/What name should I put the order under\?/g, "Orúkọ wo ni màá fi ṣe àṣẹ náà?"],
  [/Which room should we deliver to\?/g, "Yàrá wo ni a ó gbé e sí?"],
  [/When would you like to check in\?/g, "Ìgbà wo ni ẹ fẹ́ wọlé (check-in)?"],
  [/Check-out needs to be after check-in\. How many nights would you like to stay\?/g, "Ìjáde gbọdọ̀ wà lẹ́yìn ìwọlé. Orù mélòó ni ẹ fẹ́ dúró?"],
  [/How many nights would you like to stay\?/g, "Orù mélòó ni ẹ fẹ́ dúró?"],
  [/How many guests will be staying\?/g, "Àlejò mélòó ni yóò wà?"],
  [/\b(Standard|Deluxe|Suite|Family) it is\.\s*/g, "$1 — "],
  [/(\d{4}-\d{2}-\d{2}) → (\d{4}-\d{2}-\d{2}) \((\d+) night[s]?\)/g, "$1 sí $2 (orù $3)"],
  [/Here's what's available for (\S+) to (\S+) \((\d+) night[s]?\):/g, "Èyí ni ó wà fún $1 sí $2 (orù $3):"],
  [/Which one would you like\? Reply with a number or room number\./g, "Èwo ni ẹ fẹ́? Dáńsí ní nọ́mbà tàbí nọ́mbà yàrá."],
  [/Which one would you like\?/g, "Èwo ni ẹ fẹ́?"],
  [/^Booked! (RSV-[A-Z0-9]+) — (?:(.+?) )?Room (\S+) for (.+?), (\d{4}-\d{2}-\d{2}) to (\d{4}-\d{2}-\d{2}) \((\d+) night[s]?, (\d+) guest[s]?\)\. Total: ([^.]+)\. We look forward to welcoming you to Palmcourt\.$/,
    "A ti ṣe ìforúkọsílẹ̀! $1 — $2 Room $3 fún $4, $5 sí $6 (orù $7, àlejò $8). Àpapọ̀: $9. A ń retí ìkíni yín ní Palmcourt."],
  [/^You're all set — reference (\S+), (?:(.+?) )?Room (\S+) from (\S+) to (\S+), total ([^.]+)\. I'll send your confirmation by WhatsApp shortly\.$/,
    "Ó ti ṣetán — nọ́mbà $1, $2 Room $3 láti $4 sí $5, àpapọ̀ $6. Màá fi ìmúdájú ránṣẹ́ sí yín ní WhatsApp láìpẹ́."],
  [/^Thanks, (.+?) — noted\. /g, "Ẹ ṣé, $1. "],
  [/Updated\./g, "A ti ṣe àtúnṣe."],
  [/Added\./g, "A ti fi kún un."],
  [/Would you like that for dine-in, takeaway, or room service\?/g, "Ṣé ẹ fẹ́ ẹ jẹun níbí (dine-in), kí ẹ gbé lọ (takeaway), tàbí kí a mú un wá sí yàrá yín (room service)?"],
  [/Just to confirm — shall I place the order\? Reply yes to confirm or cancel to change it\./g, "Láti jẹ́ kí ó dájú — ṣé kí n fi àṣẹ náà ránṣẹ́? Dáńsí bẹ́ẹ̀ ni láti fọwọ́sí tàbí fagilé láti yí i padà."],
  [/Shall I place the order\?/g, "Ṣé kí n fi àṣẹ náà ránṣẹ́?"],
  [/^Order confirmed! (ORD-[A-Z0-9]+) — (.+?)\. Total: ([^.]+)\./g, "A ti fọwọ́sí àṣẹ! $1 — $2. Àpapọ̀: $3."],
  [/It'll be ready for pickup in about (\d+) minutes\./g, "Yóò ṣetán fún gbígbé ní nǹkan bí ìṣẹ́jú $1."],
  [/It'll be ready in about (\d+) minutes\./g, "Yóò ṣetán ní nǹkan bí ìṣẹ́jú $1."],
  [/We'll deliver it to Room (\w+) in about (\d+) minutes\./g, "A ó gbé e lọ sí Yàrá $1 ní nǹkan bí ìṣẹ́jú $2."],
  [/What day would you like to reserve the table for\?/g, "Ọjọ́ wo ni ẹ fẹ́ pa tábìlì mọ́ fún?"],
  [/What time would you like to book\?/g, "Agogo mélòó ni ẹ fẹ́ ìforúkọsílẹ̀?"],
  [/How many people will be dining\?/g, "Énìyàn mélòó ni yóò jẹun?"],
  [/^Table confirmed! (\S+) — (.+?) for (\d+) guest[s]? at (\S+) on (\S+) under (.+?)\. See you at Palmcourt\.$/,
    "A ti fọwọ́sí tábìlì! $1 — $2 fún àlejò $3 ní agogo $4 lójọ́ $5 lórúkọ $6. A ó rí yín ní Palmcourt."],
  [/^Your table is confirmed — (.+?) for (\d+) at (\S+) on (\S+), reference (\S+)\. We look forward to seeing you\.$/,
    "A ti fọwọ́sí tábìlì yín — $1 fún $2 ní agogo $3 lójọ́ $4, nọ́mbà $5. A ń retí ìrí yín."],
  [/Sorry, we're fully booked for (\d+) at (\S+) on (\S+)\. Would you like to try a different time\?/g, "Má bínú, a kún fún $1 ní agogo $2 lójọ́ $3. Ṣé ẹ fẹ́ gbìyànjú àkókò mìíràn?"],
  [/Here's what's cooking at Palmcourt:/g, "Èyí ni a ń sè ní Palmcourt:"],
  [/Just tell me what you'd like — for example, "2 jollof rice and 1 Chapman"\./g, "Kan sọ ohun tí ẹ fẹ́ — fún àpẹẹrẹ, \"2 jollof rice and 1 Chapman\"."],
  [/Here are our nightly rates:/g, "Ìwọ̀nyí ni owó yàrá wa lórù:"],
  [/Check-in is from 2:00 PM and check-out is 12:00 noon\./g, "Ìwọlé bẹ̀rẹ̀ láti 2:00 PM, ìjáde sì wà ní 12:00 ọ̀sán."],
  [/Would you like me to check availability for your dates\?/g, "Ṣé ẹ fẹ́ kí n wo bóyá yàrá wà fún àwọn ọjọ́ yín?"],
  [/Want me to check availability for your dates\?/g, "Ṣé ẹ fẹ́ kí n wo bóyá yàrá wà fún àwọn ọjọ́ yín?"],
  [/ per night/g, " lórù"],
  [/\/night/g, "/lórù"],
  [/ rooms are /g, " yàrá jẹ́ "],
  [/ total\b/g, " àpapọ̀"],
];

const PCM_RULES: Rule[] = [
  [/Hello! Welcome to Palmcourt Hotel & Kitchen — I can book a room, take a food order, reserve a table, or answer any questions\. How can I help\?/g, "How far! Welcome to Palmcourt Hotel & Kitchen — I fit book room, collect food order, reserve table, or answer any question. Wetin I fit do for you?"],
  [/You're welcome! Is there anything else I can help with\?/g, "No wahala! Anything else I fit help you with?"],
  [/Thanks for reaching out — see you at Palmcourt!/g, "Thanks for reaching out — see you at Palmcourt!"],
  [/I'm connecting you with a member of our team now — someone will reply here shortly\./g, "I dey connect you to our team now — somebody go reply you here sharp sharp."],
  [/No problem — I've cancelled that order\. Anything else I can help with\?/g, "No wahala — I don cancel that order. Anything else?"],
];

export function localizeReply(reply: string, lang: Lang, _channel?: "whatsapp" | "voice"): string {
  if (!reply || lang === "en") return reply;
  const rules = lang === "ha" ? HA_RULES : lang === "ig" ? IG_RULES : lang === "yo" ? YO_RULES : PCM_RULES;
  let out = reply;
  for (const [re, rep] of rules) out = out.replace(re, rep);
  return out;
}

// ---------------------------------------------------------------------------
// FAQ localisation (keyed on the seeded FAQ question)
// ---------------------------------------------------------------------------

type FaqKey = "checkin" | "wifi" | "parking" | "hours" | "breakfast" | "payment" | "cancel" | "pets" | "contact";

function faqKey(question: string): FaqKey | null {
  const q = question.toLowerCase();
  if (q.includes("check-in")) return "checkin";
  if (q.includes("wi-fi") || q.includes("wifi")) return "wifi";
  if (q.includes("parking")) return "parking";
  if (q.includes("restaurant opening") || q.includes("hours")) return "hours";
  if (q.includes("breakfast")) return "breakfast";
  if (q.includes("payment")) return "payment";
  if (q.includes("cancellation")) return "cancel";
  if (q.includes("pets")) return "pets";
  if (q.includes("contact") || q.includes("front desk")) return "contact";
  return null;
}

const FAQ_LOCAL: Record<Exclude<Lang, "en" | "pcm">, Record<FaqKey, string>> = {
  ha: {
    checkin: "Shigowa (check-in) yana farawa daga ƙarfe 2:00 na rana, fitarwa (check-out) kuma ƙarfe 12:00 na rana. Ana iya shigowa da wuri ko fita a makare gwargwadon samuwa.",
    wifi: "Kyauta kyakkyawar Wi-Fi tana samuwa a kowane ɗaki da wuraren jama'a. Ana ba baƙi sunan hanyar sadarwa da kalmar sirri lokacin shigowa.",
    parking: "Akwai wurin ajiye motoci kyauta mai tsaro a wurin, tare da jami'an tsaro 24/7 a ƙofar.",
    hours: "Ana hidimar karin kumallo daga 6:30–11:00 AM, abincin rana 12:00–4:00 PM da abincin yamma 6:30–10:30 PM kullum. Room service yana aiki har 10:00 PM.",
    breakfast: "Karin kumallo yana cikin farashin baƙi na ɗaki a yawancin kuɗi kuma ana ba da shi a gidan abinci daga 6:30 zuwa 11:00 AM. Cikakken karin kumallon Palmcourt ₦9,500 ne ga waɗanda ba mazauna ba.",
    payment: "Muna karɓar canjin banki, kati, da kuɗi. Ana iya aiko muku da hanyar biya ta WhatsApp don rijistar ɗaki.",
    cancel: "Ana iya sokewa kyauta har awanni 24 kafin shigowa. Sokewar bayan haka ana biyan kuɗin dare ɗaya. Rijistar tebur kyauta ce a soke.",
    pets: "Ba a yarda da dabbobi a ɗakunan baƙi, sai dai dabbobin taimako da aka yi wa rijista.",
    contact: "Kuna iya tuntuɓar front desk a +234 803 111 2202 ko ku tambaye ni a nan kowane lokaci.",
  },
  ig: {
    checkin: "Ndebanye mbata (check-in) na-amalite n'elekere 2:00 nke ehihie, ọpụpụ (check-out) bụ n'elekere 12:00 nke ehihie. Enwere ike ịhazi mbata n'oge ma ọ bụ ọpụpụ na mbubreyo dabere na ohere.",
    wifi: "Enwere Wi-Fi ọsọ ọsọ n'efu n'ọnụ ụlọ niile na ebe ọha. A na-enye ndị ọbịa aha netwọk na paswọọdụ mgbe ha batara.",
    parking: "Enwere ebe ịdọba ụgbọala n'efu ma dị nchebe na saịtị ahụ, yana nchekwa 24/7 n'ọnụ ụzọ.",
    hours: "A na-enye nri ụtụtụ 6:30–11:00 AM, nri ehihie 12:00–4:00 PM na nri abalị 6:30–10:30 PM kwa ụbọchị. Room service dị ruo 10:00 PM.",
    breakfast: "A na-agụnye nri ụtụtụ maka ndị nọ n'ọnụ ụlọ n'ọtụtụ ọnụ ahịa ma na-enye ya na ụlọ oriri site 6:30 ruo 11:00 AM. Full Palmcourt Breakfast bụ ₦9,500 maka ndị na-anọghị n'ụlọ.",
    payment: "Anyị na-anabata ụgwọ banki, kaadị na ego nkịtị. Enwere ike izipu njikọ ịkwụ ụgwọ site na WhatsApp maka ndeba ụlọ.",
    cancel: "Enwere ike ịkagbu n'efu ruo awa 24 tupu mbata. Ịkagbu mgbe e mesịrị na-akwụ ụgwọ otu abalị. Ndebe tebụl n'efu ịkagbu.",
    pets: "A naghị anabata anụ ụlọ n'ọnụ ụlọ ọbịa, belụsọ anụ enyemaka edebanyere aha.",
    contact: "Ị nwere ike ịkpọ front desk na +234 803 111 2202 ma ọ bụ jụọ m ebe a oge ọ bụla.",
  },
  yo: {
    checkin: "Ìwọlé (check-in) bẹ̀rẹ̀ láti agogo 2:00 PM, ìjáde (check-out) sì wà ní agogo 12:00 ọ̀sán. A lè ṣètò ìwọlé kíákíá tàbí ìjáde pẹ́ẹ́pẹ̀ẹ́ tó bá yá.",
    wifi: "Wi-Fi ọ̀fẹ́ tó yá gágá wà ní gbogbo yàrá àti àwọn ibi gbangba. Àwọn àlejò máa ń gba orúkọ nẹ́tíwọ́ọ̀kì àti ọ̀rọ̀ ìpamọ́ nígbà ìwọlé.",
    parking: "Ibi ìgbélé kọ̀ọ̀kọ̀ ọ̀fẹ́ tó ní ààbò wà níbí, pẹ̀lú àbòjú 24/7 ní ẹnubodè.",
    hours: "A máa ń pèsè oúnjẹ àárọ̀ 6:30–11:00 AM, oúnjẹ ọ̀sán 12:00–4:00 PM àti oúnjẹ alẹ́ 6:30–10:30 PM lójúmọ́. Room service wà títí di 10:00 PM.",
    breakfast: "Oúnjẹ àárọ̀ wà nínú owó àwọn àlejò yàrá ní ọ̀pọ̀ ìgbà, a sì ń pèsè rẹ̀ ní ilé oúnjẹ láti 6:30 sí 11:00 AM. Full Palmcourt Breakfast jẹ́ ₦9,500 fún àwọn tí kì í ṣe àlejò.",
    payment: "A gbà ìsanwó banki, káàdì àti owó. A lè fi ọ̀nà ìsanwó ránṣẹ́ nípasẹ̀ WhatsApp fún ìforúkọsílẹ̀ yàrá.",
    cancel: "A lè fagilé ọ̀fẹ́ ní wákàtí 24 kí ìwọlé tó dé. Fífagilé lẹ́yìn náà máa ń ná owó orù kan. Ìforúkọsílẹ̀ tábìlì kò ná owó láti fagilé.",
    pets: "A kì í gba ẹranko sinmi ní yàrá àlejò, àyàfi ẹranko ìrànlọ́wọ́ tó forúkọsílẹ̀.",
    contact: "Ẹ lè pe front desk ní +234 803 111 2202 tàbí béèrè lọ́wọ́ mi níbí nígbàkigbà.",
  },
};

export function localizeFaq(question: string | null | undefined, answer: string, lang: Lang): string {
  if (lang === "en" || lang === "pcm") return answer;
  const key = question ? faqKey(question) : null;
  if (!key) return answer;
  return FAQ_LOCAL[lang][key] || answer;
}
