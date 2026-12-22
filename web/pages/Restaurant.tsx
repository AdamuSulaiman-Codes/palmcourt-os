import { useEffect, useMemo, useState, type CSSProperties, type FormEvent } from "react";
import {
  Plus,
  Minus,
  Search,
  Clock,
  UtensilsCrossed,
  ShoppingBag,
  BedDouble,
  Users,
  CalendarDays,
  Phone,
  Pencil,
  MapPin,
  ReceiptText,
} from "lucide-react";
import { get, patch, post, fmtMoney, fmtDate, timeAgo, titleCase } from "../lib/api";
import {
  PageHead,
  Card,
  Button,
  Modal,
  Tabs,
  Field,
  Input,
  Select,
  Textarea,
  StatusPill,
  Badge,
  EmptyState,
  Loading,
  ErrorNote,
  toast,
  Avatar,
  useAsync,
} from "../components/ui";

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}
function todayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}
function fmtSlot(t: string | null | undefined): string {
  if (!t) return "—";
  const m = /^(\d{2}):(\d{2})$/.exec(t);
  if (!m) return t;
  const h = Number(m[1]);
  const ampm = h >= 12 ? "PM" : "AM";
  const hr = h % 12 === 0 ? 12 : h % 12;
  return `${hr}:${m[2]} ${ampm}`;
}
function parseTags(tags: string | string[] | null | undefined): string[] {
  if (!tags) return [];
  if (Array.isArray(tags)) return tags.map((t) => String(t).trim()).filter(Boolean);
  return String(tags)
    .split(",")
    .map((t) => t.trim())
    .filter(Boolean);
}
function typeLabel(type: string | null | undefined): string {
  if (type === "room_service") return "Room service";
  if (type === "takeaway") return "Takeaway";
  return "Dine-in";
}
function typeTone(type: string | null | undefined): "blue" | "amber" | "violet" {
  if (type === "room_service") return "violet";
  if (type === "takeaway") return "amber";
  return "blue";
}
function placeText(o: any): string {
  if (o.type === "room_service") return o.room_number ? `Room ${o.room_number}` : "Room service";
  if (o.type === "takeaway") return "Takeaway";
  if (o.table_name) return `${o.table_name}${o.table_zone ? ` · ${o.table_zone}` : ""}`;
  return "Walk-in";
}

/* ---------------- Orders tab ---------------- */

const ORDER_COLUMNS: { id: string; label: string; next: string | null; actionLabel: string | null }[] = [
  { id: "new", label: "New", next: "preparing", actionLabel: "Start preparing" },
  { id: "preparing", label: "Preparing", next: "ready", actionLabel: "Mark ready" },
  { id: "ready", label: "Ready", next: "served", actionLabel: "Mark served" },
  { id: "served", label: "Served", next: null, actionLabel: null },
];

const ORDER_TOAST: Record<string, (code: string) => string> = {
  preparing: (code) => `Order ${code} moved to preparing`,
  ready: (code) => `Order ${code} is ready to serve`,
  served: (code) => `Order ${code} served`,
  cancelled: (code) => `Order ${code} cancelled`,
};

