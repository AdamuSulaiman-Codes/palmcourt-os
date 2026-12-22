import { addAudit, queryAll, queryOne, run } from "../db";
import { bad, json, type Router } from "../http";
import { isoDate, nowIso } from "../util";
import { generateContent, generateIdeas, generateMetrics, tickSocialScheduler } from "../social/generator";

const PLATFORMS = ["instagram", "tiktok"];
const STATUSES = ["draft", "pending_approval", "scheduled", "published"];
const CREATE_STATUSES = ["draft", "pending_approval", "scheduled"];
const FOLLOWER_COUNTS: Record<string, number> = { instagram: 18640, tiktok: 23450 };

interface PostRow {
  id: number;
  platform: string;
  format: string;
  topic: string | null;
  caption: string;
  hashtags: string | null;
  media_prompt: string | null;
  media: string | null;
  status: string;
  scheduled_at: string | null;
  published_at: string | null;
  metrics: string | null;
  created_by: string | null;
  created_at: string;
}

interface Metrics {
  reach: number;
  likes: number;
  comments: number;
  shares: number;
  saves: number;
}

function parseMetrics(raw: string | null | undefined): Metrics | null {
  if (!raw) return null;
  try {
    const m = JSON.parse(raw);
    if (!m || typeof m !== "object") return null;
    return {
      reach: Number(m.reach) || 0,
      likes: Number(m.likes) || 0,
      comments: Number(m.comments) || 0,
      shares: Number(m.shares) || 0,
      saves: Number(m.saves) || 0,
    };
  } catch {
    return null;
  }
}

function parsePost(row: PostRow) {
  return { ...row, metrics: parseMetrics(row.metrics) };
}

function engagementOf(m: Metrics | null | undefined): number {
  if (!m) return 0;
  return m.likes + m.comments + m.shares + m.saves;
}

function rateOf(engagement: number, reach: number): number {
  if (!reach) return 0;
  return Math.round((engagement / reach) * 10000) / 100;
}

function hasOwn(obj: Record<string, any>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(obj, key);
}

function normalizePlatform(val: unknown): string {
  const p = String(val ?? "").trim().toLowerCase();
  if (!PLATFORMS.includes(p)) bad("Platform must be instagram or tiktok");
  return p;
}

