import { test, expect, beforeAll } from "bun:test";

process.env.DB_PATH = `/tmp/palmcourt-test-social-${Date.now()}-${Math.random().toString(36).slice(2)}.db`;

const { seedDatabase } = await import("../db");
await seedDatabase();
const { fetchHandler } = await import("../server");
const { tickSocialScheduler, generateContent, generateIdeas } = await import("../social/generator");

let token = "";

async function api(path: string, opts: { method?: string; body?: any } = {}) {
  const res = await fetchHandler(
    new Request(`http://localhost${path}`, {
      method: opts.method || "GET",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    }),
  );
  let data: any = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  return { status: res.status, data };
}

beforeAll(async () => {
  const res = await fetchHandler(
    new Request("http://localhost/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "staff@palmcourt.demo", password: "demo1234" }),
    }),
  );
  const data: any = await res.json();
  token = data.token;
  expect(token).toBeTruthy();
});

test("generate returns branded caption, hashtags and inline SVG data URL media", async () => {
  const r = await api("/api/social/generate", {
    method: "POST",
    body: { platform: "instagram", topic: "Weekend brunch at Palmcourt" },
  });
  expect(r.status).toBe(200);
  expect(typeof r.data.caption).toBe("string");
  expect(r.data.caption.length).toBeGreaterThan(20);
  expect(typeof r.data.hashtags).toBe("string");
  expect(r.data.hashtags).toContain("#");
  expect(r.data.hashtags.trim().startsWith("#")).toBe(true);
  expect(["image", "story", "carousel"]).toContain(r.data.format);
  expect(typeof r.data.media_prompt).toBe("string");
  expect(r.data.media_prompt.length).toBeGreaterThan(10);
  expect(r.data.media.startsWith("data:image/svg+xml;charset=utf-8,")).toBe(true);
  expect(decodeURIComponent(r.data.media)).toContain("<svg");
  expect(decodeURIComponent(r.data.media)).toContain("PALMCOURT");

  const tt = await api("/api/social/generate", {
    method: "POST",
    body: { platform: "tiktok", topic: "Suya night" },
  });
  expect(tt.status).toBe(200);
  expect(tt.data.format).toBe("reel");

  const ideas = await api("/api/social/ideas?platform=instagram&count=4");
  expect(ideas.status).toBe(200);
  expect(Array.isArray(ideas.data.ideas)).toBe(true);
  expect(ideas.data.ideas.length).toBe(4);
  for (const idea of ideas.data.ideas) {
    expect(typeof idea.topic).toBe("string");
    expect(typeof idea.hook).toBe("string");
    expect(typeof idea.format).toBe("string");
  }

  // direct generator sanity
  const direct = await generateContent({ platform: "tiktok", kind: "jollof" });
  expect(direct.media.startsWith("data:image/svg+xml;charset=utf-8,")).toBe(true);
  expect(generateIdeas("tiktok", 2).every((i) => i.format === "reel")).toBe(true);
});

test("create post returns draft with parsed metrics and audits", async () => {
  const r = await api("/api/social/posts", {
    method: "POST",
    body: {
      platform: "instagram",
      format: "image",
      topic: "Test draft",
      caption: "A warm evening on the Palmcourt terrace.",
      hashtags: "#PalmcourtLagos #LagosEats",
      media_prompt: "Terrace at dusk",
      media: "data:image/svg+xml;charset=utf-8,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%3E%3C%2Fsvg%3E",
    },
  });
  expect(r.status).toBe(201);
  expect(r.data.post.id).toBeGreaterThan(0);
  expect(r.data.post.status).toBe("draft");
  expect(r.data.post.metrics).toBeNull();
  expect(r.data.post.created_by).toBeTruthy();

  // scheduled_at in the future with no status defaults to scheduled
  const future = new Date(Date.now() + 86400000).toISOString();
  const r2 = await api("/api/social/posts", {
    method: "POST",
    body: {
      platform: "tiktok",
      format: "reel",
      caption: "Future scheduled post",
      scheduled_at: future,
    },
  });
  expect(r2.status).toBe(201);
  expect(r2.data.post.status).toBe("scheduled");
  expect(r2.data.post.scheduled_at).toBeTruthy();
});

test("status transitions pending_approval -> scheduled -> published with metrics", async () => {
  const created = await api("/api/social/posts", {
    method: "POST",
    body: {
      platform: "instagram",
      format: "image",
      topic: "Transition test",
      caption: "Testing the social approvals flow.",
      hashtags: "#PalmcourtLagos",
    },
  });
  expect(created.status).toBe(201);
  const id = created.data.post.id;

  const pending = await api(`/api/social/posts/${id}`, {
    method: "PATCH",
    body: { status: "pending_approval" },
  });
  expect(pending.status).toBe(200);
  expect(pending.data.post.status).toBe("pending_approval");

  const scheduled = await api(`/api/social/posts/${id}`, {
    method: "PATCH",
    body: { status: "scheduled" },
  });
  expect(scheduled.status).toBe(200);
  expect(scheduled.data.post.status).toBe("scheduled");
  expect(scheduled.data.post.scheduled_at).toBeTruthy();
  expect(new Date(scheduled.data.post.scheduled_at).getTime()).toBeGreaterThan(Date.now());

  const published = await api(`/api/social/posts/${id}/publish`, { method: "POST" });
  expect(published.status).toBe(200);
  expect(published.data.post.status).toBe("published");
  expect(published.data.post.published_at).toBeTruthy();
  const m = published.data.post.metrics;
  expect(m).toBeTruthy();
  expect(m.reach).toBeGreaterThanOrEqual(1500);
  expect(m.reach).toBeLessThanOrEqual(20000);
  expect(m.likes / m.reach).toBeGreaterThanOrEqual(0.035);
  expect(m.likes / m.reach).toBeLessThanOrEqual(0.085);
  expect(m.comments).toBeGreaterThanOrEqual(0);
  expect(m.shares).toBeGreaterThanOrEqual(0);
  expect(m.saves).toBeGreaterThanOrEqual(0);
});

