import { useEffect, useState, type CSSProperties, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import {
  Plus,
  Search,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Users,
  Phone,
  Clock,
  CheckCircle2,
  LogIn,
  LogOut,
  XCircle,
  StickyNote,
  BedDouble,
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
function toIso(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}
function todayIso(): string {
  return toIso(new Date());
}
function addDaysIso(iso: string, n: number): string {
  const d = new Date(iso + "T12:00:00");
  d.setDate(d.getDate() + n);
  return toIso(d);
}
function nightsBetween(a: string, b: string): number {
  if (!a || !b) return 0;
  const t1 = new Date(a + "T12:00:00").getTime();
  const t2 = new Date(b + "T12:00:00").getTime();
  if (Number.isNaN(t1) || Number.isNaN(t2)) return 0;
  return Math.max(0, Math.round((t2 - t1) / 86400000));
}
function parseAmenities(amenities: string | null | undefined): string[] {
  return String(amenities || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}
function chipColors(status: string): CSSProperties {
  switch (status) {
    case "confirmed":
      return { background: "var(--brand-soft)", color: "var(--brand-strong)" };
    case "pending":
      return { background: "var(--gold-soft)", color: "#8a6211" };
    case "checked_in":
      return { background: "var(--blue-soft)", color: "#2d5694" };
    case "cancelled":
      return { background: "#eceae4", color: "#5b6660", textDecoration: "line-through" };
    default:
      return { background: "#eceae4", color: "#5b6660" };
  }
}

function Info({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div>
      <div className="small muted" style={{ fontSize: 11, fontWeight: 600, letterSpacing: "0.03em", textTransform: "uppercase" }}>
        {label}
      </div>
      <div className="semibold" style={{ marginTop: 2, fontSize: 13.5 }}>
        {value}
      </div>
    </div>
  );
}

/* ---------------- Reservation detail drawer ---------------- */

function ReservationDrawer({ id, onClose, onChanged }: { id: number | null; onClose: () => void; onChanged: () => void }) {
  const [res, setRes] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  const [notes, setNotes] = useState("");
  const [savingNotes, setSavingNotes] = useState(false);

  useEffect(() => {
    if (id == null) {
      setRes(null);
      setErr(null);
      return;
    }
    let alive = true;
    setLoading(true);
    setErr(null);
    setRes(null);
    get(`/api/hotel/reservations/${id}`)
      .then((d) => {
        if (!alive) return;
        setRes(d.reservation);
        setNotes(d.reservation?.notes || "");
      })
      .catch((e) => {
        if (alive) setErr(e?.message || "Could not load reservation");
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [id, tick]);

  async function changeStatus(next: string, message: string) {
    if (!res) return;
    setBusy(next);
    try {
      const d = await patch(`/api/hotel/reservations/${res.id}`, { status: next });
      setRes(d.reservation);
      toast(message);
      onChanged();
    } catch (e: any) {
      toast(e?.message || "Could not update reservation", "error");
    } finally {
      setBusy(null);
    }
  }

  async function saveNotes() {
    if (!res) return;
    setSavingNotes(true);
    try {
      const d = await patch(`/api/hotel/reservations/${res.id}`, { notes });
      setRes(d.reservation);
      toast("Notes saved");
      onChanged();
    } catch (e: any) {
      toast(e?.message || "Could not save notes", "error");
    } finally {
      setSavingNotes(false);
    }
  }

  const nights = res ? nightsBetween(res.check_in, res.check_out) : 0;

  return (
    <Modal
      open={id != null}
      onClose={onClose}
      title={res?.code || "Reservation"}
      subtitle={res ? `${res.guest_name} · ${fmtDate(res.check_in)} → ${fmtDate(res.check_out)}` : undefined}
      footer={
        <>
          {res && res.status === "pending" && (
            <>
              <Button variant="danger" size="sm" disabled={busy !== null} onClick={() => changeStatus("cancelled", "Reservation cancelled")}>
                Cancel reservation
              </Button>
              <Button variant="primary" size="sm" disabled={busy !== null} onClick={() => changeStatus("confirmed", "Reservation confirmed")}>
                {busy === "confirmed" ? "Confirming…" : "Confirm reservation"}
              </Button>
            </>
          )}
          {res && res.status === "confirmed" && (
            <>
              <Button variant="danger" size="sm" disabled={busy !== null} onClick={() => changeStatus("cancelled", "Reservation cancelled")}>
                Cancel reservation
              </Button>
              <Button variant="primary" size="sm" disabled={busy !== null} onClick={() => changeStatus("checked_in", "Guest checked in")}>
                {busy === "checked_in" ? "Checking in…" : "Check in guest"}
              </Button>
            </>
          )}
          {res && res.status === "checked_in" && (
            <Button variant="primary" size="sm" disabled={busy !== null} onClick={() => changeStatus("checked_out", "Guest checked out")}>
              {busy === "checked_out" ? "Checking out…" : "Check out guest"}
            </Button>
          )}
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
        </>
      }
    >
      {loading ? (
        <Loading label="Loading reservation" />
      ) : err ? (
        <div className="stack-sm">
          <ErrorNote message={err} />
          <div>
            <Button variant="secondary" size="sm" onClick={() => setTick((t) => t + 1)}>
              Try again
            </Button>
          </div>
        </div>
      ) : res ? (
        <>
          <div className="card card-pad">
            <div className="between" style={{ alignItems: "flex-start" }}>
              <div className="row">
                <Avatar name={res.guest_name} size="lg" />
                <div style={{ minWidth: 0 }}>
                  <div className="semibold" style={{ fontSize: 15 }}>
                    {res.guest_name}
                  </div>
                  <div className="small muted row" style={{ gap: 6, marginTop: 2 }}>
                    {res.phone ? (
                      <>
                        <Phone size={12} /> {res.phone}
                      </>
                    ) : (
                      "No phone on file"
                    )}
                  </div>
                </div>
              </div>
              <StatusPill status={res.status} />
            </div>
            <hr className="divider" style={{ margin: "14px 0" }} />
            <div className="grid grid-2" style={{ gap: 14 }}>
              <Info label="Room" value={`Room ${res.room_number ?? "—"}`} />
              <Info label="Room type" value={titleCase(res.room_type) || "—"} />
              <Info label="Check-in" value={fmtDate(res.check_in, { weekday: "short", month: "short", day: "numeric" })} />
              <Info label="Check-out" value={fmtDate(res.check_out, { weekday: "short", month: "short", day: "numeric" })} />
              <Info label="Nights & guests" value={`${nights} night${nights === 1 ? "" : "s"} · ${res.guests} guest${res.guests === 1 ? "" : "s"}`} />
              <Info label="Source" value={titleCase(res.source)} />
              <Info label="Booked" value={`${timeAgo(res.created_at)} · ${fmtDate(res.created_at, { month: "short", day: "numeric" })}`} />
              <Info label="Total" value={<span style={{ color: "var(--brand-strong)" }}>{fmtMoney(res.total)}</span>} />
            </div>
          </div>

          {res.customer_name && (
            <div className="small muted">
              Linked customer profile: <span className="semibold">{res.customer_name}</span>
            </div>
          )}

          <div className="card card-pad">
            <div className="stack-sm">
              <Field label="Internal notes">
                <Textarea
                  rows={3}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Allergies, late arrival, special requests…"
                />
              </Field>
              <div className="row between">
                <span className="small muted row" style={{ gap: 5 }}>
                  <StickyNote size={13} /> Visible to the team on this booking
                </span>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={saveNotes}
                  disabled={savingNotes || notes === (res.notes || "")}
                >
                  {savingNotes ? "Saving…" : "Save notes"}
                </Button>
              </div>
            </div>
          </div>
        </>
      ) : null}
    </Modal>
  );
}

/* ---------------- New reservation drawer ---------------- */

function NewReservationDrawer({
  open,
  onClose,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: () => void;
}) {
  const [guestName, setGuestName] = useState("");
  const [phone, setPhone] = useState("");
  const [checkIn, setCheckIn] = useState(todayIso());
  const [checkOut, setCheckOut] = useState(addDaysIso(todayIso(), 1));
  const [guests, setGuests] = useState("2");
  const [notes, setNotes] = useState("");
  const [roomId, setRoomId] = useState("");
  const [rooms, setRooms] = useState<any[]>([]);
  const [availLoading, setAvailLoading] = useState(false);
  const [availError, setAvailError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    const t = todayIso();
    setGuestName("");
    setPhone("");
    setCheckIn(t);
    setCheckOut(addDaysIso(t, 1));
    setGuests("2");
    setNotes("");
    setRoomId("");
    setRooms([]);
    setAvailError(null);
    setSubmitting(false);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    if (!checkIn || !checkOut) {
      setRooms([]);
      setAvailError("Choose check-in and check-out dates");
      return;
    }
    if (checkOut <= checkIn) {
      setRooms([]);
      setAvailError("Check-out must be after check-in");
      return;
    }
    const g = Number(guests);
    if (!g || g < 1 || Number.isNaN(g)) {
      setRooms([]);
      setAvailError("Guests must be at least 1");
      return;
    }
    let alive = true;
    setAvailLoading(true);
    setAvailError(null);
    const qs = new URLSearchParams({ check_in: checkIn, check_out: checkOut, guests: String(g) }).toString();
    get(`/api/hotel/availability?${qs}`)
      .then((d) => {
        if (!alive) return;
        const list: any[] = d.rooms || [];
        setRooms(list);
        setRoomId((prev) => {
          if (prev && list.some((r) => String(r.id) === prev)) return prev;
          return list.length === 1 ? String(list[0].id) : "";
        });
      })
      .catch((e) => {
        if (!alive) return;
        setRooms([]);
        setAvailError(e?.message || "Could not check availability");
      })
      .finally(() => {
        if (alive) setAvailLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [open, checkIn, checkOut, guests]);

  const nights = nightsBetween(checkIn, checkOut);
  const selectedRoom = rooms.find((r) => String(r.id) === roomId) || null;
  const total = selectedRoom ? nights * Number(selectedRoom.rate || 0) : 0;

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (submitting) return;
    if (!guestName.trim()) {
      toast("Guest name is required", "error");
      return;
    }
    if (!checkIn || !checkOut || checkOut <= checkIn) {
      toast("Check-out must be after check-in", "error");
      return;
    }
    if (!selectedRoom) {
      toast("Select an available room first", "error");
      return;
    }
    setSubmitting(true);
    try {
      const d = await post("/api/hotel/reservations", {
        guest_name: guestName.trim(),
        phone: phone.trim() || null,
        check_in: checkIn,
        check_out: checkOut,
        guests: Number(guests),
        room_id: selectedRoom.id,
        notes: notes.trim() || undefined,
        source: "dashboard",
      });
      toast(`Reservation ${d.reservation?.code || ""} confirmed for ${guestName.trim()}`);
      onCreated();
      onClose();
    } catch (e: any) {
      toast(e?.message || "Could not create reservation", "error");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="New reservation"
      subtitle="Check live room availability and book in one step."
      footer={
        <>
          <Button variant="secondary" onClick={onClose} type="button">
            Cancel
          </Button>
          <Button
            variant="primary"
            type="submit"
            form="new-reservation-form"
            disabled={submitting || availLoading || !selectedRoom}
          >
            {submitting ? "Creating…" : "Confirm reservation"}
          </Button>
        </>
      }
    >
      <form id="new-reservation-form" onSubmit={submit} className="stack">
        <div className="card card-pad">
          <div className="form-grid">
            <Field label="Guest name" className="span-2">
              <Input
                value={guestName}
                onChange={(e) => setGuestName(e.target.value)}
                placeholder="e.g. Chidinma Okafor"
                autoFocus
                required
              />
            </Field>
            <Field label="Phone" className="span-2">
              <Input
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+234 803 000 0000"
                inputMode="tel"
              />
            </Field>
            <Field label="Check-in">
              <Input
                type="date"
                value={checkIn}
                onChange={(e) => {
                  const v = e.target.value;
                  setCheckIn(v);
                  if (v && checkOut <= v) setCheckOut(addDaysIso(v, 1));
                }}
                required
              />
            </Field>
            <Field label="Check-out">
              <Input type="date" value={checkOut} min={checkIn ? addDaysIso(checkIn, 1) : undefined} onChange={(e) => setCheckOut(e.target.value)} required />
            </Field>
            <Field label="Guests">
              <Input
                type="number"
                min={1}
                max={12}
                value={guests}
                onChange={(e) => setGuests(e.target.value)}
                required
              />
            </Field>
            <Field label="Nights">
              <Input value={`${nights} night${nights === 1 ? "" : "s"}`} readOnly aria-readonly="true" style={{ background: "var(--surface-2)" }} />
            </Field>
          </div>
        </div>

        <div className="card card-pad">
          <div className="stack-sm">
            <Field label="Room">
              {availLoading ? (
                <div className="small muted row" style={{ gap: 8, padding: "6px 0" }}>
                  <span className="spinner" style={{ width: 14, height: 14 }} /> Checking availability…
                </div>
              ) : availError ? (
                <ErrorNote message={availError} />
              ) : rooms.length === 0 ? (
                <div className="banner">No rooms available for these dates and party size. Try different dates or fewer guests.</div>
              ) : (
                <Select value={roomId} onChange={(e) => setRoomId(e.target.value)} aria-label="Select an available room">
                  <option value="">Select a room ({rooms.length} available)</option>
                  {rooms.map((r: any) => (
                    <option key={r.id} value={r.id}>
                      Room {r.number} · {titleCase(r.type)} · sleeps {r.capacity} · {fmtMoney(r.rate)}/night
                    </option>
                  ))}
                </Select>
              )}
            </Field>

            {selectedRoom && (
              <div
                style={{
                  background: "var(--brand-soft)",
                  borderRadius: 10,
                  padding: "10px 12px",
                  display: "flex",
                  flexDirection: "column",
                  gap: 6,
                }}
              >
                <div className="between" style={{ gap: 8 }}>
                  <span className="semibold">
                    Room {selectedRoom.number} · {titleCase(selectedRoom.type)}
                  </span>
                  <span className="small muted">Sleeps {selectedRoom.capacity}</span>
                </div>
                <div className="between small" style={{ color: "var(--brand-strong)" }}>
                  <span>
                    {nights} night{nights === 1 ? "" : "s"} × {fmtMoney(selectedRoom.rate)}
                  </span>
                  <span className="semibold">{fmtMoney(total)}</span>
                </div>
              </div>
            )}

            <div className="between" style={{ paddingTop: 6, borderTop: "1px solid var(--line)" }}>
              <span className="small muted semibold">Live total</span>
              <span className="display semibold" style={{ fontSize: 20 }}>
                {fmtMoney(total)}
              </span>
            </div>
          </div>
        </div>

        <div className="card card-pad">
          <Field label="Notes (optional)">
            <Textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Arrival time, preferences, special requests…" />
          </Field>
        </div>
      </form>
    </Modal>
  );
}

/* ---------------- Add room drawer ---------------- */

function AddRoomDrawer({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: () => void }) {
  const [number, setNumber] = useState("");
  const [type, setType] = useState("Standard");
  const [floor, setFloor] = useState("1");
  const [capacity, setCapacity] = useState("2");
  const [rate, setRate] = useState("");
  const [amenities, setAmenities] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    setNumber("");
    setType("Standard");
    setFloor("1");
    setCapacity("2");
    setRate("");
    setAmenities("");
    setSubmitting(false);
  }, [open]);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (submitting) return;
    if (!number.trim()) {
      toast("Room number is required", "error");
      return;
    }
    if (!type.trim()) {
      toast("Room type is required", "error");
      return;
    }
    if (!rate || Number(rate) <= 0) {
      toast("Enter a nightly rate greater than 0", "error");
      return;
    }
    setSubmitting(true);
    try {
      const d = await post("/api/hotel/rooms", {
        number: number.trim(),
        type: type.trim(),
        floor: Number(floor) || 1,
        capacity: Number(capacity) || 2,
        rate: Number(rate),
        amenities: amenities.trim() || undefined,
      });
      toast(`Room ${d.room?.number || number.trim()} added`);
      onCreated();
      onClose();
    } catch (e: any) {
      toast(e?.message || "Could not add room", "error");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Add room"
      subtitle="New rooms are available for booking straight away."
      footer={
        <>
          <Button variant="secondary" type="button" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" form="add-room-form" disabled={submitting}>
            {submitting ? "Adding…" : "Add room"}
          </Button>
        </>
      }
    >
      <form id="add-room-form" onSubmit={submit} className="stack">
        <div className="card card-pad">
          <div className="form-grid">
            <Field label="Room number">
              <Input value={number} onChange={(e) => setNumber(e.target.value)} placeholder="e.g. 305" autoFocus required />
            </Field>
            <Field label="Room type">
              <Select value={type} onChange={(e) => setType(e.target.value)}>
                <option value="Standard">Standard</option>
                <option value="Deluxe">Deluxe</option>
                <option value="Suite">Suite</option>
                <option value="Family">Family</option>
              </Select>
            </Field>
            <Field label="Floor">
              <Input type="number" min={0} value={floor} onChange={(e) => setFloor(e.target.value)} />
            </Field>
            <Field label="Capacity (guests)">
              <Input type="number" min={1} max={12} value={capacity} onChange={(e) => setCapacity(e.target.value)} />
            </Field>
            <Field label="Rate per night (₦)" className="span-2">
              <Input type="number" min={0} step={1000} value={rate} onChange={(e) => setRate(e.target.value)} placeholder="e.g. 85000" required />
            </Field>
            <Field label="Amenities (comma separated)" className="span-2">
              <Input value={amenities} onChange={(e) => setAmenities(e.target.value)} placeholder="Wi-Fi, Smart TV, Breakfast, Balcony" />
            </Field>
          </div>
        </div>
      </form>
    </Modal>
  );
}

/* ---------------- Reservations tab ---------------- */

function ReservationsTab({ version, onOpen, onNew }: { version: number; onOpen: (id: number) => void; onNew: () => void }) {
  const [status, setStatus] = useState("all");
  const [q, setQ] = useState("");
  const [debouncedQ, setDebouncedQ] = useState("");

  useEffect(() => {
    const t = setTimeout(() => setDebouncedQ(q.trim()), 250);
    return () => clearTimeout(t);
  }, [q]);

  const { data, loading, error, reload } = useAsync(
    () => {
      const qs = new URLSearchParams();
      if (status !== "all") qs.set("status", status);
      if (debouncedQ) qs.set("q", debouncedQ);
      const s = qs.toString();
      return get(`/api/hotel/reservations${s ? `?${s}` : ""}`);
    },
    [status, debouncedQ, version],
  );

  const reservations: any[] = data?.reservations || [];

  function onRowKey(e: KeyboardEvent<HTMLTableRowElement>, id: number) {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      onOpen(id);
    }
  }

  return (
    <div className="stack">
      <div className="row-wrap between">
        <Tabs
          active={status}
          onChange={setStatus}
          tabs={[
            { id: "all", label: "All" },
            { id: "pending", label: "Pending" },
            { id: "confirmed", label: "Confirmed" },
            { id: "checked_in", label: "Checked in" },
            { id: "checked_out", label: "Checked out" },
            { id: "cancelled", label: "Cancelled" },
          ]}
        />
        <div style={{ position: "relative", width: "min(270px, 100%)" }}>
          <Search
            size={15}
            className="muted"
            style={{ position: "absolute", left: 10, top: "50%", transform: "translateY(-50%)", pointerEvents: "none" }}
          />
          <Input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search guest, phone, code…"
            aria-label="Search reservations"
            style={{ paddingLeft: 32 }}
          />
        </div>
      </div>

      <Card noPad bodyClass="table-wrap">
        {loading ? (
          <Loading label="Loading reservations" />
        ) : error ? (
          <div style={{ padding: 18 }}>
            <ErrorNote message={error} />
            <div className="mt-8">
              <Button variant="secondary" size="sm" onClick={reload}>
                Try again
              </Button>
            </div>
          </div>
        ) : reservations.length === 0 ? (
          <EmptyState
            icon={<CalendarDays size={18} />}
            title="No reservations found"
            text={status !== "all" || debouncedQ ? "Try a different filter or search term." : "Create the first reservation to fill the calendar."}
            action={
              <Button variant="primary" size="sm" onClick={onNew}>
                <Plus size={14} /> New reservation
              </Button>
            }
          />
        ) : (
          <table className="table table-compact">
            <thead>
              <tr>
                <th>Guest</th>
                <th>Room</th>
                <th>Dates</th>
                <th>Nights</th>
                <th>Guests</th>
                <th>Status</th>
                <th className="right">Total</th>
                <th>Source</th>
                <th>Booked</th>
              </tr>
            </thead>
            <tbody>
              {reservations.map((r: any) => {
                const nights = nightsBetween(r.check_in, r.check_out);
                return (
                  <tr
                    key={r.id}
                    className="clickable"
                    tabIndex={0}
                    onClick={() => onOpen(r.id)}
                    onKeyDown={(e) => onRowKey(e, r.id)}
                    aria-label={`Open reservation ${r.code} for ${r.guest_name}`}
                  >
                    <td>
                      <div className="row" style={{ gap: 9 }}>
                        <Avatar name={r.guest_name} />
                        <div style={{ minWidth: 0 }}>
                          <div className="semibold truncate">{r.guest_name}</div>
                          <div className="small muted truncate">{r.phone || r.code}</div>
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
                    <td>{nights}</td>
                    <td>{r.guests}</td>
                    <td>
                      <StatusPill status={r.status} />
                    </td>
                    <td className="right semibold nowrap">{fmtMoney(r.total)}</td>
                    <td>
                      <Badge tone="gray">{titleCase(r.source)}</Badge>
                    </td>
                    <td className="small muted nowrap">{timeAgo(r.created_at)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </Card>
    </div>
  );
}

/* ---------------- Rooms tab ---------------- */

function RoomsTab({ version, canManage, onAdd }: { version: number; canManage: boolean; onAdd: () => void }) {
  const { data, loading, error, reload } = useAsync(() => get("/api/hotel/rooms"), [version]);
  const [busyId, setBusyId] = useState<number | null>(null);
  const rooms: any[] = data?.rooms || [];

  async function changeStatus(room: any, next: string) {
    if (next === room.status) return;
    setBusyId(room.id);
    try {
      await patch(`/api/hotel/rooms/${room.id}`, { status: next });
      toast(`Room ${room.number} marked ${titleCase(next)}`);
      reload();
    } catch (e: any) {
      toast(e?.message || "Could not update room status", "error");
      reload();
    } finally {
      setBusyId(null);
    }
  }

  if (loading) return <Loading label="Loading rooms" />;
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
  if (rooms.length === 0) {
    return (
      <Card>
        <EmptyState
          icon={<BedDouble size={18} />}
          title="No rooms yet"
          text="Add your first room to start taking reservations."
          action={
            canManage ? (
              <Button variant="primary" size="sm" onClick={onAdd}>
                <Plus size={14} /> Add room
              </Button>
            ) : undefined
          }
        />
      </Card>
    );
  }

  const counts = rooms.reduce((acc: Record<string, number>, r: any) => {
    acc[r.status] = (acc[r.status] || 0) + 1;
    return acc;
  }, {});

  return (
    <div className="stack">
      {!canManage && (
        <div className="banner">
          <Clock size={15} /> Room status changes are limited to managers and admins — you are viewing rooms read-only.
        </div>
      )}
      <div className="row-wrap" style={{ gap: 8 }}>
        <Badge tone="green">{counts.available || 0} available</Badge>
        <Badge tone="blue">{counts.occupied || 0} occupied</Badge>
        <Badge tone="amber">{counts.cleaning || 0} cleaning</Badge>
        <Badge tone="red">{counts.maintenance || 0} maintenance</Badge>
        <span className="small muted">{rooms.length} rooms total</span>
      </div>
      <div className="grid grid-3">
        {rooms.map((r: any) => {
          const amenities = parseAmenities(r.amenities);
          return (
            <div
              key={r.id}
              className="card"
              style={{ padding: "16px 18px", display: "flex", flexDirection: "column", gap: 11 }}
            >
              <div className="between" style={{ alignItems: "flex-start" }}>
                <div className="row" style={{ gap: 10 }}>
                  <div
                    style={{
                      width: 40,
                      height: 40,
                      borderRadius: 11,
                      background: "var(--brand-soft)",
                      color: "var(--brand-strong)",
                      display: "grid",
                      placeItems: "center",
                      fontWeight: 700,
                      fontFamily: "var(--font-display)",
                      fontSize: 15,
                      flexShrink: 0,
                    }}
                  >
                    {r.number}
                  </div>
                  <div>
                    <div className="semibold">{titleCase(r.type)}</div>
                    <div className="small muted">
                      Floor {r.floor} · Sleeps {r.capacity}
                    </div>
                  </div>
                </div>
                <StatusPill status={r.status} />
              </div>

              <div className="between" style={{ alignItems: "baseline" }}>
                <span className="small muted">Rate per night</span>
                <span className="display semibold" style={{ fontSize: 18 }}>
                  {fmtMoney(r.rate)}
                </span>
              </div>

              {amenities.length > 0 && (
                <div className="row-wrap" style={{ gap: 5 }}>
                  {amenities.slice(0, 4).map((a) => (
                    <span key={a} className="pill pill-gray" style={{ fontWeight: 500 }}>
                      {a}
                    </span>
                  ))}
                  {amenities.length > 4 && <span className="small muted">+{amenities.length - 4}</span>}
                </div>
              )}

              <hr className="divider" />

              <div className="row between" style={{ gap: 8 }}>
                <span className="small muted semibold row" style={{ gap: 5 }}>
                  <Users size={13} /> Room status
                </span>
                <Select
                  aria-label={`Change status for room ${r.number}`}
                  value={r.status}
                  disabled={!canManage || busyId === r.id}
                  title={!canManage ? "Only managers and admins can change room status" : undefined}
                  onChange={(e) => changeStatus(r, e.target.value)}
                  style={{ width: 142, padding: "5px 8px", fontSize: 12.5 }}
                >
                  <option value="available">Available</option>
                  <option value="occupied">Occupied</option>
                  <option value="cleaning">Cleaning</option>
                  <option value="maintenance">Maintenance</option>
                </Select>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* ---------------- Calendar tab ---------------- */

function CalendarTab({ version, onOpen }: { version: number; onOpen: (id: number) => void }) {
  const now = new Date();
  const currentMonth = `${now.getFullYear()}-${pad2(now.getMonth() + 1)}`;
  const [month, setMonth] = useState(currentMonth);
  const { data, loading, error, reload } = useAsync(() => get(`/api/hotel/calendar?month=${month}`), [month, version]);

  const [yStr, mStr] = month.split("-");
  const year = Number(yStr) || now.getFullYear();
  const monthIdx = Math.max(1, Math.min(12, Number(mStr) || now.getMonth() + 1));
  const first = new Date(year, monthIdx - 1, 1);
  const daysInMonth = new Date(year, monthIdx, 0).getDate();
  const lead = first.getDay();
  const monthLabel = first.toLocaleDateString("en-US", { month: "long", year: "numeric" });
  const today = todayIso();

  const reservations: any[] = data?.reservations || [];
  const cells: (number | null)[] = [
    ...Array.from({ length: lead }, () => null),
    ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
  ];

  function shiftMonth(delta: number) {
    const d = new Date(year, monthIdx - 1 + delta, 1);
    setMonth(`${d.getFullYear()}-${pad2(d.getMonth() + 1)}`);
  }

  const weekdays = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

  return (
    <Card
      title={monthLabel}
      subtitle={`${reservations.length} stay${reservations.length === 1 ? "" : "s"} overlapping this month`}
      actions={
        <>
          <Button variant="secondary" size="sm" aria-label="Previous month" onClick={() => shiftMonth(-1)}>
            <ChevronLeft size={15} />
          </Button>
          <Button variant="secondary" size="sm" aria-label="Next month" onClick={() => shiftMonth(1)}>
            <ChevronRight size={15} />
          </Button>
          <Button variant="secondary" size="sm" onClick={() => setMonth(currentMonth)} disabled={month === currentMonth}>
            Today
          </Button>
        </>
      }
    >
      {loading ? (
        <Loading label="Loading calendar" />
      ) : error ? (
        <div>
          <ErrorNote message={error} />
          <div className="mt-8">
            <Button variant="secondary" size="sm" onClick={reload}>
              Try again
            </Button>
          </div>
        </div>
      ) : (
        <>
          {reservations.length === 0 && (
            <div className="banner mb-16">
              <CalendarDays size={15} /> No stays in {monthLabel}. Use the arrows to browse other months.
            </div>
          )}
          <div className="row-wrap mb-16" style={{ gap: 12 }}>
            <span className="small muted row" style={{ gap: 6 }}>
              <span className="legend-swatch" style={{ background: "var(--brand)", marginRight: 0 }} /> Confirmed
            </span>
            <span className="small muted row" style={{ gap: 6 }}>
              <span className="legend-swatch" style={{ background: "var(--gold)", marginRight: 0 }} /> Pending
            </span>
            <span className="small muted row" style={{ gap: 6 }}>
              <span className="legend-swatch" style={{ background: "var(--blue)", marginRight: 0 }} /> In-house
            </span>
          </div>
          <div style={{ overflowX: "auto", paddingBottom: 4 }}>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(7, minmax(0, 1fr))", gap: 6, minWidth: 660 }}>
              {weekdays.map((w) => (
                <div key={w} className="small muted semibold" style={{ textAlign: "center", padding: "2px 0 4px" }}>
                  {w}
                </div>
              ))}
              {cells.map((day, i) => {
                if (day === null) return <div key={`blank-${i}`} />;
                const dateStr = `${month}-${pad2(day)}`;
                const dayRes = reservations.filter((r) => r.check_in && r.check_out && r.check_in <= dateStr && dateStr < r.check_out);
                const isToday = dateStr === today;
                return (
                  <div
                    key={dateStr}
                    style={{
                      minHeight: 104,
                      borderRadius: 10,
                      padding: "6px 6px 7px",
                      border: isToday ? "1.5px solid var(--brand)" : "1px solid var(--line)",
                      background: isToday ? "var(--surface)" : "var(--surface-2)",
                      display: "flex",
                      flexDirection: "column",
                      gap: 4,
                      minWidth: 0,
                    }}
                  >
                    <div
                      className="small nowrap"
                      style={{
                        fontWeight: 700,
                        color: isToday ? "var(--brand-strong)" : "var(--muted)",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                      }}
                    >
                      <span>{day}</span>
                      {isToday && <span style={{ fontSize: 9.5, letterSpacing: "0.04em" }}>TODAY</span>}
                    </div>
                    {dayRes.slice(0, 3).map((r: any) => {
                      const first = String(r.guest_name || "Guest").split(/\s+/)[0];
                      const cs = chipColors(r.status);
                      return (
                        <button
                          key={r.id}
                          type="button"
                          onClick={() => onOpen(r.id)}
                          title={`${r.guest_name} · Room ${r.room_number ?? "—"} · ${fmtDate(r.check_in)} → ${fmtDate(r.check_out)} · ${titleCase(r.status)}`}
                          style={{
                            display: "block",
                            width: "100%",
                            textAlign: "left",
                            border: "none",
                            cursor: "pointer",
                            borderRadius: 5,
                            padding: "2px 5px",
                            fontSize: 10.5,
                            fontWeight: 600,
                            fontFamily: "inherit",
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                            whiteSpace: "nowrap",
                            ...cs,
                          }}
                        >
                          {first} · {r.room_number ?? "—"}
                        </button>
                      );
                    })}
                    {dayRes.length > 3 && (
                      <div className="small muted" style={{ fontSize: 10, paddingLeft: 3 }}>
                        +{dayRes.length - 3} more
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </>
      )}
    </Card>
  );
}

/* ---------------- Hotel page ---------------- */

export default function Hotel() {
  const [tab, setTab] = useState("reservations");
  const [version, setVersion] = useState(0);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [newOpen, setNewOpen] = useState(false);
  const [addRoomOpen, setAddRoomOpen] = useState(false);
  const me = useAsync(() => get("/api/auth/me"), []);
  const role = me.data?.user?.role;
  const canManage = role === "admin" || role === "manager";

  function bump() {
    setVersion((v) => v + 1);
  }

  return (
    <>
      <PageHead
        title="Hotel & rooms"
        subtitle="Reservations, room status and the stay calendar."
        actions={
          <>
            {(tab === "reservations" || tab === "calendar") && (
              <Button variant="primary" onClick={() => setNewOpen(true)}>
                <Plus size={15} /> New reservation
              </Button>
            )}
            {tab === "rooms" && canManage && (
              <Button variant="primary" onClick={() => setAddRoomOpen(true)}>
                <Plus size={15} /> Add room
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
            { id: "reservations", label: "Reservations" },
            { id: "rooms", label: "Rooms" },
            { id: "calendar", label: "Calendar" },
          ]}
        />
      </div>

      {tab === "reservations" && <ReservationsTab version={version} onOpen={setSelectedId} onNew={() => setNewOpen(true)} />}
      {tab === "rooms" && <RoomsTab version={version} canManage={canManage} onAdd={() => setAddRoomOpen(true)} />}
      {tab === "calendar" && <CalendarTab version={version} onOpen={setSelectedId} />}

      <ReservationDrawer id={selectedId} onClose={() => setSelectedId(null)} onChanged={bump} />
      <NewReservationDrawer open={newOpen} onClose={() => setNewOpen(false)} onCreated={bump} />
      <AddRoomDrawer open={addRoomOpen} onClose={() => setAddRoomOpen(false)} onCreated={bump} />
    </>
  );
}