export function registerSocial(router: Router) {
  router.get("/api/social/posts", (ctx) => {
    tickSocialScheduler();
    const platform = ctx.url.searchParams.get("platform");
    const status = ctx.url.searchParams.get("status");
    const where: string[] = [];
    const params: any[] = [];
    if (platform) {
      where.push("platform = ?");
      params.push(platform);
    }
    if (status) {
      where.push("status = ?");
      params.push(status);
    }
    const sql = `SELECT * FROM social_posts ${where.length ? `WHERE ${where.join(" AND ")}` : ""} ORDER BY created_at DESC, id DESC`;
    const rows = queryAll<PostRow>(sql, ...params);
    return { posts: rows.map(parsePost) };
  });

  router.post("/api/social/generate", async (ctx) => {
    const body = await ctx.body<{ platform?: string; topic?: string; kind?: string }>();
    if (!body.platform) bad("Platform is required");
    const platform = normalizePlatform(body.platform);
    const result = await generateContent({
      platform,
      topic: typeof body.topic === "string" ? body.topic : undefined,
      kind: typeof body.kind === "string" ? body.kind : undefined,
    });
    return result;
  });

  router.get("/api/social/ideas", (ctx) => {
    const platform = ctx.url.searchParams.get("platform") || "instagram";
    const countRaw = ctx.url.searchParams.get("count");
    const count = countRaw ? Number(countRaw) : 6;
    return { ideas: generateIdeas(platform, Number.isFinite(count) ? count : 6) };
  });

  router.post("/api/social/posts", async (ctx) => {
    const body = await ctx.body<Record<string, any>>();
    if (!body.platform) bad("Platform is required");
    const platform = normalizePlatform(body.platform);
    if (!body.caption || typeof body.caption !== "string" || !body.caption.trim()) {
      bad("Caption is required");
    }

    const format = typeof body.format === "string" && body.format.trim()
      ? body.format.trim()
      : platform === "tiktok"
        ? "reel"
        : "image";

    let scheduledAt: string | null = null;
    if (body.scheduled_at != null && body.scheduled_at !== "") {
      const d = new Date(body.scheduled_at);
      if (Number.isNaN(d.getTime())) bad("scheduled_at must be a valid date");
      scheduledAt = d.toISOString();
    }

    let status: string;
    if (body.status != null && body.status !== "") {
      status = String(body.status);
      if (!CREATE_STATUSES.includes(status)) {
        bad("Status must be draft, pending_approval, or scheduled");
      }
    } else {
      const future = scheduledAt && new Date(scheduledAt).getTime() > Date.now();
      status = future ? "scheduled" : "draft";
    }
    if (status === "scheduled" && !scheduledAt) {
      scheduledAt = new Date(Date.now() + 3600000).toISOString();
    }

    const actor = ctx.user?.name || "system";
    const now = nowIso();
    const res = run(
      `INSERT INTO social_posts (platform, format, topic, caption, hashtags, media_prompt, media, status, scheduled_at, published_at, metrics, created_by, created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      platform,
      format,
      typeof body.topic === "string" ? body.topic : body.topic ?? null,
      body.caption.trim(),
      typeof body.hashtags === "string" ? body.hashtags : body.hashtags != null ? String(body.hashtags) : null,
      typeof body.media_prompt === "string" ? body.media_prompt : body.media_prompt ?? null,
      typeof body.media === "string" ? body.media : body.media ?? null,
      status,
      scheduledAt,
      null,
      null,
      actor,
      now,
    );

    const post = queryOne<PostRow>("SELECT * FROM social_posts WHERE id = ?", res.lastInsertRowid)!;
    addAudit(actor, "social.post.created", "social_post", post.id, {
      platform,
      status,
      topic: post.topic,
      scheduled_at: scheduledAt,
    });
    return json({ post: parsePost(post) }, 201);
  });

  router.patch("/api/social/posts/:id", async (ctx) => {
    const id = Number(ctx.params.id);
    if (!Number.isFinite(id)) bad("Invalid post id");
    const existing = queryOne<PostRow>("SELECT * FROM social_posts WHERE id = ?", id);
    if (!existing) bad("Post not found", 404);

    const body = await ctx.body<Record<string, any>>();
    const updates: Record<string, any> = {};

    if (hasOwn(body, "platform")) updates.platform = normalizePlatform(body.platform);
    if (hasOwn(body, "format") && body.format != null) updates.format = String(body.format);
    if (hasOwn(body, "topic")) updates.topic = body.topic == null ? null : String(body.topic);
    if (hasOwn(body, "caption")) {
      if (body.caption == null || !String(body.caption).trim()) bad("Caption cannot be empty");
      updates.caption = String(body.caption);
    }
    if (hasOwn(body, "hashtags")) updates.hashtags = body.hashtags == null ? null : String(body.hashtags);
    if (hasOwn(body, "media_prompt")) updates.media_prompt = body.media_prompt == null ? null : String(body.media_prompt);
    if (hasOwn(body, "media")) updates.media = body.media == null ? null : String(body.media);

    if (hasOwn(body, "scheduled_at")) {
      if (body.scheduled_at == null || body.scheduled_at === "") {
        updates.scheduled_at = null;
      } else {
        const d = new Date(body.scheduled_at);
        if (Number.isNaN(d.getTime())) bad("scheduled_at must be a valid date");
        updates.scheduled_at = d.toISOString();
      }
    }

    let statusChanged = false;
    let newStatus: string | undefined;
    if (hasOwn(body, "status") && body.status != null) {
      newStatus = String(body.status);
      if (!STATUSES.includes(newStatus)) {
        bad("Status must be draft, pending_approval, scheduled, or published");
      }
      updates.status = newStatus;
      statusChanged = newStatus !== existing.status;
    }

    const effectiveStatus = updates.status ?? existing.status;
    if (effectiveStatus === "scheduled") {
      const sched = hasOwn(updates, "scheduled_at") ? updates.scheduled_at : existing.scheduled_at;
      if (!sched) {
        updates.scheduled_at = new Date(Date.now() + 3600000).toISOString();
      }
    }
    if (effectiveStatus === "published" && existing.status !== "published") {
      if (!existing.published_at) updates.published_at = nowIso();
      if (!existing.metrics) {
        const platform = updates.platform ?? existing.platform;
        updates.metrics = JSON.stringify(generateMetrics(platform, id));
      }
    }

    const keys = Object.keys(updates);
    if (keys.length) {
      const setSql = keys.map((k) => `${k} = ?`).join(", ");
      const params = keys.map((k) => updates[k]);
      run(`UPDATE social_posts SET ${setSql} WHERE id = ?`, ...params, id);
    }

    const actor = ctx.user?.name || "system";
    if (statusChanged && newStatus) {
      addAudit(actor, `social.post.${newStatus}`, "social_post", id, {
        from: existing.status,
        to: newStatus,
        scheduled_at: updates.scheduled_at ?? existing.scheduled_at,
      });
    } else if (keys.length) {
      addAudit(actor, "social.post.updated", "social_post", id, { fields: keys });
    }

    const post = queryOne<PostRow>("SELECT * FROM social_posts WHERE id = ?", id)!;
    return { post: parsePost(post) };
  });

  router.post("/api/social/posts/:id/publish", (ctx) => {
    const id = Number(ctx.params.id);
    if (!Number.isFinite(id)) bad("Invalid post id");
    const existing = queryOne<PostRow>("SELECT * FROM social_posts WHERE id = ?", id);
    if (!existing) bad("Post not found", 404);

    const now = nowIso();
    const metrics = generateMetrics(existing.platform, id);
    run(
      "UPDATE social_posts SET status = 'published', published_at = ?, metrics = ? WHERE id = ?",
      now,
      JSON.stringify(metrics),
      id,
    );
    const actor = ctx.user?.name || "system";
    addAudit(actor, "social.published", "social_post", id, {
      platform: existing.platform,
      topic: existing.topic,
      metrics,
    });
    const post = queryOne<PostRow>("SELECT * FROM social_posts WHERE id = ?", id)!;
    return { post: parsePost(post) };
  });

  router.delete("/api/social/posts/:id", (ctx) => {
    const id = Number(ctx.params.id);
    if (!Number.isFinite(id)) bad("Invalid post id");
    const existing = queryOne<PostRow>("SELECT * FROM social_posts WHERE id = ?", id);
    if (!existing) bad("Post not found", 404);
    run("DELETE FROM social_posts WHERE id = ?", id);
    const actor = ctx.user?.name || "system";
    addAudit(actor, "social.post.deleted", "social_post", id, {
      platform: existing.platform,
      topic: existing.topic,
      status: existing.status,
    });
    return { ok: true };
  });

  router.get("/api/social/analytics", () => {
    const rows = queryAll<PostRow>("SELECT * FROM social_posts WHERE status = 'published'");
    const parsed = rows.map((r) => ({ row: r, metrics: parseMetrics(r.metrics) }));

    let reach = 0;
    let likes = 0;
    let comments = 0;
    let shares = 0;
    let saves = 0;
    for (const p of parsed) {
      reach += p.metrics?.reach ?? 0;
      likes += p.metrics?.likes ?? 0;
      comments += p.metrics?.comments ?? 0;
      shares += p.metrics?.shares ?? 0;
      saves += p.metrics?.saves ?? 0;
    }
    const engagement = likes + comments + shares + saves;
    const engagementRate = rateOf(engagement, reach);

    const byPlatform = PLATFORMS.map((platform) => {
      const subset = parsed.filter((p) => p.row.platform === platform);
      let pReach = 0;
      let pEng = 0;
      for (const p of subset) {
        pReach += p.metrics?.reach ?? 0;
        pEng += engagementOf(p.metrics);
      }
      return {
        platform,
        reach: pReach,
        engagement: pEng,
        engagementRate: rateOf(pEng, pReach),
        published: subset.length,
        followers: FOLLOWER_COUNTS[platform] ?? 0,
      };
    });

    const topPosts = parsed
      .map((p) => ({ ...parsePost(p.row), engagement: engagementOf(p.metrics) }))
      .sort((a, b) => b.engagement - a.engagement)
      .slice(0, 5);

    const days: { label: string; date: string; reach: number; engagement: number }[] = [];
    const byDate = new Map<string, { label: string; date: string; reach: number; engagement: number }>();
    for (let i = 6; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const date = isoDate(d);
      const entry = {
        label: d.toLocaleDateString("en-US", { weekday: "short" }),
        date,
        reach: 0,
        engagement: 0,
      };
      days.push(entry);
      byDate.set(date, entry);
    }
    for (const p of parsed) {
      if (!p.row.published_at) continue;
      const d = new Date(p.row.published_at);
      if (Number.isNaN(d.getTime())) continue;
      const entry = byDate.get(isoDate(d));
      if (!entry) continue;
      entry.reach += p.metrics?.reach ?? 0;
      entry.engagement += engagementOf(p.metrics);
    }

    const queue = { draft: 0, pending_approval: 0, scheduled: 0, published: 0 };
    const counts = queryAll<{ status: string; c: number }>(
      "SELECT status, COUNT(*) as c FROM social_posts GROUP BY status",
    );
    for (const c of counts) {
      if (c.status in queue) queue[c.status as keyof typeof queue] = Number(c.c) || 0;
    }

    return {
      totals: { reach, likes, comments, shares, saves, engagement, engagementRate, published: parsed.length },
      followers: { ...FOLLOWER_COUNTS },
      byPlatform,
      topPosts,
      trend: days,
      queue,
    };
  });
}
