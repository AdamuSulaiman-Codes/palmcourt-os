import { useState } from "react";
import {
  Sparkles,
  Instagram,
  Music2,
  TrendingUp,
  Eye,
  Heart,
  Lightbulb,
  Trash2,
  CalendarDays,
  Rocket,
  RefreshCw,
} from "lucide-react";
import { get, post, patch, del, fmtDate, timeAgo, titleCase } from "../lib/api";
import {
  PageHead,
  Card,
  Button,
  Badge,
  StatusPill,
  Field,
  Input,
  Select,
  Textarea,
  Modal,
  Tabs,
  EmptyState,
  Loading,
  ErrorNote,
  StatCard,
  toast,
  useAsync,
} from "../components/ui";

function pad2(n: number) {
  return String(n).padStart(2, "0");
}

function toLocalInput(d: Date) {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

function defaultSchedule(hoursFromNow = 1) {
  return toLocalInput(new Date(Date.now() + hoursFromNow * 3600 * 1000));
}

function parseMaybe(v: any): any {
  if (typeof v === "string") {
    try {
      return JSON.parse(v);
    } catch {
      return null;
    }
  }
  return v;
}

function fmtCompact(n: any): string {
  const v = Number(n || 0);
  if (v >= 1_000_000) return (v / 1_000_000).toFixed(1).replace(/\.0$/, "") + "m";
  if (v >= 1000) return (v / 1000).toFixed(1).replace(/\.0$/, "") + "k";
  return String(Math.round(v));
}

function metricsOf(p: any) {
  const m = parseMaybe(p?.metrics) || {};
  const reach = Number(m.reach || 0);
  const likes = Number(m.likes || 0);
  const comments = Number(m.comments || 0);
  const shares = Number(m.shares || 0);
  const saves = Number(m.saves || 0);
  const engagement = Number(m.engagement != null ? m.engagement : likes + comments + shares + saves);
  const rate = Number(m.engagement_rate != null ? m.engagement_rate : m.engagementRate != null ? m.engagementRate : reach ? (engagement / reach) * 100 : 0);
  return { reach, likes, comments, shares, saves, engagement, rate };
}

const PLATFORM_TONE: Record<string, "violet" | "blue"> = {
  instagram: "violet",
  tiktok: "blue",
};

export default function Social() {
  const postsQ = useAsync(() => get("/api/social/posts"), []);
  const analyticsQ = useAsync(() => get("/api/social/analytics"), []);
  const posts: any[] = postsQ.data?.posts || [];
  const analytics = analyticsQ.data;

  const [tab, setTab] = useState("all");
  const [busyId, setBusyId] = useState<number | null>(null);

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [platform, setPlatform] = useState("instagram");
  const [format, setFormat] = useState("image");
  const [topic, setTopic] = useState("");
  const [ideas, setIdeas] = useState<any[]>([]);
  const [ideasLoading, setIdeasLoading] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [caption, setCaption] = useState("");
  const [hashtags, setHashtags] = useState("");
  const [mediaPrompt, setMediaPrompt] = useState("");
  const [media, setMedia] = useState("");
  const [scheduledAt, setScheduledAt] = useState(() => defaultSchedule(1));
  const [savingAction, setSavingAction] = useState<string | null>(null);

  const counts = {
    all: posts.length,
    draft: posts.filter((p) => p.status === "draft").length,
    pending_approval: posts.filter((p) => p.status === "pending_approval").length,
    scheduled: posts.filter((p) => p.status === "scheduled").length,
    published: posts.filter((p) => p.status === "published").length,
  };
  const filtered = tab === "all" ? posts : posts.filter((p) => p.status === tab);

  const totals = analytics?.totals || {};
  const followers = analytics?.followers || {};
  const trend: any[] = analytics?.trend || [];
  const byPlatform: any[] = analytics?.byPlatform || [];
  const topPosts: any[] = analytics?.topPosts || [];
  const maxReach = Math.max(1, ...trend.map((d: any) => Number(d.reach || 0)));
  const maxEng = Math.max(1, ...trend.map((d: any) => Number(d.engagement || 0)));

  function openDrawer() {
    setPlatform("instagram");
    setFormat("image");
    setTopic("");
    setIdeas([]);
    setCaption("");
    setHashtags("");
    setMediaPrompt("");
    setMedia("");
    setScheduledAt(defaultSchedule(1));
    setSavingAction(null);
    setDrawerOpen(true);
  }

  function changePlatform(p: string) {
    setPlatform(p);
    setFormat(p === "tiktok" ? "reel" : "image");
    setIdeas([]);
    setCaption("");
    setHashtags("");
    setMediaPrompt("");
    setMedia("");
  }

  async function suggestIdeas() {
    if (ideasLoading) return;
    setIdeasLoading(true);
    try {
      const res = await get(`/api/social/ideas?platform=${encodeURIComponent(platform)}&count=4`);
      setIdeas(res.ideas || []);
    } catch (e: any) {
      toast(e?.message || "Could not load ideas", "error");
    } finally {
      setIdeasLoading(false);
    }
  }

  async function generate() {
    if (generating) return;
    setGenerating(true);
    try {
      const res = await post("/api/social/generate", { platform, topic: topic.trim() || undefined });
      if (res.topic) setTopic(res.topic);
      if (res.format) setFormat(res.format);
      setCaption(res.caption || "");
      setHashtags(res.hashtags || "");
      setMediaPrompt(res.media_prompt || "");
      setMedia(res.media || "");
      toast("Content generated");
    } catch (e: any) {
      toast(e?.message || "Could not generate content", "error");
    } finally {
      setGenerating(false);
    }
  }

  async function savePost(action: "draft" | "pending_approval" | "scheduled" | "publish") {
    if (savingAction) return;
    if (!caption.trim()) {
      toast("Add a caption before saving", "error");
      return;
    }
    let scheduledIso: string | undefined;
    if (action === "scheduled") {
      if (!scheduledAt) {
        toast("Pick a date and time to schedule", "error");
        return;
      }
      const d = new Date(scheduledAt);
      if (Number.isNaN(d.getTime())) {
        toast("Pick a valid schedule time", "error");
        return;
      }
      scheduledIso = d.toISOString();
    }
    setSavingAction(action);
    try {
      const body: any = {
        platform,
        format,
        topic: topic.trim(),
        caption: caption.trim(),
        hashtags: hashtags.trim(),
        media_prompt: mediaPrompt,
        media,
        status: action === "publish" ? "draft" : action,
      };
      if (action === "scheduled") body.scheduled_at = scheduledIso;
      const created = await post("/api/social/posts", body);
      if (action === "publish") {
        const id = created?.post?.id;
        if (id == null) throw new Error("Post was created but could not be published");
        await post(`/api/social/posts/${id}/publish`, {});
        toast("Published now");
      } else if (action === "draft") {
        toast("Saved as draft");
      } else if (action === "pending_approval") {
        toast("Sent for approval");
      } else {
        toast("Post scheduled");
      }
      setDrawerOpen(false);
      postsQ.reload();
      analyticsQ.reload();
    } catch (e: any) {
      toast(e?.message || "Could not save post", "error");
    } finally {
      setSavingAction(null);
    }
  }

  async function approvePost(p: any) {
    if (busyId != null) return;
    setBusyId(p.id);
    try {
      await patch(`/api/social/posts/${p.id}`, {
        status: "scheduled",
        scheduled_at: new Date(Date.now() + 2 * 3600 * 1000).toISOString(),
      });
      toast("Approved & scheduled");
      postsQ.reload();
      analyticsQ.reload();
    } catch (e: any) {
      toast(e?.message || "Could not approve post", "error");
    } finally {
      setBusyId(null);
    }
  }

  async function scheduleDraft(p: any) {
    if (busyId != null) return;
    setBusyId(p.id);
    try {
      await patch(`/api/social/posts/${p.id}`, {
        status: "scheduled",
        scheduled_at: new Date(Date.now() + 3600 * 1000).toISOString(),
      });
      toast("Scheduled in 1 hour");
      postsQ.reload();
      analyticsQ.reload();
    } catch (e: any) {
      toast(e?.message || "Could not schedule post", "error");
    } finally {
      setBusyId(null);
    }
  }

  async function publishPost(p: any) {
    if (busyId != null) return;
    setBusyId(p.id);
    try {
      await post(`/api/social/posts/${p.id}/publish`, {});
      toast("Post published");
      postsQ.reload();
      analyticsQ.reload();
    } catch (e: any) {
      toast(e?.message || "Could not publish post", "error");
    } finally {
      setBusyId(null);
    }
  }

  async function deletePost(p: any) {
    if (busyId != null) return;
    setBusyId(p.id);
    try {
      await del(`/api/social/posts/${p.id}`);
      toast("Post deleted");
      postsQ.reload();
      analyticsQ.reload();
    } catch (e: any) {
      toast(e?.message || "Could not delete post", "error");
    } finally {
      setBusyId(null);
    }
  }

  const tabDefs = [
    { id: "all", label: "All", count: counts.all },
    { id: "draft", label: "Draft", count: counts.draft },
    { id: "pending_approval", label: "Pending approval", count: counts.pending_approval },
    { id: "scheduled", label: "Scheduled", count: counts.scheduled },
    { id: "published", label: "Published", count: counts.published },
  ];

  const formatOptions = platform === "tiktok" ? ["reel"] : ["image", "story", "carousel"];

  return (
    <>
      <PageHead
        title="Social studio"
        subtitle="Generate, approve and publish Instagram and TikTok content — then watch it perform."
        actions={
          <Button variant="primary" onClick={openDrawer}>
            <Sparkles size={15} /> Generate post
          </Button>
        }
      />

      {analytics ? (
        <div className="grid grid-4 mb-16">
          <StatCard
            label="Total reach"
            value={fmtCompact(totals.reach ?? 0)}
            sub={`IG ${fmtCompact(followers.instagram ?? 0)} · TikTok ${fmtCompact(followers.tiktok ?? 0)} followers`}
            icon={<Eye size={15} />}
          />
          <StatCard
            label="Engagement"
            value={fmtCompact(totals.engagement ?? 0)}
            sub={`${fmtCompact(totals.likes ?? 0)} likes · ${fmtCompact(totals.comments ?? 0)} comments`}
            icon={<Heart size={15} />}
          />
          <StatCard
            label="Engagement rate"
            value={`${Number(totals.engagementRate ?? 0).toFixed(1)}%`}
            sub="Across published posts"
            icon={<TrendingUp size={15} />}
          />
          <StatCard
            label="Published posts"
            value={String(totals.published ?? 0)}
            sub={`${analytics?.queue?.scheduled ?? 0} scheduled · ${analytics?.queue?.pending_approval ?? 0} awaiting approval`}
            icon={<Rocket size={15} />}
          />
        </div>
      ) : analyticsQ.loading ? (
        <div className="mb-16">
          <Loading label="Loading social analytics" />
        </div>
      ) : (
        <div className="mb-16">
          <ErrorNote message={analyticsQ.error || "Could not load social analytics"} />
        </div>
      )}

      <Card
        title="Posts board"
        subtitle="Draft, approve, schedule and publish across both platforms."
      >
        <Tabs tabs={tabDefs} active={tab} onChange={setTab} />
        <div className="mt-16">
          {postsQ.loading && !postsQ.data ? (
            <Loading label="Loading posts" />
          ) : postsQ.error && !postsQ.data ? (
            <div className="stack-sm">
              <ErrorNote message={postsQ.error} />
              <div>
                <Button size="sm" variant="secondary" onClick={postsQ.reload}>
                  <RefreshCw size={13} /> Try again
                </Button>
              </div>
            </div>
          ) : filtered.length === 0 ? (
            <EmptyState
              icon={<Sparkles size={19} />}
              title={tab === "all" ? "No posts yet" : `No ${titleCase(tab).toLowerCase()} posts`}
              text="Generate your first on-brand post with captions, hashtags and a ready-to-post visual."
              action={
                <Button size="sm" variant="primary" onClick={openDrawer}>
                  <Sparkles size={14} /> Generate post
                </Button>
              }
            />
          ) : (
            <div className="grid grid-3">
              {filtered.map((p) => {
                const m = metricsOf(p);
                const busy = busyId === p.id;
                return (
                  <div key={p.id} className="card social-card" style={{ padding: 14, gap: 10 }}>
                    <div className="social-preview" style={{ padding: 0, aspectRatio: "16 / 10" }}>
                      {p.media ? (
                        <img
                          src={p.media}
                          alt={p.topic || "Post preview"}
                          style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }}
                        />
                      ) : (
                        <div
                          style={{
                            width: "100%",
                            height: "100%",
                            display: "flex",
                            flexDirection: "column",
                            justifyContent: "space-between",
                            padding: 16,
                            background: "linear-gradient(135deg, #10201a, #1b3028)",
                          }}
                        >
                          <span style={{ fontSize: 11, letterSpacing: "0.08em", color: "#e7b84b", fontWeight: 600 }}>
                            PALMCOURT
                          </span>
                          <span className="display" style={{ fontSize: 19, lineHeight: 1.2, color: "#fff" }}>
                            {p.topic || (p.caption ? String(p.caption).slice(0, 60) : "Palmcourt")}
                          </span>
                        </div>
                      )}
                    </div>

                    <div className="between" style={{ gap: 8 }}>
                      <div className="row" style={{ gap: 6, minWidth: 0 }}>
                        {p.platform === "instagram" ? (
                          <Instagram size={15} color="#6a5acd" />
                        ) : (
                          <Music2 size={15} color="#2d5694" />
                        )}
                        <Badge tone={PLATFORM_TONE[p.platform] || "gray"}>{titleCase(p.platform)}</Badge>
                        <span className="small muted truncate">{titleCase(p.format || "")}</span>
                      </div>
                      <StatusPill status={p.status} />
                    </div>

                    {p.topic && (
                      <div className="semibold" style={{ lineHeight: 1.35 }}>
                        {p.topic}
                      </div>
                    )}

                    <div
                      className="small"
                      style={{
                        color: "var(--muted)",
                        lineHeight: 1.45,
                        display: "-webkit-box",
                        WebkitLineClamp: 3,
                        WebkitBoxOrient: "vertical",
                        overflow: "hidden",
                      }}
                    >
                      {p.caption}
                    </div>

                    {p.hashtags && (
                      <div
                        className="small"
                        style={{
                          color: "var(--brand-strong)",
                          display: "-webkit-box",
                          WebkitLineClamp: 2,
                          WebkitBoxOrient: "vertical",
                          overflow: "hidden",
                        }}
                      >
                        {p.hashtags}
                      </div>
                    )}

                    <div className="small muted">
                      {p.status === "published" && p.published_at
                        ? `Published ${timeAgo(p.published_at)}`
                        : p.status === "scheduled" && p.scheduled_at
                          ? `Scheduled for ${fmtDate(p.scheduled_at, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}`
                          : p.status === "pending_approval"
                            ? `Submitted ${timeAgo(p.created_at)}`
                            : `Created ${timeAgo(p.created_at)}`}
                    </div>

                    {p.status === "published" && (
                      <div>
                        <div
                          style={{
                            display: "grid",
                            gridTemplateColumns: "repeat(4, minmax(0, 1fr))",
                            gap: 4,
                            background: "var(--surface-2)",
                            border: "1px solid var(--line)",
                            borderRadius: 10,
                            padding: "8px 6px",
                            textAlign: "center",
                          }}
                        >
                          {[
                            { l: "Reach", v: m.reach },
                            { l: "Likes", v: m.likes },
                            { l: "Comments", v: m.comments },
                            { l: "Shares", v: m.shares },
                          ].map((x) => (
                            <div key={x.l}>
                              <div className="small muted" style={{ fontSize: 10.5 }}>
                                {x.l}
                              </div>
                              <div className="semibold" style={{ fontSize: 13 }}>
                                {fmtCompact(x.v)}
                              </div>
                            </div>
                          ))}
                        </div>
                        <div className="small muted" style={{ marginTop: 6 }}>
                          Engagement {fmtCompact(m.engagement)} · {m.rate.toFixed(1)}% rate
                        </div>
                      </div>
                    )}

                    <div className="row-wrap" style={{ gap: 6, marginTop: "auto", paddingTop: 4 }}>
                      {p.status === "pending_approval" && (
                        <Button size="sm" variant="primary" disabled={busy} onClick={() => approvePost(p)}>
                          Approve
                        </Button>
                      )}
                      {p.status === "draft" && (
                        <Button size="sm" variant="primary" disabled={busy} onClick={() => scheduleDraft(p)}>
                          <CalendarDays size={13} /> Schedule
                        </Button>
                      )}
                      {p.status === "scheduled" && (
                        <Button size="sm" variant="amber" disabled={busy} onClick={() => publishPost(p)}>
                          <Rocket size={13} /> Publish now
                        </Button>
                      )}
                      <Button
                        size="sm"
                        variant="danger"
                        disabled={busy}
                        onClick={() => deletePost(p)}
                        aria-label={`Delete post ${p.topic || p.id}`}
                      >
                        <Trash2 size={13} /> Delete
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </Card>

      {analytics && (
        <div className="grid grid-2-1 mt-24">
          <div className="stack">
            <Card
              title="7-day trend"
              subtitle="Reach and engagement from published posts"
              actions={
                <div className="chart-legend">
                  <span>
                    <span className="legend-swatch" style={{ background: "#d99b1c" }} />
                    Reach
                  </span>
                  <span>
                    <span className="legend-swatch" style={{ background: "var(--brand)" }} />
                    Engagement
                  </span>
                </div>
              }
            >
              {trend.length === 0 ? (
                <EmptyState
                  icon={<TrendingUp size={18} />}
                  title="No trend data yet"
                  text="Publish a post to start the 7-day reach and engagement chart."
                />
              ) : (
                <div style={{ display: "flex", alignItems: "flex-end", gap: 10, paddingTop: 6 }}>
                  {trend.map((d: any, i: number) => {
                    const rh = Math.max(4, Math.round((Number(d.reach || 0) / maxReach) * 112));
                    const eh = Math.max(4, Math.round((Number(d.engagement || 0) / maxEng) * 112));
                    return (
                      <div
                        key={d.date || i}
                        style={{
                          flex: 1,
                          minWidth: 0,
                          display: "flex",
                          flexDirection: "column",
                          alignItems: "center",
                          gap: 6,
                        }}
                        title={`${d.label || fmtDate(d.date)}: ${fmtCompact(d.reach)} reach · ${fmtCompact(d.engagement)} engagement`}
                      >
                        <div style={{ display: "flex", alignItems: "flex-end", gap: 4, height: 116 }}>
                          <div
                            style={{
                              width: 12,
                              height: rh,
                              background: "linear-gradient(180deg, #e9c05a, #d99b1c)",
                              borderRadius: "4px 4px 2px 2px",
                            }}
                          />
                          <div
                            style={{
                              width: 12,
                              height: eh,
                              background: "var(--brand)",
                              borderRadius: "4px 4px 2px 2px",
                              opacity: 0.9,
                            }}
                          />
                        </div>
                        <span
                          className="small muted truncate"
                          style={{ width: "100%", textAlign: "center", fontSize: 10.5 }}
                        >
                          {d.label || fmtDate(d.date, { weekday: "short" })}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </Card>

            <Card title="Top posts" subtitle="Best performing published content">
              {topPosts.length === 0 ? (
                <div className="small muted">No published posts yet — publish one to see it ranked here.</div>
              ) : (
                <div>
                  {topPosts.map((p: any, i: number) => {
                    const m = metricsOf(p);
                    return (
                      <div key={p.id ?? i} className="list-item">
                        <span className="display" style={{ width: 20, color: "var(--muted-2)", fontWeight: 600, flexShrink: 0 }}>
                          {i + 1}
                        </span>
                        {p.media && (
                          <img
                            src={p.media}
                            alt=""
                            style={{
                              width: 58,
                              height: 40,
                              borderRadius: 8,
                              objectFit: "cover",
                              flexShrink: 0,
                              border: "1px solid var(--line)",
                            }}
                          />
                        )}
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div className="row-wrap" style={{ gap: 6 }}>
                            <span className="semibold truncate" style={{ minWidth: 0, maxWidth: "100%" }}>
                              {p.topic || (p.caption ? String(p.caption).slice(0, 48) : "Post")}
                            </span>
                            <Badge tone={PLATFORM_TONE[p.platform] || "gray"}>{titleCase(p.platform)}</Badge>
                          </div>
                          <div className="small muted" style={{ marginTop: 2 }}>
                            {fmtCompact(m.reach)} reach · {fmtCompact(m.likes)} likes · {fmtCompact(m.comments)} comments
                          </div>
                        </div>
                        <div className="right" style={{ flexShrink: 0 }}>
                          <div className="semibold nowrap">{fmtCompact(m.engagement)}</div>
                          <div className="small muted nowrap">{m.rate.toFixed(1)}%</div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </Card>
          </div>

          <div className="stack">
            <Card title="By platform" subtitle="Followers, reach and engagement">
              {byPlatform.length === 0 ? (
                <div className="small muted">No platform data yet.</div>
              ) : (
                <div className="stack-sm">
                  {byPlatform.map((pl: any) => (
                    <div
                      key={pl.platform}
                      style={{
                        border: "1px solid var(--line)",
                        borderRadius: 12,
                        padding: "12px 14px",
                        background: "var(--surface-2)",
                      }}
                    >
                      <div className="between" style={{ gap: 8 }}>
                        <div className="row" style={{ gap: 7 }}>
                          {pl.platform === "instagram" ? (
                            <Instagram size={16} color="#6a5acd" />
                          ) : (
                            <Music2 size={16} color="#2d5694" />
                          )}
                          <span className="semibold">{titleCase(pl.platform)}</span>
                        </div>
                        <span className="small muted nowrap">{fmtCompact(pl.followers)} followers</span>
                      </div>
                      <div
                        style={{
                          display: "grid",
                          gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
                          gap: 8,
                          marginTop: 10,
                        }}
                      >
                        <div>
                          <div className="small muted" style={{ fontSize: 11 }}>
                            Reach
                          </div>
                          <div className="semibold">{fmtCompact(pl.reach)}</div>
                        </div>
                        <div>
                          <div className="small muted" style={{ fontSize: 11 }}>
                            Engagement
                          </div>
                          <div className="semibold">{fmtCompact(pl.engagement)}</div>
                        </div>
                        <div>
                          <div className="small muted" style={{ fontSize: 11 }}>
                            Rate
                          </div>
                          <div className="semibold">{Number(pl.engagementRate || 0).toFixed(1)}%</div>
                        </div>
                      </div>
                      <div className="small muted" style={{ marginTop: 8 }}>
                        {(pl.published ?? 0) === 1 ? "1 published post" : `${pl.published ?? 0} published posts`}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </div>
        </div>
      )}

      <Modal
        open={drawerOpen}
        onClose={() => {
          if (!savingAction) setDrawerOpen(false);
        }}
        title="Generate post"
        subtitle="Create on-brand Instagram and TikTok content in seconds."
        footer={
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8, justifyContent: "flex-end", width: "100%" }}>
            <Button
              type="button"
              variant="secondary"
              onClick={() => savePost("draft")}
              disabled={!!savingAction || !caption.trim()}
            >
              {savingAction === "draft" ? "Saving…" : "Save draft"}
            </Button>
            <Button
              type="button"
              variant="secondary"
              onClick={() => savePost("pending_approval")}
              disabled={!!savingAction || !caption.trim()}
            >
              {savingAction === "pending_approval" ? "Sending…" : "Send for approval"}
            </Button>
            <Button
              type="button"
              variant="secondary"
              onClick={() => savePost("scheduled")}
              disabled={!!savingAction || !caption.trim() || !scheduledAt}
            >
              {savingAction === "scheduled" ? "Scheduling…" : "Schedule"}
            </Button>
            <Button
              type="button"
              variant="primary"
              onClick={() => savePost("publish")}
              disabled={!!savingAction || !caption.trim()}
            >
              <Rocket size={14} /> {savingAction === "publish" ? "Publishing…" : "Publish now"}
            </Button>
          </div>
        }
      >
        <div className="form-grid">
          <Field label="Platform">
            <Select value={platform} onChange={(e) => changePlatform(e.target.value)} aria-label="Platform">
              <option value="instagram">Instagram</option>
              <option value="tiktok">TikTok</option>
            </Select>
          </Field>
          <Field label="Format">
            <Select value={format} onChange={(e) => setFormat(e.target.value)} aria-label="Format">
              {formatOptions.map((f) => (
                <option key={f} value={f}>
                  {titleCase(f)}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Topic (optional)" className="span-2">
            <Input
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              placeholder="e.g. Weekend brunch, Deluxe suite tour, Suya night"
              aria-label="Post topic"
            />
          </Field>
        </div>

        <div className="row-wrap" style={{ gap: 8 }}>
          <Button type="button" variant="secondary" onClick={suggestIdeas} disabled={ideasLoading || generating}>
            <Lightbulb size={14} /> {ideasLoading ? "Finding ideas…" : "Suggest ideas"}
          </Button>
          <Button type="button" variant="primary" onClick={generate} disabled={generating}>
            <Sparkles size={14} /> {generating ? "Generating…" : "Generate content"}
          </Button>
        </div>

        {ideas.length > 0 && (
          <div className="stack-sm">
            <div className="label">Ideas — tap one to use it</div>
            {ideas.map((idea, i) => (
              <button
                key={`${idea.topic}-${i}`}
                type="button"
                onClick={() => {
                  setTopic(idea.topic || "");
                  if (idea.format) setFormat(idea.format);
                }}
                style={{
                  textAlign: "left",
                  border: "1px solid var(--line)",
                  borderColor: idea.topic === topic ? "var(--brand)" : "var(--line)",
                  background: idea.topic === topic ? "var(--brand-soft)" : "var(--surface)",
                  borderRadius: 10,
                  padding: "8px 11px",
                  cursor: "pointer",
                  width: "100%",
                }}
              >
                <div className="row-wrap" style={{ gap: 6 }}>
                  <span className="semibold small">{idea.topic}</span>
                  {idea.format && <span className="small muted">· {titleCase(idea.format)}</span>}
                </div>
                {idea.hook && (
                  <div className="small muted" style={{ marginTop: 2 }}>
                    {idea.hook}
                  </div>
                )}
              </button>
            ))}
          </div>
        )}

        {(media || generating) && (
          <div>
            <div className="label" style={{ marginBottom: 6 }}>
              Media preview
            </div>
            <div
              className="social-preview"
              style={{ padding: 0, aspectRatio: format === "reel" ? "4 / 5" : "16 / 10", background: "var(--ink)" }}
            >
              {generating ? (
                <div style={{ height: "100%", display: "grid", placeItems: "center", color: "#c7d8cf", fontSize: 13 }}>
                  <div className="row" style={{ gap: 8 }}>
                    <span className="spinner" style={{ borderTopColor: "#e7b84b" }} /> Generating your post visual…
                  </div>
                </div>
              ) : (
                <img
                  src={media}
                  alt="Generated post preview"
                  style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }}
                />
              )}
            </div>
            {mediaPrompt && (
              <div className="small muted" style={{ marginTop: 8 }}>
                Visual brief: {mediaPrompt}
              </div>
            )}
          </div>
        )}

        <Field label="Caption">
          <Textarea
            value={caption}
            onChange={(e) => setCaption(e.target.value)}
            placeholder="Write or generate a caption…"
            aria-label="Post caption"
            style={{ minHeight: 120 }}
          />
        </Field>

        <Field label="Hashtags">
          <Input
            value={hashtags}
            onChange={(e) => setHashtags(e.target.value)}
            placeholder="#Palmcourt #Lagos #Hospitality"
            aria-label="Hashtags"
          />
        </Field>

        <Field label="Schedule for">
          <Input
            type="datetime-local"
            value={scheduledAt}
            onChange={(e) => setScheduledAt(e.target.value)}
            aria-label="Schedule date and time"
          />
        </Field>
        <div className="small muted" style={{ marginTop: -8 }}>
          Used when you choose Schedule. Approving a pending post schedules it for 2 hours from now.
        </div>
      </Modal>
    </>
  );
}
