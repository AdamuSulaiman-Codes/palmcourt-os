import { useEffect, useState } from "react";
import {
  Search,
  Users,
  Phone,
  Mail,
  BedDouble,
  UtensilsCrossed,
  CalendarClock,
  PhoneCall,
  Clock,
  RefreshCw,
  Save,
  ChevronRight,
} from "lucide-react";
import { get, patch, fmtMoney, fmtDate, timeAgo, titleCase } from "../lib/api";
import {
  PageHead,
  Card,
  Button,
  StatusPill,
  Input,
  Textarea,
  Field,
  Modal,
  EmptyState,
  Loading,
  ErrorNote,
  Avatar,
  toast,
  useAsync,
} from "../components/ui";

const TAG_TONES = ["green", "amber", "blue", "violet", "gray"] as const;

function parseTags(tags: unknown): string[] {
  if (!tags) return [];
  if (Array.isArray(tags)) return tags.map(String).map((t) => t.trim()).filter(Boolean);
  return String(tags)
    .split(",")
    .map((t) => t.trim())
    .filter(Boolean);
}

function TagList({ tags }: { tags: unknown }) {
  const list = parseTags(tags);
  if (list.length === 0) return null;
  return (
    <div className="row-wrap" style={{ gap: 5 }}>
      {list.map((t, i) => (
        <span key={`${t}-${i}`} className={`pill pill-${TAG_TONES[i % TAG_TONES.length]}`} style={{ textTransform: "none" }}>
          {t}
        </span>
      ))}
    </div>
  );
}

function MiniStat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div
      style={{
        background: "var(--surface)",
        border: "1px solid var(--line)",
        borderRadius: 12,
        padding: "12px 14px",
        minWidth: 0,
      }}
    >
      <div className="small muted" style={{ fontWeight: 600 }}>
        {label}
      </div>
      <div className="display" style={{ fontSize: 20, fontWeight: 600, lineHeight: 1.25, marginTop: 3, wordBreak: "break-word" }}>
        {value}
      </div>
      {sub && <div className="small muted" style={{ marginTop: 2 }}>{sub}</div>}
    </div>
  );
}

const TIMELINE_META: Record<string, { icon: any; bg: string; color: string }> = {
  hotel: { icon: BedDouble, bg: "var(--brand-soft)", color: "var(--brand-strong)" },
  order: { icon: UtensilsCrossed, bg: "var(--gold-soft)", color: "#8a6211" },
  table: { icon: CalendarClock, bg: "var(--blue-soft)", color: "#2d5694" },
  call: { icon: PhoneCall, bg: "var(--violet-soft)", color: "#4f41a8" },
};

function sectionEmpty(text: string) {
  return (
    <div className="small muted" style={{ padding: "8px 0" }}>
      {text}
    </div>
  );
}

