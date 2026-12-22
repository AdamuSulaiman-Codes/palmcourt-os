import {
  BedDouble,
  Wallet,
  LogIn,
  UtensilsCrossed,
  AlertTriangle,
  MessageCircle,
  PhoneCall,
  Instagram,
  ArrowRight,
  CalendarDays,
  ChevronRight,
  Users,
  ReceiptText,
  Sparkles,
} from "lucide-react";
import { get, fmtMoney, fmtMoneyShort, fmtDate, timeAgo, titleCase } from "../lib/api";
import {
  PageHead,
  Card,
  StatCard,
  StatusPill,
  Badge,
  Loading,
  ErrorNote,
  EmptyState,
  Button,
  Avatar,
  useAsync,
} from "../components/ui";

function orderPlace(o: any): string {
  if (o.type === "room_service") return o.room_number ? `Room ${o.room_number}` : "Room service";
  if (o.type === "takeaway") return "Takeaway";
  return o.table_name ? `Table ${o.table_name}` : "Dine-in";
}

function activityLabel(action: string | null | undefined): string {
  return titleCase(String(action || "").replace(/[._]/g, " "));
}

function detailText(a: any): string {
  const d = a?.detail;
  if (!d) return titleCase(a?.entity || "");
  if (typeof d === "string") return d;
  return d.code || d.guest || d.guest_name || d.name || d.table || d.to || "";
}