test("analytics totals, byPlatform, trend and queue reflect published post", async () => {
  const before = await api("/api/social/analytics");
  expect(before.status).toBe(200);
  expect(before.data.trend.length).toBe(7);
  expect(before.data.byPlatform.length).toBe(2);
  expect(before.data.followers.instagram).toBeGreaterThan(0);
  expect(before.data.followers.tiktok).toBeGreaterThan(0);

  const created = await api("/api/social/posts", {
    method: "POST",
    body: {
      platform: "instagram",
      format: "image",
      topic: "Analytics test",
      caption: "Analytics should move when this goes live.",
      hashtags: "#PalmcourtLagos",
    },
  });
  const id = created.data.post.id;
  const published = await api(`/api/social/posts/${id}/publish`, { method: "POST" });
  expect(published.status).toBe(200);
  const metrics = published.data.post.metrics;

  const after = await api("/api/social/analytics");
  expect(after.status).toBe(200);
  expect(after.data.totals.published).toBe(before.data.totals.published + 1);
  expect(after.data.totals.reach).toBe(before.data.totals.reach + metrics.reach);
  expect(after.data.totals.likes).toBe(before.data.totals.likes + metrics.likes);
  expect(after.data.totals.comments).toBe(before.data.totals.comments + metrics.comments);
  expect(after.data.totals.shares).toBe(before.data.totals.shares + metrics.shares);
  expect(after.data.totals.saves).toBe(before.data.totals.saves + metrics.saves);
  const expectedEng =
    after.data.totals.likes + after.data.totals.comments + after.data.totals.shares + after.data.totals.saves;
  expect(after.data.totals.engagement).toBe(expectedEng);
  expect(after.data.totals.engagementRate).toBeGreaterThan(0);

  const igBefore = before.data.byPlatform.find((p: any) => p.platform === "instagram");
  const igAfter = after.data.byPlatform.find((p: any) => p.platform === "instagram");
  expect(igAfter.reach).toBe(igBefore.reach + metrics.reach);
  expect(igAfter.published).toBe(igBefore.published + 1);
  expect(igAfter.followers).toBeGreaterThan(0);

  const trendBeforeLast = before.data.trend[6].reach;
  const trendAfterLast = after.data.trend[6].reach;
  expect(trendAfterLast).toBe(trendBeforeLast + metrics.reach);

  expect(after.data.topPosts.length).toBeGreaterThan(0);
  expect(after.data.topPosts.length).toBeLessThanOrEqual(5);
  expect(typeof after.data.topPosts[0].engagement).toBe("number");
  expect(after.data.queue.published).toBeGreaterThanOrEqual(after.data.totals.published);
  expect(after.data.queue).toHaveProperty("draft");
  expect(after.data.queue).toHaveProperty("pending_approval");
  expect(after.data.queue).toHaveProperty("scheduled");
});

test("tickSocialScheduler publishes due scheduled post when scheduled_at is in the past", async () => {
  const created = await api("/api/social/posts", {
    method: "POST",
    body: {
      platform: "tiktok",
      format: "reel",
      topic: "Scheduler test",
      caption: "This should publish on the next scheduler tick.",
      hashtags: "#PalmcourtLagos",
      status: "scheduled",
    },
  });
  expect(created.status).toBe(201);
  const id = created.data.post.id;
  expect(created.data.post.status).toBe("scheduled");

  const past = new Date(Date.now() - 60000).toISOString();
  const patched = await api(`/api/social/posts/${id}`, {
    method: "PATCH",
    body: { status: "scheduled", scheduled_at: past },
  });
  expect(patched.status).toBe(200);
  expect(patched.data.post.scheduled_at).toBe(past);

  const ticked = tickSocialScheduler();
  expect(ticked).toBeGreaterThanOrEqual(1);

  const got = await api(`/api/social/posts?platform=tiktok`);
  expect(got.status).toBe(200);
  const post = got.data.posts.find((p: any) => p.id === id);
  expect(post).toBeTruthy();
  expect(post.status).toBe("published");
  expect(post.published_at).toBeTruthy();
  expect(post.metrics).toBeTruthy();
  expect(post.metrics.reach).toBeGreaterThanOrEqual(1500);
  expect(post.metrics.reach).toBeLessThanOrEqual(20000);

  // idempotent: nothing else is due right now
  expect(tickSocialScheduler()).toBe(0);
});

test("delete post removes it from the list", async () => {
  const created = await api("/api/social/posts", {
    method: "POST",
    body: {
      platform: "instagram",
      format: "story",
      topic: "Delete me",
      caption: "Temporary post.",
    },
  });
  expect(created.status).toBe(201);
  const id = created.data.post.id;

  const del = await api(`/api/social/posts/${id}`, { method: "DELETE" });
  expect(del.status).toBe(200);
  expect(del.data.ok).toBe(true);

  const list = await api("/api/social/posts");
  expect(list.data.posts.some((p: any) => p.id === id)).toBe(false);

  const missing = await api(`/api/social/posts/${id}`, { method: "DELETE" });
  expect(missing.status).toBe(404);
});