export default function Customers() {
  const [query, setQuery] = useState("");
  const [debounced, setDebounced] = useState("");

  useEffect(() => {
    const t = setTimeout(() => setDebounced(query.trim()), 250);
    return () => clearTimeout(t);
  }, [query]);

  const list = useAsync(
    () => get(`/api/customers${debounced ? `?q=${encodeURIComponent(debounced)}` : ""}`),
    [debounced],
  );
  const customers: any[] = list.data?.customers || [];

  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [profile, setProfile] = useState<any>(null);
  const [profileLoading, setProfileLoading] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);
  const [notes, setNotes] = useState("");
  const [tags, setTags] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (selectedId == null) {
      setProfile(null);
      setProfileError(null);
      setProfileLoading(false);
      return;
    }
    let alive = true;
    setProfileLoading(true);
    setProfileError(null);
    get(`/api/customers/${selectedId}`)
      .then((res) => {
        if (!alive) return;
        setProfile(res.profile);
        setNotes(res.profile?.customer?.notes || "");
        setTags(res.profile?.customer?.tags || "");
      })
      .catch((e: any) => {
        if (alive) setProfileError(e?.message || "Could not load customer profile");
      })
      .finally(() => {
        if (alive) setProfileLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [selectedId, refreshTick]);

  function openCustomer(c: any) {
    setProfile(null);
    setProfileError(null);
    setSelectedId(c.id);
  }

  function closeDrawer() {
    setSelectedId(null);
    setProfile(null);
    setProfileError(null);
  }

  async function saveCustomer() {
    if (selectedId == null || saving) return;
    setSaving(true);
    try {
      const cleanTags = tags
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean)
        .join(",");
      const res = await patch(`/api/customers/${selectedId}`, { notes: notes.trim(), tags: cleanTags });
      setProfile((p: any) => (p ? { ...p, customer: res.customer } : p));
      setNotes(res.customer?.notes || "");
      setTags(res.customer?.tags || "");
      list.reload();
      toast("Customer profile updated");
    } catch (e: any) {
      toast(e?.message || "Could not save changes", "error");
    } finally {
      setSaving(false);
    }
  }

  const stats = profile?.stats || {};

  return (
    <>
      <PageHead
        title="Customers"
        subtitle="Every guest across WhatsApp, calls, hotel stays and dining — one profile."
      />

      <div className="row-wrap mb-16" style={{ gap: 10 }}>
        <div style={{ position: "relative", flex: 1, minWidth: 220, maxWidth: 420 }}>
          <Search
            size={16}
            style={{ position: "absolute", left: 11, top: "50%", transform: "translateY(-50%)", color: "var(--muted-2)" }}
          />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by name, phone or email…"
            aria-label="Search customers"
            style={{ paddingLeft: 34 }}
          />
        </div>
        <Button variant="secondary" onClick={list.reload} aria-label="Refresh customers" title="Refresh">
          <RefreshCw size={15} />
        </Button>
        <span className="small muted" style={{ marginLeft: "auto" }}>
          {list.loading && list.data ? "Refreshing…" : `${customers.length} guest${customers.length === 1 ? "" : "s"}`}
        </span>
      </div>

      <Card noPad bodyClass="">
        {list.loading && !list.data ? (
          <Loading label="Loading customers" />
        ) : list.error && !list.data ? (
          <div className="card-body stack-sm">
            <ErrorNote message={list.error} />
            <div>
              <Button size="sm" variant="secondary" onClick={list.reload}>
                Try again
              </Button>
            </div>
          </div>
        ) : customers.length === 0 ? (
          <EmptyState
            icon={<Users size={19} />}
            title={debounced ? "No guests match your search" : "No customers yet"}
            text={
              debounced
                ? "Try a different name, phone number or email."
                : "Guests who chat on WhatsApp, call, book a room or order food will appear here."
            }
            action={
              debounced ? (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    setQuery("");
                    setDebounced("");
                  }}
                >
                  Clear search
                </Button>
              ) : (
                <a href="#/inbox" className="btn btn-primary btn-sm">
                  Open WhatsApp inbox
                </a>
              )
            }
          />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Guest</th>
                  <th>Contact</th>
                  <th className="right">Stays</th>
                  <th className="right">Orders</th>
                  <th className="right">Total spend</th>
                  <th>Last activity</th>
                  <th aria-label="Open" />
                </tr>
              </thead>
              <tbody>
                {customers.map((c) => (
                  <tr
                    key={c.id}
                    className="clickable"
                    tabIndex={0}
                    role="button"
                    aria-label={`Open profile for ${c.name}`}
                    onClick={() => openCustomer(c)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        openCustomer(c);
                      }
                    }}
                  >
                    <td>
                      <div className="row" style={{ gap: 10 }}>
                        <Avatar name={c.name} />
                        <div style={{ minWidth: 0 }}>
                          <div className="semibold nowrap">{c.name || "Guest"}</div>
                          <div className="mt-8" style={{ marginTop: 3 }}>
                            <TagList tags={c.tags} />
                          </div>
                        </div>
                      </div>
                    </td>
                    <td>
                      <div className="small nowrap">{c.phone || <span className="muted">No phone</span>}</div>
                      <div className="small muted truncate" style={{ maxWidth: 210 }}>
                        {c.email || "No email"}
                      </div>
                    </td>
                    <td className="right semibold">{c.stays ?? 0}</td>
                    <td className="right semibold">{c.orders ?? 0}</td>
                    <td className="right semibold nowrap">{fmtMoney(c.total_spend)}</td>
                    <td className="small muted nowrap">{timeAgo(c.last_activity || c.created_at)}</td>
                    <td className="right">
                      <ChevronRight size={16} style={{ color: "var(--muted-2)" }} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Modal
        open={selectedId != null}
        onClose={closeDrawer}
        title="Guest profile"
        subtitle="Full history across hotel, kitchen, calls and WhatsApp."
        wide
        footer={
          profile ? (
            <>
              <Button variant="secondary" onClick={closeDrawer}>
                Close
              </Button>
              <Button variant="primary" onClick={saveCustomer} disabled={saving}>
                <Save size={15} /> {saving ? "Saving…" : "Save changes"}
              </Button>
            </>
          ) : undefined
        }
      >
        {profileLoading && !profile ? (
          <Loading label="Loading profile" />
        ) : profileError ? (
          <div className="stack-sm">
            <ErrorNote message={profileError} />
            <div>
              <Button size="sm" variant="secondary" onClick={() => setRefreshTick((t) => t + 1)}>
                Try again
              </Button>
            </div>
          </div>
        ) : !profile ? null : (
          <>
            <div
              style={{
                background: "var(--surface)",
                border: "1px solid var(--line)",
                borderRadius: 14,
                padding: "16px 18px",
              }}
            >
              <div className="row" style={{ gap: 14, alignItems: "flex-start" }}>
                <Avatar name={profile.customer?.name} size="lg" />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="display" style={{ fontSize: 21, fontWeight: 600, lineHeight: 1.2 }}>
                    {profile.customer?.name || "Guest"}
                  </div>
                  <div className="row-wrap small muted" style={{ gap: 12, marginTop: 6 }}>
                    <span className="row" style={{ gap: 5 }}>
                      <Phone size={13} /> {profile.customer?.phone || "No phone"}
                    </span>
                    <span className="row" style={{ gap: 5 }}>
                      <Mail size={13} /> {profile.customer?.email || "No email"}
                    </span>
                  </div>
                  <div className="mt-8" style={{ marginTop: 8 }}>
                    <TagList tags={profile.customer?.tags} />
                  </div>
                </div>
                <div className="small muted nowrap" style={{ textAlign: "right" }}>
                  Guest since
                  <div className="semibold" style={{ color: "var(--text)" }}>
                    {fmtDate(profile.customer?.created_at, { month: "short", day: "numeric", year: "numeric" })}
                  </div>
                </div>
              </div>
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(125px, 1fr))", gap: 10 }}>
              <MiniStat label="Hotel stays" value={String(stats.stays ?? 0)} />
              <MiniStat label="Orders" value={String(stats.orders ?? 0)} />
              <MiniStat label="Table bookings" value={String(stats.tableReservations ?? 0)} />
              <MiniStat
                label="Total spend"
                value={fmtMoney(stats.totalSpend ?? 0)}
                sub={`Hotel ${fmtMoney(stats.hotelSpend ?? 0)} · Dining ${fmtMoney(stats.diningSpend ?? 0)}`}
              />
            </div>

            <div
              style={{
                background: "var(--surface)",
                border: "1px solid var(--line)",
                borderRadius: 14,
                padding: "16px 18px",
              }}
            >
              <div className="card-title">Notes &amp; tags</div>
              <div className="card-sub" style={{ marginBottom: 12 }}>
                Help the team and AI concierge personalise every stay.
              </div>
              <div className="stack-sm">
                <Field label="Tags (comma separated)">
                  <Input
                    value={tags}
                    onChange={(e) => setTags(e.target.value)}
                    placeholder="vip, returning, prefers-suite"
                    aria-label="Customer tags"
                  />
                </Field>
                <Field label="Internal notes">
                  <Textarea
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Allergies, favourite room, celebration dates…"
                    aria-label="Customer notes"
                  />
                </Field>
              </div>
            </div>

            <Card title="Unified timeline" subtitle="Most recent activity first">
              {!profile.timeline || profile.timeline.length === 0 ? (
                sectionEmpty("No activity yet — bookings, orders and calls will show here.")
              ) : (
                <div>
                  {profile.timeline.map((item: any, i: number) => {
                    const meta = TIMELINE_META[item.type] || { icon: Clock, bg: "#eceae4", color: "#5b6660" };
                    const Icon = meta.icon;
                    return (
                      <div key={`${item.type}-${item.at}-${i}`} className="list-item" style={{ alignItems: "flex-start" }}>
                        <div
                          style={{
                            width: 34,
                            height: 34,
                            borderRadius: 10,
                            display: "grid",
                            placeItems: "center",
                            background: meta.bg,
                            color: meta.color,
                            flexShrink: 0,
                          }}
                        >
                          <Icon size={16} />
                        </div>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div className="row-wrap" style={{ gap: 8 }}>
                            <span className="semibold">{item.title}</span>
                            {item.status && <StatusPill status={item.status} />}
                          </div>
                          {item.detail && (
                            <div className="small muted" style={{ marginTop: 2 }}>
                              {item.detail}
                            </div>
                          )}
                        </div>
                        <div className="right" style={{ flexShrink: 0 }}>
                          {item.amount != null && <div className="semibold">{fmtMoney(item.amount)}</div>}
                          <div className="small muted nowrap">{timeAgo(item.at)}</div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </Card>

            <Card title="Hotel reservations" subtitle={`${profile.reservations?.length || 0} booking(s)`}>
              {!profile.reservations || profile.reservations.length === 0 ? (
                sectionEmpty("No hotel reservations yet.")
              ) : (
                <div>
                  {profile.reservations.map((r: any) => (
                    <div key={r.id} className="list-item">
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div className="row-wrap" style={{ gap: 8 }}>
                          <span className="semibold">{r.code}</span>
                          <StatusPill status={r.status} />
                        </div>
                        <div className="small muted" style={{ marginTop: 2 }}>
                          Room {r.room_number} · {titleCase(r.room_type)} · {fmtDate(r.check_in)} → {fmtDate(r.check_out)} ·{" "}
                          {r.guests} guest{r.guests === 1 ? "" : "s"}
                        </div>
                      </div>
                      <div className="right">
                        <div className="semibold nowrap">{fmtMoney(r.total)}</div>
                        <div className="small muted nowrap">{timeAgo(r.created_at)}</div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </Card>

            <Card title="Restaurant orders" subtitle={`${profile.orders?.length || 0} order(s)`}>
              {!profile.orders || profile.orders.length === 0 ? (
                sectionEmpty("No restaurant orders yet.")
              ) : (
                <div>
                  {profile.orders.map((o: any) => (
                    <div key={o.id} className="list-item" style={{ alignItems: "flex-start" }}>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div className="row-wrap" style={{ gap: 8 }}>
                          <span className="semibold">{o.code}</span>
                          <StatusPill status={o.status} />
                        </div>
                        <div className="small muted" style={{ marginTop: 2 }}>
                          {titleCase(o.type)}
                          {o.table_name ? ` · ${o.table_name}` : ""}
                          {o.room_id ? ` · Room ${o.room_id}` : ""}
                        </div>
                        <div className="small" style={{ marginTop: 4 }}>
                          {(o.items || []).map((it: any, idx: number) => (
                            <span key={it.id ?? idx}>
                              {idx > 0 ? ", " : ""}
                              {it.qty}× {it.name}
                            </span>
                          ))}
                        </div>
                      </div>
                      <div className="right" style={{ flexShrink: 0 }}>
                        <div className="semibold nowrap">{fmtMoney(o.total)}</div>
                        <div className="small muted nowrap">{timeAgo(o.created_at)}</div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </Card>

            <Card title="Table reservations" subtitle={`${profile.tableReservations?.length || 0} booking(s)`}>
              {!profile.tableReservations || profile.tableReservations.length === 0 ? (
                sectionEmpty("No table reservations yet.")
              ) : (
                <div>
                  {profile.tableReservations.map((t: any) => (
                    <div key={t.id} className="list-item">
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div className="row-wrap" style={{ gap: 8 }}>
                          <span className="semibold">{t.table_name || "Table"} · {t.party_size} guests</span>
                          <StatusPill status={t.status} />
                        </div>
                        <div className="small muted" style={{ marginTop: 2 }}>
                          {fmtDate(t.date)} at {t.time}
                          {t.table_zone ? ` · ${t.table_zone}` : ""} · {t.code}
                        </div>
                      </div>
                      <div className="small muted nowrap">{timeAgo(t.created_at)}</div>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </>
        )}
      </Modal>
    </>
  );
}