function OrdersTab({ version, onNew }: { version: number; onNew: () => void }) {
  const { data, loading, error, reload } = useAsync(() => get("/api/restaurant/orders"), [version]);
  const [search, setSearch] = useState("");
  const [busy, setBusy] = useState<string | null>(null);

  const allOrders: any[] = data?.orders || [];
  const liveOrders = allOrders.filter((o) => o.status !== "cancelled");
  const term = search.trim().toLowerCase();
  const filtered = term
    ? liveOrders.filter((o) =>
        [o.code, o.customer_name, o.table_name, o.table_zone, o.room_number]
          .filter(Boolean)
          .some((v) => String(v).toLowerCase().includes(term)),
      )
    : liveOrders;

  async function move(order: any, next: string) {
    const key = `${order.id}:${next}`;
    setBusy(key);
    try {
      await patch(`/api/restaurant/orders/${order.id}`, { status: next });
      toast((ORDER_TOAST[next] || ((code: string) => `Order ${code} updated`))(order.code));
      reload();
    } catch (e: any) {
      toast(e?.message || "Could not update order", "error");
    } finally {
      setBusy(null);
    }
  }

  if (loading) return <Loading label="Loading orders" />;
  if (error) {
    return (
      <Card>
        <ErrorNote message={error} />
        <div className="mt-8">
          <Button variant="secondary" size="sm" onClick={reload}>
            Try again
          </Button>
        </div>
      </Card>
    );
  }
  if (liveOrders.length === 0) {
    return (
      <Card>
        <EmptyState
          icon={<ReceiptText size={18} />}
          title="No live orders"
          text="Orders from dine-in, takeaway, room service, WhatsApp and the phone agent land here."
          action={
            <Button variant="primary" size="sm" onClick={onNew}>
              <Plus size={14} /> New order
            </Button>
          }
        />
      </Card>
    );
  }

  return (
    <div className="stack">
      <div className="row-wrap between">
        <div style={{ position: "relative", width: "min(280px, 100%)" }}>
          <Search
            size={15}
            className="muted"
            style={{ position: "absolute", left: 10, top: "50%", transform: "translateY(-50%)", pointerEvents: "none" }}
          />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search code, guest, table, room…"
            aria-label="Search orders"
            style={{ paddingLeft: 32 }}
          />
        </div>
        <span className="small muted">
          {filtered.length} active order{filtered.length === 1 ? "" : "s"}
        </span>
      </div>

      <div className="kanban">
        {ORDER_COLUMNS.map((col) => {
          const colOrders = filtered.filter((o) => o.status === col.id);
          return (
            <div className="kanban-col order-col" key={col.id}>
              <div className="kanban-head">
                <span>{col.label}</span>
                <span className="pill pill-gray" style={{ fontWeight: 600 }}>
                  {colOrders.length}
                </span>
              </div>
              {colOrders.length === 0 ? (
                <div
                  className="small muted"
                  style={{
                    textAlign: "center",
                    padding: "18px 6px",
                    border: "1px dashed var(--line-strong)",
                    borderRadius: 9,
                  }}
                >
                  No orders
                </div>
              ) : (
                colOrders.map((o: any) => {
                  const items: any[] = o.items || [];
                  const cardBusy = busy !== null && busy.startsWith(`${o.id}:`);
                  return (
                    <div className="order-card" key={o.id}>
                      <div className="between" style={{ alignItems: "flex-start" }}>
                        <div>
                          <div className="semibold">{o.code}</div>
                          <div className="small muted" style={{ marginTop: 2 }}>
                            {timeAgo(o.created_at)}
                          </div>
                        </div>
                        <Badge tone={typeTone(o.type)}>{typeLabel(o.type)}</Badge>
                      </div>

                      <div className="row" style={{ gap: 6 }}>
                        {o.type === "room_service" ? (
                          <BedDouble size={14} className="muted" />
                        ) : o.type === "takeaway" ? (
                          <ShoppingBag size={14} className="muted" />
                        ) : (
                          <UtensilsCrossed size={14} className="muted" />
                        )}
                        <span className="small semibold">{placeText(o)}</span>
                      </div>
                      {o.customer_name && (
                        <div className="small muted truncate" style={{ marginTop: -4 }}>
                          {o.customer_name}
                        </div>
                      )}

                      <div
                        className="small muted"
                        style={{
                          display: "flex",
                          flexDirection: "column",
                          gap: 2,
                          borderTop: "1px dashed var(--line)",
                          paddingTop: 7,
                        }}
                      >
                        {items.slice(0, 4).map((it: any, idx: number) => (
                          <div key={idx} className="truncate" style={{ color: "var(--text)" }}>
                            <span className="semibold">{it.qty}×</span> {it.name}
                          </div>
                        ))}
                        {items.length > 4 && <div>+{items.length - 4} more item{items.length - 4 === 1 ? "" : "s"}</div>}
                        {items.length === 0 && Number(o.item_count || 0) > 0 && (
                          <div>
                            {o.item_count} item{Number(o.item_count) === 1 ? "" : "s"}
                          </div>
                        )}
                      </div>

                      {o.notes && (
                        <div
                          className="small"
                          style={{ background: "var(--gold-soft)", color: "#72520c", borderRadius: 7, padding: "4px 8px" }}
                        >
                          Note: {o.notes}
                        </div>
                      )}

                      <div className="between">
                        <span className="small muted">Total</span>
                        <span className="semibold">{fmtMoney(o.total)}</span>
                      </div>

                      {o.status !== "served" && (
                        <div className="row-wrap" style={{ gap: 6, marginTop: 2 }}>
                          {col.next && (
                            <Button
                              variant="primary"
                              size="sm"
                              disabled={busy !== null}
                              onClick={() => move(o, col.next as string)}
                            >
                              {cardBusy && busy === `${o.id}:${col.next}` ? "Updating…" : col.actionLabel}
                            </Button>
                          )}
                          <Button
                            variant="ghost"
                            size="sm"
                            disabled={busy !== null}
                            onClick={() => move(o, "cancelled")}
                            aria-label={`Cancel order ${o.code}`}
                          >
                            Cancel
                          </Button>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* ---------------- New order drawer ---------------- */

function NewOrderDrawer({
  open,
  onClose,
  onCreated,
  categories,
  menuLoading,
  menuError,
  onRetryMenu,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: () => void;
  categories: any[];
  menuLoading: boolean;
  menuError: string | null;
  onRetryMenu: () => void;
}) {
  const [type, setType] = useState("dine_in");
  const [tableId, setTableId] = useState("");
  const [tables, setTables] = useState<any[]>([]);
  const [roomNumber, setRoomNumber] = useState("");
  const [custName, setCustName] = useState("");
  const [custPhone, setCustPhone] = useState("");
  const [notes, setNotes] = useState("");
  const [cart, setCart] = useState<Record<string, number>>({});
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    setType("dine_in");
    setTableId("");
    setRoomNumber("");
    setCustName("");
    setCustPhone("");
    setNotes("");
    setCart({});
    setSubmitting(false);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    let alive = true;
    get("/api/restaurant/tables")
      .then((d) => {
        if (alive) setTables(d.tables || []);
      })
      .catch(() => {
        if (alive) setTables([]);
      });
    return () => {
      alive = false;
    };
  }, [open]);

  const itemMap = useMemo(() => {
    const m = new Map<number, any>();
    for (const c of categories || []) {
      for (const it of c.items || []) m.set(it.id, it);
    }
    return m;
  }, [categories]);

  function inc(itemId: number) {
    const it = itemMap.get(itemId);
    if (it && !it.available) return;
    setCart((prev) => ({ ...prev, [itemId]: (prev[itemId] || 0) + 1 }));
  }
  function dec(itemId: number) {
    setCart((prev) => {
      const next = { ...prev };
      const q = (next[itemId] || 0) - 1;
      if (q <= 0) delete next[itemId];
      else next[itemId] = q;
      return next;
    });
  }

  const entries = Object.entries(cart).filter(([, q]) => q > 0);
  const totalQty = entries.reduce((s, [, q]) => s + q, 0);
  const total = entries.reduce((s, [id, q]) => {
    const it = itemMap.get(Number(id));
    return s + (it ? Number(it.price || 0) * q : 0);
  }, 0);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (submitting) return;
    if (entries.length === 0) {
      toast("Add at least one item to the order", "error");
      return;
    }
    if (type === "room_service" && !roomNumber.trim()) {
      toast("Room number is required for room service", "error");
      return;
    }
    setSubmitting(true);
    try {
      const items = entries.map(([id, qty]) => ({ item_id: Number(id), qty }));
      const d = await post("/api/restaurant/orders", {
        type,
        table_id: type === "dine_in" && tableId ? Number(tableId) : null,
        room_number: type === "room_service" ? roomNumber.trim() : null,
        customer:
          custName.trim() || custPhone.trim()
            ? { name: custName.trim() || undefined, phone: custPhone.trim() || undefined }
            : null,
        items,
        notes: notes.trim() || undefined,
        source: "dashboard",
      });
      toast(`Order ${d.order?.code || ""} sent to the kitchen`);
      onCreated();
      onClose();
    } catch (e: any) {
      toast(e?.message || "Could not place order", "error");
    } finally {
      setSubmitting(false);
    }
  }

  const qtyBtn: CSSProperties = {
    width: 27,
    height: 27,
    borderRadius: 7,
    border: "1px solid var(--line-strong)",
    background: "var(--surface)",
    color: "var(--text)",
    display: "grid",
    placeItems: "center",
    cursor: "pointer",
    flexShrink: 0,
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="New order"
      subtitle="Tap menu items to build the ticket."
      wide
      footer={
        <div className="between" style={{ width: "100%", gap: 12, flexWrap: "wrap" }}>
          <div>
            <div className="small muted">
              {totalQty} item{totalQty === 1 ? "" : "s"} · Order total
            </div>
            <div className="display semibold" style={{ fontSize: 20 }}>
              {fmtMoney(total)}
            </div>
          </div>
          <div className="row" style={{ gap: 8 }}>
            <Button variant="secondary" type="button" onClick={onClose}>
              Cancel
            </Button>
            <Button variant="primary" type="submit" form="new-order-form" disabled={submitting || totalQty === 0}>
              {submitting ? "Placing…" : "Place order"}
            </Button>
          </div>
        </div>
      }
    >
      <form id="new-order-form" onSubmit={submit} className="stack">
        <div className="card card-pad">
          <div className="form-grid">
            <Field label="Order type">
              <Select value={type} onChange={(e) => setType(e.target.value)}>
                <option value="dine_in">Dine-in</option>
                <option value="takeaway">Takeaway</option>
                <option value="room_service">Room service</option>
              </Select>
            </Field>
            {type === "dine_in" ? (
              <Field label="Table">
                <Select value={tableId} onChange={(e) => setTableId(e.target.value)}>
                  <option value="">No table yet (walk-in)</option>
                  {tables.map((t: any) => (
                    <option key={t.id} value={t.id} disabled={t.status !== "free"}>
                      {t.name} · {t.zone} · seats {t.capacity}
                      {t.status !== "free" ? ` (${titleCase(t.status)})` : ""}
                    </option>
                  ))}
                </Select>
              </Field>
            ) : type === "room_service" ? (
              <Field label="Room number">
                <Input
                  value={roomNumber}
                  onChange={(e) => setRoomNumber(e.target.value)}
                  placeholder="e.g. 204"
                  inputMode="numeric"
                  required
                />
              </Field>
            ) : (
              <Field label="Pickup">
                <Input value="Takeaway counter" readOnly aria-readonly="true" style={{ background: "var(--surface-2)" }} />
              </Field>
            )}
            <Field label="Guest name (optional)">
              <Input value={custName} onChange={(e) => setCustName(e.target.value)} placeholder="Walk-in guest" />
            </Field>
            <Field label="Phone (optional)">
              <Input value={custPhone} onChange={(e) => setCustPhone(e.target.value)} placeholder="+234 800 000 0000" inputMode="tel" />
            </Field>
          </div>
        </div>

        <div className="card card-pad">
          <div className="between" style={{ marginBottom: 8 }}>
            <div>
              <div className="card-title">Menu</div>
              <div className="card-sub">Unavailable dishes can’t be added.</div>
            </div>
            <Badge tone={totalQty > 0 ? "green" : "gray"}>{totalQty} selected</Badge>
          </div>

          {menuLoading ? (
            <Loading label="Loading menu" />
          ) : menuError ? (
            <div>
              <ErrorNote message={menuError} />
              <div className="mt-8">
                <Button variant="secondary" size="sm" type="button" onClick={onRetryMenu}>
                  Try again
                </Button>
              </div>
            </div>
          ) : categories.length === 0 ? (
            <EmptyState icon={<UtensilsCrossed size={18} />} title="Menu is empty" text="Add menu items before taking an order." />
          ) : (
            <div className="stack" style={{ gap: 14 }}>
              {categories.map((cat: any) => (
                <div key={cat.id}>
                  <div className="label" style={{ letterSpacing: "0.03em", textTransform: "uppercase", marginBottom: 2 }}>
                    {cat.name}
                  </div>
                  {(cat.items || []).length === 0 ? (
                    <div className="small muted" style={{ padding: "6px 0" }}>
                      No items in this category.
                    </div>
                  ) : (
                    (cat.items || []).map((it: any) => {
                      const qty = cart[it.id] || 0;
                      const available = !!it.available;
                      return (
                        <div
                          key={it.id}
                          style={{
                            display: "flex",
                            alignItems: "center",
                            gap: 10,
                            padding: "8px 0",
                            borderBottom: "1px solid var(--line)",
                            opacity: available ? 1 : 0.55,
                          }}
                        >
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <div className="small semibold truncate">{it.name}</div>
                            <div className="small muted">
                              {fmtMoney(it.price)}
                              {available ? "" : " · Unavailable"}
                            </div>
                          </div>
                          {available ? (
                            qty > 0 ? (
                              <div className="row" style={{ gap: 6 }}>
                                <button type="button" style={qtyBtn} aria-label={`Remove one ${it.name}`} onClick={() => dec(it.id)}>
                                  <Minus size={13} />
                                </button>
                                <span className="semibold small" style={{ minWidth: 16, textAlign: "center" }}>
                                  {qty}
                                </span>
                                <button type="button" style={qtyBtn} aria-label={`Add one ${it.name}`} onClick={() => inc(it.id)}>
                                  <Plus size={13} />
                                </button>
                              </div>
                            ) : (
                              <Button variant="secondary" size="sm" type="button" onClick={() => inc(it.id)} aria-label={`Add ${it.name}`}>
                                <Plus size={13} /> Add
                              </Button>
                            )
                          ) : (
                            <span className="pill pill-red">
                              <span className="dot" /> Sold out
                            </span>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="card card-pad">
          <Field label="Kitchen notes (optional)">
            <Textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Allergies, no pepper, extra sauce…" />
          </Field>
        </div>
      </form>
    </Modal>
  );
}

/* ---------------- Menu tab ---------------- */

function MenuTab({
  categories,
  loading,
  error,
  reload,
  canManage,
  onItemUpdated,
  onEditItem,
  onAddItem,
  onAddCategory,
}: {
  categories: any[];
  loading: boolean;
  error: string | null;
  reload: () => void;
  canManage: boolean;
  onItemUpdated: (item: any) => void;
  onEditItem: (item: any) => void;
  onAddItem: (categoryId: number) => void;
  onAddCategory: () => void;
}) {
  const [togglingId, setTogglingId] = useState<number | null>(null);

  async function toggleAvailable(item: any) {
    const next = !item.available;
    setTogglingId(item.id);
    try {
      const d = await patch(`/api/restaurant/menu/items/${item.id}`, { available: next });
      const updated = d.item || { ...item, available: next ? 1 : 0 };
      onItemUpdated(updated);
      toast(`${updated.name || item.name} marked ${next ? "available" : "unavailable"}`);
    } catch (e: any) {
      toast(e?.message || "Could not update item", "error");
    } finally {
      setTogglingId(null);
    }
  }

  if (loading) return <Loading label="Loading menu" />;
  if (error) {
    return (
      <Card>
        <ErrorNote message={error} />
        <div className="mt-8">
          <Button variant="secondary" size="sm" onClick={reload}>
            Try again
          </Button>
        </div>
      </Card>
    );
  }
  if (categories.length === 0) {
    return (
      <Card>
        <EmptyState
          icon={<UtensilsCrossed size={18} />}
          title="No menu yet"
          text="Create a category, then add dishes and drinks to it."
          action={
            canManage ? (
              <Button variant="primary" size="sm" onClick={onAddCategory}>
                <Plus size={14} /> Add category
              </Button>
            ) : undefined
          }
        />
      </Card>
    );
  }

  return (
    <div className="stack">
      {!canManage && (
        <div className="banner">
          <Clock size={15} /> Menu editing is limited to managers and admins — you are viewing the menu read-only.
        </div>
      )}
      {categories.map((cat: any) => {
        const items: any[] = cat.items || [];
        return (
          <div className="card" key={cat.id} style={{ padding: "16px 18px" }}>
            <div
              className="between"
              style={{ flexWrap: "wrap", gap: 10, marginBottom: items.length ? 12 : 0 }}
            >
              <div>
                <div className="row" style={{ gap: 8 }}>
                  <span className="card-title" style={{ fontSize: 15 }}>
                    {cat.name}
                  </span>
                  <span className="pill pill-gray" style={{ fontWeight: 500 }}>
                    {items.length} item{items.length === 1 ? "" : "s"}
                  </span>
                </div>
                {cat.description && <div className="card-sub">{cat.description}</div>}
              </div>
              {canManage && (
                <Button variant="secondary" size="sm" onClick={() => onAddItem(cat.id)}>
                  <Plus size={13} /> Add item
                </Button>
              )}
            </div>

            {items.length === 0 ? (
              <div className="small muted" style={{ padding: "6px 0 2px" }}>
                No items in this category yet.
              </div>
            ) : (
              <div className="menu-grid">
                {items.map((item: any) => {
                  const avail = !!item.available;
                  const tags = parseTags(item.tags);
                  const busy = togglingId === item.id;
                  return (
                    <div key={item.id} className={`menu-item-card ${avail ? "" : "off"}`}>
                      <div className="between" style={{ alignItems: "flex-start", gap: 8 }}>
                        <div className="semibold" style={{ lineHeight: 1.3 }}>
                          {item.name}
                        </div>
                        <div className="semibold nowrap" style={{ color: "var(--brand-strong)" }}>
                          {fmtMoney(item.price)}
                        </div>
                      </div>
                      {item.description && (
                        <div className="small muted" style={{ lineHeight: 1.45 }}>
                          {item.description}
                        </div>
                      )}
                      <div className="row-wrap" style={{ gap: 5, marginTop: 2 }}>
                        {tags.map((t) => (
                          <span key={t} className="pill pill-gray" style={{ fontSize: 10.5, fontWeight: 500 }}>
                            {t}
                          </span>
                        ))}
                        {!avail && (
                          <span className="pill pill-red" style={{ fontSize: 10.5 }}>
                            <span className="dot" /> Sold out
                          </span>
                        )}
                      </div>
                      <div
                        className="between"
                        style={{ marginTop: "auto", paddingTop: 10, gap: 8, borderTop: "1px solid var(--line)" }}
                      >
                        <span className="small muted row" style={{ gap: 4 }}>
                          <Clock size={12} /> {item.prep_minutes ?? 15} min
                        </span>
                        <div className="row" style={{ gap: 4 }}>
                          {canManage ? (
                            <>
                              <button
                                type="button"
                                role="switch"
                                aria-checked={avail}
                                aria-label={`Availability for ${item.name}`}
                                title={avail ? "Mark unavailable" : "Mark available"}
                                disabled={busy}
                                onClick={() => toggleAvailable(item)}
                                style={{
                                  width: 36,
                                  height: 20,
                                  borderRadius: 99,
                                  border: "none",
                                  padding: 2,
                                  cursor: "pointer",
                                  background: avail ? "var(--brand)" : "#cbc5b7",
                                  display: "inline-flex",
                                  alignItems: "center",
                                  justifyContent: avail ? "flex-end" : "flex-start",
                                  transition: "background 0.15s",
                                  opacity: busy ? 0.6 : 1,
                                  flexShrink: 0,
                                }}
                              >
                                <span
                                  style={{
                                    width: 16,
                                    height: 16,
                                    borderRadius: "50%",
                                    background: "#fff",
                                    boxShadow: "0 1px 3px rgba(0,0,0,0.2)",
                                    display: "block",
                                  }}
                                />
                              </button>
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => onEditItem(item)}
                                aria-label={`Edit ${item.name}`}
                              >
                                <Pencil size={12} /> Edit
                              </Button>
                            </>
                          ) : (
                            <span className={`pill ${avail ? "pill-green" : "pill-red"}`}>
                              <span className="dot" />
                              {avail ? "Available" : "Unavailable"}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

/* ---------------- Menu item drawer ---------------- */

function MenuItemDrawer({
  open,
  item,
  defaultCategoryId,
  categories,
  onClose,
  onSaved,
}: {
  open: boolean;
  item: any | null;
  defaultCategoryId: number | null;
  categories: any[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [name, setName] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [description, setDescription] = useState("");
  const [price, setPrice] = useState("");
  const [prep, setPrep] = useState("15");
  const [tags, setTags] = useState("");
  const [available, setAvailable] = useState("1");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    setName(item?.name || "");
    setCategoryId(String(item?.category_id ?? defaultCategoryId ?? categories?.[0]?.id ?? ""));
    setDescription(item?.description || "");
    setPrice(item ? String(item.price) : "");
    setPrep(item ? String(item.prep_minutes ?? 15) : "15");
    setTags(item ? parseTags(item.tags).join(", ") : "");
    setAvailable(item ? (item.available ? "1" : "0") : "1");
    setSubmitting(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, item, defaultCategoryId]);

  useEffect(() => {
    if (open && !item && !categoryId && categories.length > 0) {
      setCategoryId(String(categories[0].id));
    }
  }, [open, item, categories, categoryId]);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (submitting) return;
    if (!name.trim()) {
      toast("Item name is required", "error");
      return;
    }
    if (!categoryId) {
      toast("Choose a category", "error");
      return;
    }
    const priceNum = Number(price);
    if (!price || Number.isNaN(priceNum) || priceNum <= 0) {
      toast("Enter a price greater than 0", "error");
      return;
    }
    const body = {
      name: name.trim(),
      category_id: Number(categoryId),
      description: description.trim(),
      price: priceNum,
      prep_minutes: Number(prep) > 0 ? Number(prep) : 15,
      tags: parseTags(tags),
      available: available === "1",
    };
    setSubmitting(true);
    try {
      if (item) {
        await patch(`/api/restaurant/menu/items/${item.id}`, body);
        toast(`${body.name} updated`);
      } else {
        await post("/api/restaurant/menu/items", body);
        toast(`${body.name} added to the menu`);
      }
      onSaved();
      onClose();
    } catch (e: any) {
      toast(e?.message || "Could not save menu item", "error");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={item ? "Edit menu item" : "Add menu item"}
      subtitle={item ? item.name : "New dishes and drinks appear on the menu immediately."}
      footer={
        <>
          <Button variant="secondary" type="button" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" form="menu-item-form" disabled={submitting}>
            {submitting ? "Saving…" : item ? "Save changes" : "Add item"}
          </Button>
        </>
      }
    >
      <form id="menu-item-form" onSubmit={submit} className="stack">
        <div className="card card-pad">
          <div className="form-grid">
            <Field label="Item name" className="span-2">
              <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Seared Tilapia" autoFocus required />
            </Field>
            <Field label="Category">
              <Select value={categoryId} onChange={(e) => setCategoryId(e.target.value)} aria-label="Category">
                <option value="">Select category</option>
                {categories.map((c: any) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Price (₦)">
              <Input
                type="number"
                min={0}
                step={100}
                value={price}
                onChange={(e) => setPrice(e.target.value)}
                placeholder="e.g. 8500"
                required
              />
            </Field>
            <Field label="Prep minutes">
              <Input type="number" min={1} max={240} value={prep} onChange={(e) => setPrep(e.target.value)} />
            </Field>
            <Field label="Availability">
              <Select value={available} onChange={(e) => setAvailable(e.target.value)}>
                <option value="1">Available</option>
                <option value="0">Unavailable</option>
              </Select>
            </Field>
            <Field label="Tags (comma separated)" className="span-2">
              <Input value={tags} onChange={(e) => setTags(e.target.value)} placeholder="spicy, chef's pick, vegetarian" />
            </Field>
            <Field label="Description" className="span-2">
              <Textarea
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Short, appetising description for menus and the AI concierge."
              />
            </Field>
          </div>
        </div>
      </form>
    </Modal>
  );
}

/* ---------------- Category drawer ---------------- */

function CategoryDrawer({ open, onClose, onSaved }: { open: boolean; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    setName("");
    setDescription("");
    setSubmitting(false);
  }, [open]);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (submitting) return;
    if (!name.trim()) {
      toast("Category name is required", "error");
      return;
    }
    setSubmitting(true);
    try {
      await post("/api/restaurant/menu/categories", {
        name: name.trim(),
        description: description.trim() || undefined,
      });
      toast(`Category ${name.trim()} added`);
      onSaved();
      onClose();
    } catch (e: any) {
      toast(e?.message || "Could not add category", "error");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Add menu category"
      subtitle="Group dishes and drinks for the menu and order picker."
      footer={
        <>
          <Button variant="secondary" type="button" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" form="menu-category-form" disabled={submitting}>
            {submitting ? "Adding…" : "Add category"}
          </Button>
        </>
      }
    >
      <form id="menu-category-form" onSubmit={submit} className="stack">
        <div className="card card-pad">
          <div className="form-grid">
            <Field label="Category name" className="span-2">
              <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Desserts" autoFocus required />
            </Field>
            <Field label="Description (optional)" className="span-2">
              <Textarea
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="What belongs in this section?"
              />
            </Field>
          </div>
        </div>
      </form>
    </Modal>
  );
}

/* ---------------- Tables tab ---------------- */

function TablesTab({ version, onChanged, onNew }: { version: number; onChanged: () => void; onNew: () => void }) {
  const [resDate, setResDate] = useState(todayIso());
  const tablesAsync = useAsync(() => get("/api/restaurant/tables"), [version]);
  const resAsync = useAsync(() => get(`/api/restaurant/table-reservations?date=${resDate}`), [resDate, version]);
  const [busy, setBusy] = useState<string | null>(null);

  const tables: any[] = tablesAsync.data?.tables || [];
  const reservations: any[] = resAsync.data?.reservations || [];
  const freeCount = tables.filter((t) => t.status === "free").length;

  async function setStatus(tr: any, status: string, message: string) {
    setBusy(`${tr.id}:${status}`);
    try {
      await patch(`/api/restaurant/table-reservations/${tr.id}`, { status });
      toast(message);
      onChanged();
    } catch (e: any) {
      toast(e?.message || "Could not update table reservation", "error");
    } finally {
      setBusy(null);
    }
  }

  const today = todayIso();

  return (
    <div className="stack">
      <Card title="Dining room" subtitle={`${tables.length} table${tables.length === 1 ? "" : "s"} · ${freeCount} free right now`}>
        {tablesAsync.loading ? (
          <Loading label="Loading tables" />
        ) : tablesAsync.error ? (
          <div>
            <ErrorNote message={tablesAsync.error} />
            <div className="mt-8">
              <Button variant="secondary" size="sm" onClick={tablesAsync.reload}>
                Try again
              </Button>
            </div>
          </div>
        ) : tables.length === 0 ? (
          <EmptyState icon={<UtensilsCrossed size={18} />} title="No tables configured" text="Tables will appear here once the dining room is set up." />
        ) : (
          <div className="grid grid-3">
            {tables.map((t: any) => (
              <div
                key={t.id}
                className="card card-pad"
                style={{
                  boxShadow: "none",
                  padding: "13px 15px",
                  display: "flex",
                  flexDirection: "column",
                  gap: 8,
                  background: "var(--surface-2)",
                }}
              >
                <div className="between">
                  <div className="display semibold" style={{ fontSize: 18 }}>
                    {t.name}
                  </div>
                  <StatusPill status={t.status} />
                </div>
                <div className="row-wrap small muted" style={{ gap: 10 }}>
                  <span className="row" style={{ gap: 4 }}>
                    <Users size={13} /> Seats {t.capacity}
                  </span>
                  <span className="row" style={{ gap: 4 }}>
                    <MapPin size={13} /> {t.zone}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      <Card
        title="Table reservations"
        subtitle={`${reservations.length} booking${reservations.length === 1 ? "" : "s"} for ${fmtDate(resDate, { weekday: "short", month: "short", day: "numeric" })}`}
        actions={
          <div className="row" style={{ gap: 6 }}>
            <Input
              type="date"
              value={resDate}
              onChange={(e) => setResDate(e.target.value || todayIso())}
              aria-label="Reservation date"
              style={{ width: 150, padding: "5px 9px", fontSize: 12.5 }}
            />
            {resDate !== today && (
              <Button variant="secondary" size="sm" onClick={() => setResDate(today)}>
                Today
              </Button>
            )}
          </div>
        }
      >
        {resAsync.loading ? (
          <Loading label="Loading reservations" />
        ) : resAsync.error ? (
          <div>
            <ErrorNote message={resAsync.error} />
            <div className="mt-8">
              <Button variant="secondary" size="sm" onClick={resAsync.reload}>
                Try again
              </Button>
            </div>
          </div>
        ) : reservations.length === 0 ? (
          <EmptyState
            icon={<CalendarDays size={18} />}
            title="No reservations on this date"
            text="Pick another date or add a table reservation."
            action={
              <Button variant="primary" size="sm" onClick={onNew}>
                <Plus size={14} /> New table reservation
              </Button>
            }
          />
        ) : (
          <div>
            {reservations.map((tr: any) => {
              const rowBusy = busy !== null && busy.startsWith(`${tr.id}:`);
              return (
                <div key={tr.id} className="list-item" style={{ flexWrap: "wrap", rowGap: 8 }}>
                  <Avatar name={tr.name} />
                  <div style={{ flex: "1 1 160px", minWidth: 0 }}>
                    <div className="semibold truncate">{tr.name}</div>
                    <div className="small muted truncate row" style={{ gap: 5 }}>
                      {tr.phone ? (
                        <>
                          <Phone size={11} /> {tr.phone}
                        </>
                      ) : (
                        tr.code
                      )}
                      <span>· Party of {tr.party_size}</span>
                    </div>
                  </div>
                  <div style={{ flex: "0 0 auto", minWidth: 104 }}>
                    <div className="semibold small">{fmtSlot(tr.time)}</div>
                    <div className="small muted">{tr.table_name ? `${tr.table_name}${tr.table_zone ? ` · ${tr.table_zone}` : ""}` : "No table"}</div>
                  </div>
                  <StatusPill status={tr.status} />
                  <div className="row-wrap" style={{ gap: 6, marginLeft: "auto" }}>
                    {tr.status === "pending" && (
                      <>
                        <Button
                          variant="primary"
                          size="sm"
                          disabled={busy !== null}
                          onClick={() => setStatus(tr, "confirmed", `Reservation for ${tr.name} confirmed`)}
                        >
                          Confirm
                        </Button>
                        <Button
                          variant="danger"
                          size="sm"
                          disabled={busy !== null}
                          onClick={() => setStatus(tr, "cancelled", `Reservation for ${tr.name} cancelled`)}
                          aria-label={`Cancel reservation for ${tr.name}`}
                        >
                          Cancel
                        </Button>
                      </>
                    )}
                    {tr.status === "confirmed" && (
                      <>
                        <Button
                          variant="primary"
                          size="sm"
                          disabled={busy !== null}
                          onClick={() => setStatus(tr, "seated", `${tr.name} seated${tr.table_name ? ` at ${tr.table_name}` : ""}`)}
                        >
                          {rowBusy && busy === `${tr.id}:seated` ? "Seating…" : "Seat guests"}
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={busy !== null}
                          onClick={() => setStatus(tr, "no_show", `${tr.name} marked as no-show`)}
                          aria-label={`Mark ${tr.name} as no-show`}
                        >
                          No-show
                        </Button>
                        <Button
                          variant="danger"
                          size="sm"
                          disabled={busy !== null}
                          onClick={() => setStatus(tr, "cancelled", `Reservation for ${tr.name} cancelled`)}
                          aria-label={`Cancel reservation for ${tr.name}`}
                        >
                          Cancel
                        </Button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>
    </div>
  );
}

/* ---------------- New table reservation drawer ---------------- */

function NewTableReservationDrawer({
  open,
  onClose,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: () => void;
}) {
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [date, setDate] = useState(todayIso());
  const [time, setTime] = useState("19:00");
  const [party, setParty] = useState("2");
  const [notes, setNotes] = useState("");
  const [tableId, setTableId] = useState("");
  const [avail, setAvail] = useState<any[]>([]);
  const [availLoading, setAvailLoading] = useState(false);
  const [availErr, setAvailErr] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    setName("");
    setPhone("");
    setDate(todayIso());
    setTime("19:00");
    setParty("2");
    setNotes("");
    setTableId("");
    setAvail([]);
    setAvailErr(null);
    setSubmitting(false);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    if (!date) {
      setAvail([]);
      setAvailErr("Choose a date");
      return;
    }
    if (!/^\d{2}:\d{2}$/.test(time)) {
      setAvail([]);
      setAvailErr("Choose a time");
      return;
    }
    const p = Number(party);
    if (!p || p < 1 || Number.isNaN(p)) {
      setAvail([]);
      setAvailErr("Party size must be at least 1");
      return;
    }
    let alive = true;
    setAvailLoading(true);
    setAvailErr(null);
    const qs = new URLSearchParams({ date, time, party_size: String(p) }).toString();
    get(`/api/restaurant/table-availability?${qs}`)
      .then((d) => {
        if (!alive) return;
        const list: any[] = d.tables || [];
        setAvail(list);
        setTableId((prev) => (prev && !list.some((t) => String(t.id) === prev && t.available) ? "" : prev));
      })
      .catch((e) => {
        if (!alive) return;
        setAvail([]);
        setAvailErr(e?.message || "Could not check table availability");
      })
      .finally(() => {
        if (alive) setAvailLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [open, date, time, party]);

  const availableCount = avail.filter((t) => t.available).length;

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (submitting) return;
    if (!name.trim()) {
      toast("Guest name is required", "error");
      return;
    }
    if (availErr) {
      toast(availErr, "error");
      return;
    }
    if (availLoading || availableCount === 0) {
      toast("No table is available for that slot", "error");
      return;
    }
    setSubmitting(true);
    try {
      const d = await post("/api/restaurant/table-reservations", {
        name: name.trim(),
        phone: phone.trim() || null,
        table_id: tableId ? Number(tableId) : null,
        date,
        time,
        party_size: Number(party),
        notes: notes.trim() || undefined,
        source: "dashboard",
      });
      toast(`Table reserved for ${name.trim()}${d.reservation?.code ? ` (${d.reservation.code})` : ""}`);
      onCreated();
      onClose();
    } catch (e: any) {
      toast(e?.message || "Could not create table reservation", "error");
    } finally {
      setSubmitting(false);
    }
  }

  function optionStyle(selected: boolean): CSSProperties {
    return {
      border: `1px solid ${selected ? "var(--brand)" : "var(--line-strong)"}`,
      background: selected ? "var(--brand-soft)" : "var(--surface)",
      borderRadius: 10,
      padding: "8px 10px",
      textAlign: "left",
      display: "flex",
      flexDirection: "column",
      gap: 2,
      cursor: "pointer",
      flex: "1 1 130px",
      minWidth: 0,
      fontFamily: "inherit",
      color: "var(--text)",
    };
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="New table reservation"
      subtitle="Check availability and assign the best table for the party."
      footer={
        <>
          <Button variant="secondary" type="button" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="primary"
            type="submit"
            form="new-table-reservation-form"
            disabled={submitting || availLoading || availableCount === 0}
          >
            {submitting ? "Reserving…" : "Confirm reservation"}
          </Button>
        </>
      }
    >
      <form id="new-table-reservation-form" onSubmit={submit} className="stack">
        <div className="card card-pad">
          <div className="form-grid">
            <Field label="Guest name" className="span-2">
              <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Tunde Bakare" autoFocus required />
            </Field>
            <Field label="Phone" className="span-2">
              <Input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+234 803 000 0000" inputMode="tel" />
            </Field>
            <Field label="Date">
              <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
            </Field>
            <Field label="Time">
              <Input type="time" value={time} onChange={(e) => setTime(e.target.value)} required />
            </Field>
            <Field label="Party size">
              <Input type="number" min={1} max={30} value={party} onChange={(e) => setParty(e.target.value)} required />
            </Field>
            <Field label="Slot summary">
              <Input
                value={party && date && time ? `${party} guest${Number(party) === 1 ? "" : "s"} · ${fmtDate(date, { month: "short", day: "numeric" })} at ${fmtSlot(time)}` : "—"}
                readOnly
                aria-readonly="true"
                style={{ background: "var(--surface-2)" }}
              />
            </Field>
          </div>
        </div>

        <div className="card card-pad">
          <div className="stack-sm">
            <div className="between">
              <span className="label">Choose a table</span>
              {!availLoading && !availErr && (
                <span className="small muted">
                  {availableCount} of {avail.length} available
                </span>
              )}
            </div>
            {availLoading ? (
              <div className="small muted row" style={{ gap: 8, padding: "6px 0" }}>
                <span className="spinner" style={{ width: 14, height: 14 }} /> Checking table availability…
              </div>
            ) : availErr ? (
              <ErrorNote message={availErr} />
            ) : (
              <>
                <div className="row-wrap" style={{ gap: 8 }}>
                  <button
                    type="button"
                    aria-pressed={tableId === ""}
                    onClick={() => setTableId("")}
                    style={optionStyle(tableId === "")}
                  >
                    <span className="small semibold">Auto-assign</span>
                    <span className="small muted">Best fit for {party || "—"}</span>
                  </button>
                  {avail.map((t: any) => {
                    const selected = tableId === String(t.id);
                    const disabled = !t.available;
                    const os = optionStyle(selected);
                    return (
                      <button
                        key={t.id}
                        type="button"
                        disabled={disabled}
                        aria-pressed={selected}
                        title={disabled ? `${t.name} is not available for this slot` : undefined}
                        onClick={() => setTableId(String(t.id))}
                        style={{
                          ...os,
                          opacity: disabled ? 0.45 : 1,
                          cursor: disabled ? "not-allowed" : "pointer",
                        }}
                      >
                        <span className="small semibold">{t.name}</span>
                        <span className="small muted">
                          Seats {t.capacity} · {t.zone}
                          {disabled ? " · unavailable" : ""}
                        </span>
                      </button>
                    );
                  })}
                </div>
                {avail.length > 0 && availableCount === 0 && (
                  <div className="banner">
                    No table fits {party} guests at {fmtSlot(time)}. Try another time or a smaller party.
                  </div>
                )}
              </>
            )}
          </div>
        </div>

        <div className="card card-pad">
          <Field label="Notes (optional)">
            <Textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Birthday, window seat, high chair…" />
          </Field>
        </div>
      </form>
    </Modal>
  );
}

/* ---------------- Restaurant page ---------------- */

export default function Restaurant() {
  const [tab, setTab] = useState("orders");
  const [version, setVersion] = useState(0);
  const [newOrderOpen, setNewOrderOpen] = useState(false);
  const [itemDrawer, setItemDrawer] = useState<{ open: boolean; item: any | null; categoryId: number | null }>({
    open: false,
    item: null,
    categoryId: null,
  });
  const [catOpen, setCatOpen] = useState(false);
  const [tableResOpen, setTableResOpen] = useState(false);

  const me = useAsync(() => get("/api/auth/me"), []);
  const role = me.data?.user?.role;
  const canManage = role === "admin" || role === "manager";

  const menu = useAsync(() => get("/api/restaurant/menu"), [version]);
  const categories: any[] = menu.data?.categories || [];

  function bump() {
    setVersion((v) => v + 1);
  }

  function replaceItem(updated: any) {
    menu.setData((prev: any) => {
      if (!prev) return prev;
      return {
        ...prev,
        categories: (prev.categories || []).map((c: any) => ({
          ...c,
          items: (c.items || []).map((i: any) => (i.id === updated.id ? { ...i, ...updated } : i)),
        })),
      };
    });
  }

  return (
    <>
      <PageHead
        title="Restaurant"
        subtitle="Kitchen orders, the live menu and table reservations."
        actions={
          <>
            {tab === "orders" && (
              <Button variant="primary" onClick={() => setNewOrderOpen(true)}>
                <Plus size={15} /> New order
              </Button>
            )}
            {tab === "menu" && canManage && (
              <>
                <Button variant="secondary" onClick={() => setCatOpen(true)}>
                  <Plus size={15} /> Add category
                </Button>
                <Button
                  variant="primary"
                  onClick={() => setItemDrawer({ open: true, item: null, categoryId: categories[0]?.id ?? null })}
                >
                  <Plus size={15} /> Add item
                </Button>
              </>
            )}
            {tab === "tables" && (
              <Button variant="primary" onClick={() => setTableResOpen(true)}>
                <Plus size={15} /> New table reservation
              </Button>
            )}
          </>
        }
      />

      <div className="mb-16">
        <Tabs
          active={tab}
          onChange={setTab}
          tabs={[
            { id: "orders", label: "Orders" },
            { id: "menu", label: "Menu" },
            { id: "tables", label: "Tables" },
          ]}
        />
      </div>

      {tab === "orders" && <OrdersTab version={version} onNew={() => setNewOrderOpen(true)} />}
      {tab === "menu" && (
        <MenuTab
          categories={categories}
          loading={menu.loading}
          error={menu.error}
          reload={menu.reload}
          canManage={canManage}
          onItemUpdated={replaceItem}
          onEditItem={(item) => setItemDrawer({ open: true, item, categoryId: item.category_id })}
          onAddItem={(categoryId) => setItemDrawer({ open: true, item: null, categoryId })}
          onAddCategory={() => setCatOpen(true)}
        />
      )}
      {tab === "tables" && <TablesTab version={version} onChanged={bump} onNew={() => setTableResOpen(true)} />}

      <NewOrderDrawer
        open={newOrderOpen}
        onClose={() => setNewOrderOpen(false)}
        onCreated={bump}
        categories={categories}
        menuLoading={menu.loading}
        menuError={menu.error}
        onRetryMenu={menu.reload}
      />
      <MenuItemDrawer
        open={itemDrawer.open}
        item={itemDrawer.item}
        defaultCategoryId={itemDrawer.categoryId}
        categories={categories}
        onClose={() => setItemDrawer({ open: false, item: null, categoryId: null })}
        onSaved={bump}
      />
      <CategoryDrawer open={catOpen} onClose={() => setCatOpen(false)} onSaved={bump} />
      <NewTableReservationDrawer open={tableResOpen} onClose={() => setTableResOpen(false)} onCreated={bump} />
    </>
  );
}