export default function Dashboard() {
  const { data, loading, error, reload } = useAsync(() => get("/api/dashboard/overview"), []);
  const todayLabel = new Date().toLocaleDateString("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
  });

  if (loading) return <Loading label="Loading overview" />;

  if (error || !data) {
    return (
      <>
        <PageHead title="Overview" subtitle={todayLabel} />
        <ErrorNote message={error || "Could not load the overview"} />
        <div className="mt-16">
          <Button variant="secondary" onClick={reload}>
            Try again
          </Button>
        </div>
      </>
    );
  }

  const rooms = data.rooms || {};
  const statusCounts: Record<string, number> = rooms.statusCounts || {};
  const roomsTotal = Number(rooms.total || 0);
  const maintenance = Number(statusCounts.maintenance || 0);
  const occupied = Number(statusCounts.occupied || 0);
  const sellable = Math.max(0, roomsTotal - maintenance);
  const inHouse = Number(rooms.inHouse || 0);
  const arrivals: any[] = data.arrivalsToday || [];
  const departures: any[] = data.departuresToday || [];
  const orders: any[] = data.recentOrders || [];
  const bookings: any[] = data.recentBookings || [];
  const activity: any[] = data.activity || [];
  const topItems: any[] = data.topItems || [];
  const weekly: any[] = data.weekly || [];
  const humanTakeovers = Number(data.humanTakeovers || 0);
  const activeConversations = Number(data.activeConversations || 0);
  const callsToday = Number(data.callsToday || 0);
  const pendingPosts = Number(data.pendingPosts || 0);
  const scheduledPosts = Number(data.scheduledPosts || 0);

  const maxWeekly = Math.max(1, ...weekly.map((w) => Number(w.total || 0)));
  const weekTotal = weekly.reduce((s, w) => s + Number(w.total || 0), 0);
  const maxDishQty = Math.max(1, ...topItems.map((d) => Number(d.qty || 0)));

  const channelRowStyle: React.CSSProperties = { color: "inherit", padding: "12px 0" };
  const channelIconStyle: React.CSSProperties = {
    width: 34,
    height: 34,
    borderRadius: 10,
    display: "grid",
    placeItems: "center",
    flexShrink: 0,
  };

  return (
    <>
      <PageHead
        title="Overview"
        subtitle={`${todayLabel} · Palmcourt Hotel & Kitchen, Victoria Island`}
        actions={
          <>
            <a className="btn btn-secondary" href="#/hotel">
              <BedDouble size={15} /> Hotel desk
            </a>
            <a className="btn btn-secondary" href="#/restaurant">
              <UtensilsCrossed size={15} /> Restaurant
            </a>
            <a className="btn btn-primary" href="#/inbox">
              <MessageCircle size={15} /> Open inbox
            </a>
          </>
        }
      />

      {humanTakeovers > 0 && (
        <div className="banner mb-16" style={{ justifyContent: "space-between", flexWrap: "wrap" }}>
          <span className="row" style={{ gap: 8 }}>
            <AlertTriangle size={16} />
            <span>
              <strong>
                {humanTakeovers} WhatsApp conversation{humanTakeovers === 1 ? "" : "s"} waiting for a human
              </strong>{" "}
              — {humanTakeovers === 1 ? "a guest has" : "guests have"} asked for your team.
            </span>
          </span>
          <a className="btn btn-amber btn-sm" href="#/inbox">
            Open takeover desk <ArrowRight size={13} />
          </a>
        </div>
      )}

      <div className="grid grid-4">
        <StatCard
          label="Occupancy"
          value={`${Number(rooms.occupancyRate || 0)}%`}
          sub={`${occupied} of ${sellable} rooms occupied · ${inHouse} in-house`}
          icon={<BedDouble size={16} />}
        />
        <StatCard
          label="Revenue today"
          value={fmtMoney(data.revenueToday)}
          sub={`Hotel ${fmtMoney(data.hotelRevenueToday)} · Restaurant ${fmtMoney(data.restaurantRevenueToday)}`}
          icon={<Wallet size={16} />}
        />
        <StatCard
          label="Arrivals today"
          value={arrivals.length}
          sub={`${departures.length} departure${departures.length === 1 ? "" : "s"} today`}
          icon={<LogIn size={16} />}
        />
        <StatCard
          label="Orders today"
          value={Number(data.ordersToday || 0)}
          sub={
            topItems[0]
              ? `Top dish: ${topItems[0].name}`
              : `${activeConversations} active conversation${activeConversations === 1 ? "" : "s"}`
          }
          icon={<UtensilsCrossed size={16} />}
        />
      </div>

      <div className="mt-16">
        <Card
          title="Weekly revenue"
          subtitle="Hotel bookings + restaurant orders, last 7 days"
          actions={
            <>
              <div className="chart-legend">
                <span>
                  <span className="legend-swatch" style={{ background: "var(--gold)" }} />
                  Hotel
                </span>
                <span>
                  <span className="legend-swatch" style={{ background: "var(--brand)" }} />
                  Restaurant
                </span>
              </div>
              <Badge tone="green">{fmtMoney(weekTotal)} total</Badge>
            </>
          }
        >
          {weekly.length === 0 ? (
            <EmptyState icon={<CalendarDays size={18} />} title="No revenue data yet" text="Revenue will appear here as bookings and orders come in." />
          ) : (
            <div style={{ display: "flex", gap: 12, alignItems: "flex-end", paddingTop: 6 }}>
              {weekly.map((w: any) => {
                const hotel = Number(w.hotel || 0);
                const restaurant = Number(w.restaurant || 0);
                const total = Number(w.total || 0);
                const hotelPct = (hotel / maxWeekly) * 100;
                const restaurantPct = (restaurant / maxWeekly) * 100;
                const tip = `${fmtDate(w.date, { weekday: "short", month: "short", day: "numeric" })} — Hotel ${fmtMoney(hotel)} · Restaurant ${fmtMoney(restaurant)} · Total ${fmtMoney(total)}`;
                return (
                  <div key={w.date} style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", alignItems: "center", gap: 6 }}>
                    <div className="small muted nowrap" style={{ fontSize: 11, fontWeight: 600 }}>
                      {fmtMoneyShort(total)}
                    </div>
                    <div
                      title={tip}
                      style={{
                        height: 176,
                        width: "100%",
                        display: "flex",
                        alignItems: "flex-end",
                        justifyContent: "center",
                        borderBottom: "1px solid var(--line)",
                      }}
                    >
                      <div style={{ width: "min(100%, 46px)", height: "100%", display: "flex", flexDirection: "column", justifyContent: "flex-end" }}>
                        {hotel > 0 && (
                          <div
                            style={{
                              height: `${hotelPct}%`,
                              minHeight: 4,
                              background: "linear-gradient(180deg, #e7b84b, var(--gold))",
                              borderRadius: restaurant > 0 ? "6px 6px 0 0" : "6px 6px 0 0",
                            }}
                          />
                        )}
                        {restaurant > 0 && (
                          <div
                            style={{
                              height: `${restaurantPct}%`,
                              minHeight: 4,
                              marginTop: hotel > 0 ? 2 : 0,
                              background: "linear-gradient(180deg, #12805f, var(--brand))",
                              borderRadius: hotel > 0 ? "0 0 6px 6px" : "6px 6px 0 0",
                            }}
                          />
                        )}
                        {total === 0 && (
                          <div style={{ height: 4, background: "var(--line-strong)", borderRadius: 4 }} />
                        )}
                      </div>
                    </div>
                    <div className="small muted" style={{ fontWeight: 600 }}>
                      {w.label}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Card>
      </div>

      <div className="grid grid-2 mt-16">
        <Card
          title="Today's arrivals & departures"
          subtitle={`${arrivals.length} arriving · ${departures.length} departing`}
          actions={<Badge tone="amber"><CalendarDays size={11} /> {fmtDate(data.date, { weekday: "short", month: "short", day: "numeric" })}</Badge>}
        >
          {arrivals.length === 0 && departures.length === 0 ? (
            <EmptyState
              icon={<BedDouble size={18} />}
              title="A quiet day at the front desk"
              text="No arrivals or departures scheduled for today."
            />
          ) : (
            <div className="stack" style={{ gap: 18 }}>
              <div>
                <div className="between" style={{ marginBottom: 4 }}>
                  <span className="label" style={{ letterSpacing: "0.04em", textTransform: "uppercase" }}>
                    Arrivals
                  </span>
                  <Badge tone="green">{arrivals.length}</Badge>
                </div>
                {arrivals.length === 0 ? (
                  <div className="small muted" style={{ padding: "8px 0" }}>
                    No arrivals expected today.
                  </div>
                ) : (
                  arrivals.map((r: any) => (
                    <div className="list-item" key={r.id}>
                      <Avatar name={r.guest_name} />
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div className="semibold truncate">{r.guest_name}</div>
                        <div className="small muted truncate">
                          Room {r.room_number} · {titleCase(r.room_type)} · {r.guests} guest{r.guests === 1 ? "" : "s"}
                        </div>
                      </div>
                      <StatusPill status={r.status} />
                    </div>
                  ))
                )}
              </div>
              <hr className="divider" />
              <div>
                <div className="between" style={{ marginBottom: 4 }}>
                  <span className="label" style={{ letterSpacing: "0.04em", textTransform: "uppercase" }}>
                    Departures
                  </span>
                  <Badge tone="blue">{departures.length}</Badge>
                </div>
                {departures.length === 0 ? (
                  <div className="small muted" style={{ padding: "8px 0" }}>
                    No departures today.
                  </div>
                ) : (
                  departures.map((r: any) => (
                    <div className="list-item" key={r.id}>
                      <Avatar name={r.guest_name} />
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div className="semibold truncate">{r.guest_name}</div>
                        <div className="small muted truncate">
                          Room {r.room_number} · {titleCase(r.room_type)} · {r.guests} guest{r.guests === 1 ? "" : "s"}
                        </div>
                      </div>
                      <StatusPill status={r.status} />
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </Card>

        <Card
          title="Live orders"
          subtitle="Latest tickets from the kitchen & room service"
          actions={
            <a className="btn btn-ghost btn-sm" href="#/restaurant">
              All orders <ArrowRight size={13} />
            </a>
          }
        >
          {orders.length === 0 ? (
            <EmptyState
              icon={<ReceiptText size={18} />}
              title="No orders yet"
              text="Orders from WhatsApp, voice and the dashboard will show here."
              action={
                <a className="btn btn-primary btn-sm" href="#/restaurant">
                  Open restaurant
                </a>
              }
            />
          ) : (
            <div>
              {orders.map((o: any) => (
                <div className="list-item" key={o.id}>
                  <div
                    style={{
                      width: 34,
                      height: 34,
                      borderRadius: 10,
                      background: o.type === "room_service" ? "var(--violet-soft)" : o.type === "takeaway" ? "var(--gold-soft)" : "var(--brand-soft)",
                      color: o.type === "room_service" ? "#4f41a8" : o.type === "takeaway" ? "#8a6211" : "var(--brand-strong)",
                      display: "grid",
                      placeItems: "center",
                      flexShrink: 0,
                    }}
                  >
                    {o.type === "room_service" ? <BedDouble size={15} /> : o.type === "takeaway" ? <ReceiptText size={15} /> : <UtensilsCrossed size={15} />}
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div className="row" style={{ gap: 6 }}>
                      <span className="semibold">{o.code}</span>
                      <span className="small muted truncate">
                        · {orderPlace(o)}
                        {o.customer_name ? ` · ${o.customer_name}` : ""}
                      </span>
                    </div>
                    <div className="small muted">{timeAgo(o.created_at)}</div>
                  </div>
                  <div className="right">
                    <div className="semibold nowrap">{fmtMoney(o.total)}</div>
                    <div style={{ marginTop: 3 }}>
                      <StatusPill status={o.status} />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      <div className="grid grid-2-1 mt-16">
        <Card
          title="Recent bookings"
          subtitle="Latest room reservations across every channel"
          noPad
          bodyClass="table-wrap"
          actions={
            <a className="btn btn-ghost btn-sm" href="#/hotel">
              Hotel desk <ArrowRight size={13} />
            </a>
          }
        >
          {bookings.length === 0 ? (
            <EmptyState
              icon={<BedDouble size={18} />}
              title="No bookings yet"
              text="Create a reservation from the hotel desk to get started."
              action={
                <a className="btn btn-primary btn-sm" href="#/hotel">
                  New reservation
                </a>
              }
            />
          ) : (
            <table className="table table-compact">
              <thead>
                <tr>
                  <th>Guest</th>
                  <th>Room</th>
                  <th>Stay</th>
                  <th>Status</th>
                  <th className="right">Total</th>
                </tr>
              </thead>
              <tbody>
                {bookings.map((r: any) => (
                  <tr key={r.id} className="clickable" onClick={() => (window.location.hash = "#/hotel")}>
                    <td>
                      <div className="row" style={{ gap: 9 }}>
                        <Avatar name={r.guest_name} />
                        <div style={{ minWidth: 0 }}>
                          <div className="semibold truncate">{r.guest_name}</div>
                          <div className="small muted truncate">{r.code}</div>
                        </div>
                      </div>
                    </td>
                    <td>
                      <div className="semibold">{r.room_number}</div>
                      <div className="small muted">{titleCase(r.room_type)}</div>
                    </td>
                    <td className="nowrap">
                      {fmtDate(r.check_in)} → {fmtDate(r.check_out)}
                    </td>
                    <td>
                      <StatusPill status={r.status} />
                    </td>
                    <td className="right semibold nowrap">{fmtMoney(r.total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>

        <div className="stack">
          <Card
            title="AI channels"
            subtitle="Always-on guest conversations"
            actions={<Badge tone="green"><Sparkles size={11} /> Live</Badge>}
          >
            <div>
              <a href="#/inbox" className="list-item" style={channelRowStyle}>
                <span style={{ ...channelIconStyle, background: "var(--brand-soft)", color: "var(--brand-strong)" }}>
                  <MessageCircle size={16} />
                </span>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="semibold">WhatsApp concierge</div>
                  <div className="small muted">
                    {activeConversations} active · {humanTakeovers} takeover{humanTakeovers === 1 ? "" : "s"}
                  </div>
                </div>
                <ChevronRight size={16} className="muted" />
              </a>
              <a href="#/calls" className="list-item" style={channelRowStyle}>
                <span style={{ ...channelIconStyle, background: "var(--blue-soft)", color: "#2d5694" }}>
                  <PhoneCall size={16} />
                </span>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="semibold">Voice agent</div>
                  <div className="small muted">
                    {callsToday} call{callsToday === 1 ? "" : "s"} today
                  </div>
                </div>
                <ChevronRight size={16} className="muted" />
              </a>
              <a href="#/social" className="list-item" style={channelRowStyle}>
                <span style={{ ...channelIconStyle, background: "var(--violet-soft)", color: "#4f41a8" }}>
                  <Instagram size={16} />
                </span>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="semibold">Social studio</div>
                  <div className="small muted">
                    {pendingPosts} awaiting approval · {scheduledPosts} scheduled
                  </div>
                </div>
                <ChevronRight size={16} className="muted" />
              </a>
            </div>
          </Card>

          <Card title="Top dishes" subtitle="Last 7 days by quantity sold">
            {topItems.length === 0 ? (
              <EmptyState icon={<UtensilsCrossed size={18} />} title="No dish sales yet" text="Dishes ordered this week will rank here." />
            ) : (
              <div className="stack-sm" style={{ gap: 12 }}>
                {topItems.map((d: any) => (
                  <div key={d.name} style={{ display: "flex", flexDirection: "column", gap: 5 }}>
                    <div className="between" style={{ gap: 8 }}>
                      <span className="small semibold truncate">{d.name}</span>
                      <span className="small muted nowrap">
                        {d.qty} sold · {fmtMoney(d.revenue)}
                      </span>
                    </div>
                    <div style={{ height: 7, borderRadius: 99, background: "var(--surface-2)", overflow: "hidden", border: "1px solid var(--line)" }}>
                      <div
                        style={{
                          width: `${Math.max(6, (Number(d.qty || 0) / maxDishQty) * 100)}%`,
                          height: "100%",
                          borderRadius: 99,
                          background: "linear-gradient(90deg, var(--brand), #e7b84b)",
                        }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>

          <Card title="AI & team activity" subtitle="Latest actions across the property">
            {activity.length === 0 ? (
              <EmptyState icon={<Users size={18} />} title="No activity yet" text="Reservations, orders and agent actions will appear here." />
            ) : (
              <div>
                {activity.map((a: any) => (
                  <div className="list-item" key={a.id} style={{ alignItems: "flex-start" }}>
                    <span
                      style={{
                        width: 8,
                        height: 8,
                        borderRadius: 99,
                        background: "var(--gold)",
                        marginTop: 6,
                        flexShrink: 0,
                      }}
                    />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div className="small semibold">{activityLabel(a.action)}</div>
                      <div className="small muted truncate">
                        {[detailText(a), a.actor].filter(Boolean).join(" · ")}
                      </div>
                    </div>
                    <span className="small muted nowrap">{timeAgo(a.created_at)}</span>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      </div>
    </>
  );
}
