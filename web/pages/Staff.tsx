import { useState } from "react";
import { UserPlus, Pencil, RefreshCw, History, Users } from "lucide-react";
import { get, post, patch, timeAgo, titleCase } from "../lib/api";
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
  EmptyState,
  Loading,
  ErrorNote,
  Avatar,
  toast,
  useAsync,
} from "../components/ui";

interface StaffFormState {
  name: string;
  role: string;
  department: string;
  phone: string;
  email: string;
  shift: string;
  status: string;
  notes: string;
  login_role: string;
  password: string;
  login_active: boolean;
}

const EMPTY_FORM: StaffFormState = {
  name: "",
  role: "",
  department: "",
  phone: "",
  email: "",
  shift: "Morning",
  status: "active",
  notes: "",
  login_role: "none",
  password: "",
  login_active: true,
};

const LOGIN_TONES: Record<string, "violet" | "blue" | "green"> = {
  admin: "violet",
  manager: "blue",
  staff: "green",
};

function parseMaybe(v: any): any {
  if (typeof v === "string") {
    try {
      return JSON.parse(v);
    } catch {
      return v;
    }
  }
  return v;
}

function detailSummary(detail: any): string {
  if (detail == null || detail === "") return "";
  const d = parseMaybe(detail);
  if (typeof d === "string") return d;
  if (typeof d === "object") {
    return Object.entries(d)
      .filter(([, v]) => v !== null && v !== undefined && v !== "")
      .slice(0, 4)
      .map(([k, v]) => `${titleCase(k)}: ${typeof v === "object" ? JSON.stringify(v) : String(v)}`)
      .join(" · ");
  }
  return String(d);
}

export default function Staff() {
  const meQ = useAsync(() => get("/api/auth/me"), []);
  const staffQ = useAsync(() => get("/api/staff"), []);
  const auditQ = useAsync(() => get("/api/audit?limit=30"), []);

  const isAdmin = meQ.data?.user?.role === "admin";
  const employees: any[] = staffQ.data?.employees || [];
  const entries: any[] = auditQ.data?.entries || [];

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editing, setEditing] = useState<any>(null);
  const [form, setForm] = useState<StaffFormState>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  function patchForm(patchValue: Partial<StaffFormState>) {
    setForm((f) => ({ ...f, ...patchValue }));
  }

  function openAdd() {
    setEditing(null);
    setForm(EMPTY_FORM);
    setFormError(null);
    setDrawerOpen(true);
  }

  function openEdit(e: any) {
    setEditing(e);
    setForm({
      name: e.name || "",
      role: e.role || "",
      department: e.department || "",
      phone: e.phone || "",
      email: e.email || "",
      shift: e.shift || "Morning",
      status: e.status || "active",
      notes: e.notes || "",
      login_role: e.login?.role || "none",
      password: "",
      login_active: e.login ? !!e.login.active : true,
    });
    setFormError(null);
    setDrawerOpen(true);
  }

  async function save() {
    if (saving) return;
    if (!form.name.trim() || !form.role.trim() || !form.department.trim()) {
      setFormError("Name, job role and department are required.");
      toast("Fill in name, job role and department", "error");
      return;
    }
    if (!editing && form.login_role !== "none" && !form.email.trim()) {
      setFormError("A work email is required to create a staff login.");
      toast("Work email is required for a login", "error");
      return;
    }
    setSaving(true);
    setFormError(null);
    try {
      if (editing) {
        await patch(`/api/staff/${editing.id}`, {
          name: form.name.trim(),
          role: form.role.trim(),
          department: form.department.trim(),
          phone: form.phone.trim(),
          email: form.email.trim(),
          shift: form.shift,
          status: form.status,
          notes: form.notes.trim(),
          login_role: form.login_role,
          login_active: form.login_active,
        });
        toast("Employee updated");
      } else {
        const body: any = {
          name: form.name.trim(),
          role: form.role.trim(),
          department: form.department.trim(),
          phone: form.phone.trim(),
          email: form.email.trim(),
          shift: form.shift,
          status: form.status,
          notes: form.notes.trim(),
          login_role: form.login_role,
        };
        if (form.login_role !== "none") body.password = form.password.trim() || undefined;
        await post("/api/staff", body);
        toast("Employee added");
      }
      setDrawerOpen(false);
      staffQ.reload();
      auditQ.reload();
    } catch (e: any) {
      const msg = e?.message || "Could not save employee";
      setFormError(msg);
      toast(msg, "error");
    } finally {
      setSaving(false);
    }
  }

  const loginRole = form.login_role;
  const showLoginFields = loginRole !== "none";

  return (
    <>
      <PageHead
        title="Team & roles"
        subtitle="Staff directory, system logins and the audit trail of everything that changes."
        actions={
          <>
            <Button variant="secondary" onClick={() => { staffQ.reload(); auditQ.reload(); }} aria-label="Refresh team and audit log">
              <RefreshCw size={15} />
            </Button>
            {isAdmin && (
              <Button variant="primary" onClick={openAdd}>
                <UserPlus size={15} /> Add employee
              </Button>
            )}
          </>
        }
      />

      {meQ.data && !isAdmin && (
        <div className="banner mb-16">
          <Users size={15} />
          <span>Only admins can add or edit team members. You can view the directory and recent activity.</span>
        </div>
      )}

      <Card title="Employees" subtitle={`${employees.length} team member${employees.length === 1 ? "" : "s"}`} noPad>
        {staffQ.loading && !staffQ.data ? (
          <Loading label="Loading team" />
        ) : staffQ.error && !staffQ.data ? (
          <div style={{ padding: 16 }} className="stack-sm">
            <ErrorNote message={staffQ.error} />
            <div>
              <Button size="sm" variant="secondary" onClick={staffQ.reload}>
                Try again
              </Button>
            </div>
          </div>
        ) : employees.length === 0 ? (
          <EmptyState
            icon={<Users size={19} />}
            title="No employees yet"
            text="Add your first team member to start assigning roles and logins."
            action={
              isAdmin ? (
                <Button size="sm" variant="primary" onClick={openAdd}>
                  <UserPlus size={14} /> Add employee
                </Button>
              ) : undefined
            }
          />
        ) : (
          <div className="table-wrap">
            <table className="table table-compact">
              <thead>
                <tr>
                  <th>Employee</th>
                  <th>Job role</th>
                  <th>Department</th>
                  <th>Contact</th>
                  <th>Shift</th>
                  <th>Status</th>
                  <th>Login</th>
                  {isAdmin && <th aria-label="Actions" />}
                </tr>
              </thead>
              <tbody>
                {employees.map((e) => (
                  <tr key={e.id}>
                    <td>
                      <div className="row" style={{ gap: 10 }}>
                        <Avatar name={e.name} />
                        <div style={{ minWidth: 0 }}>
                          <div className="semibold nowrap">{e.name}</div>
                          {e.notes && (
                            <div className="small muted truncate" style={{ maxWidth: 210 }} title={e.notes}>
                              {e.notes}
                            </div>
                          )}
                        </div>
                      </div>
                    </td>
                    <td className="nowrap">{e.role}</td>
                    <td className="nowrap">
                      <span className="pill pill-gray" style={{ textTransform: "none" }}>
                        {e.department}
                      </span>
                    </td>
                    <td>
                      <div className="small nowrap">{e.phone || <span className="muted">—</span>}</div>
                      <div className="small muted truncate" style={{ maxWidth: 200 }}>
                        {e.email || ""}
                      </div>
                    </td>
                    <td className="small nowrap">{e.shift || "—"}</td>
                    <td>
                      <StatusPill status={e.status || "active"} />
                    </td>
                    <td>
                      {e.login ? (
                        <div className="stack-sm" style={{ gap: 4 }}>
                          <div className="row-wrap" style={{ gap: 5 }}>
                            <Badge tone={LOGIN_TONES[e.login.role] || "gray"}>{titleCase(e.login.role)}</Badge>
                            {!e.login.active && <Badge tone="red">Inactive</Badge>}
                          </div>
                          <div className="small muted truncate" style={{ maxWidth: 180 }}>
                            {e.login.email}
                          </div>
                        </div>
                      ) : (
                        <span className="small muted">No login</span>
                      )}
                    </td>
                    {isAdmin && (
                      <td className="right">
                        <Button size="sm" variant="secondary" onClick={() => openEdit(e)} aria-label={`Edit ${e.name}`}>
                          <Pencil size={13} /> Edit
                        </Button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <div className="mt-24">
        <Card
          title="Audit log"
          subtitle="Latest 30 actions across Palmcourt OS"
          actions={
            <Button
              size="sm"
              variant="ghost"
              className="btn-icon"
              onClick={auditQ.reload}
              aria-label="Refresh audit log"
              title="Refresh audit log"
            >
              <RefreshCw size={14} />
            </Button>
          }
        >
          {auditQ.loading && !auditQ.data ? (
            <Loading label="Loading audit log" />
          ) : auditQ.error && !auditQ.data ? (
            <ErrorNote message={auditQ.error} />
          ) : entries.length === 0 ? (
            <EmptyState icon={<History size={18} />} title="No activity yet" text="Changes made across the platform will be recorded here." />
          ) : (
            <div style={{ maxHeight: 440, overflowY: "auto" }}>
              {entries.map((entry: any) => {
                const summary = detailSummary(entry.detail);
                return (
                  <div key={entry.id} className="list-item" style={{ alignItems: "flex-start" }}>
                    <div
                      style={{
                        width: 32,
                        height: 32,
                        borderRadius: 9,
                        background: "#eceae4",
                        color: "#5b6660",
                        display: "grid",
                        placeItems: "center",
                        flexShrink: 0,
                      }}
                    >
                      <History size={15} />
                    </div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div className="row-wrap" style={{ gap: 6 }}>
                        <span className="semibold small">{entry.actor || "system"}</span>
                        <code
                          style={{
                            fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
                            fontSize: 11,
                            background: "var(--surface-2)",
                            border: "1px solid var(--line)",
                            borderRadius: 5,
                            padding: "1px 6px",
                            color: "var(--ink-2)",
                          }}
                        >
                          {entry.action}
                        </code>
                        {entry.entity && (
                          <span className="small muted nowrap">
                            {entry.entity}
                            {entry.entity_id ? ` #${entry.entity_id}` : ""}
                          </span>
                        )}
                      </div>
                      {summary && (
                        <div className="small muted truncate" style={{ marginTop: 3 }} title={summary}>
                          {summary}
                        </div>
                      )}
                    </div>
                    <span className="small muted nowrap" style={{ flexShrink: 0 }}>
                      {timeAgo(entry.created_at)}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </Card>
      </div>

      <Modal
        open={drawerOpen}
        onClose={() => {
          if (!saving) setDrawerOpen(false);
        }}
        title={editing ? "Edit employee" : "Add employee"}
        subtitle={editing ? editing.name : "Add a team member and optional system login."}
        footer={
          <>
            <Button type="button" variant="secondary" onClick={() => setDrawerOpen(false)} disabled={saving}>
              Cancel
            </Button>
            <Button type="submit" form="staff-form" variant="primary" disabled={saving}>
              {saving ? "Saving…" : editing ? "Save changes" : "Add employee"}
            </Button>
          </>
        }
      >
        {formError && <ErrorNote message={formError} />}
        <form
          id="staff-form"
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
        >
          <div className="form-grid">
            <Field label="Full name">
              <Input
                value={form.name}
                onChange={(e) => patchForm({ name: e.target.value })}
                placeholder="e.g. Amaka Okafor"
                autoComplete="off"
              />
            </Field>
            <Field label="Job role">
              <Input
                value={form.role}
                onChange={(e) => patchForm({ role: e.target.value })}
                placeholder="e.g. Front Desk"
                autoComplete="off"
              />
            </Field>
            <Field label="Department">
              <Input
                value={form.department}
                onChange={(e) => patchForm({ department: e.target.value })}
                placeholder="e.g. Front Office"
                autoComplete="off"
              />
            </Field>
            <Field label="Phone">
              <Input
                value={form.phone}
                onChange={(e) => patchForm({ phone: e.target.value })}
                placeholder="+234 803 000 0000"
                autoComplete="off"
              />
            </Field>
            <Field label="Work email">
              <Input
                type="email"
                value={form.email}
                onChange={(e) => patchForm({ email: e.target.value })}
                placeholder="name@palmcourt.demo"
                autoComplete="off"
              />
            </Field>
            <Field label="Shift">
              <Select value={form.shift} onChange={(e) => patchForm({ shift: e.target.value })}>
                <option value="Morning">Morning</option>
                <option value="Evening">Evening</option>
                <option value="Night">Night</option>
              </Select>
            </Field>
            <Field label="Status">
              <Select value={form.status} onChange={(e) => patchForm({ status: e.target.value })}>
                <option value="active">Active</option>
                <option value="on_leave">On leave</option>
              </Select>
            </Field>
            <Field label="Login role">
              <Select value={form.login_role} onChange={(e) => patchForm({ login_role: e.target.value })}>
                <option value="none">No login</option>
                <option value="admin">Admin — full access</option>
                <option value="manager">Manager — operations</option>
                <option value="staff">Staff — front desk &amp; ops</option>
              </Select>
            </Field>

            {showLoginFields && !editing && (
              <Field label="Password" className="span-2">
                <Input
                  type="password"
                  value={form.password}
                  onChange={(e) => patchForm({ password: e.target.value })}
                  placeholder="demo1234 (default)"
                  autoComplete="new-password"
                />
              </Field>
            )}
            {editing && editing.login && (
              <div className="span-2 small muted">
                Linked login: <strong style={{ color: "var(--text)" }}>{editing.login.email}</strong> ({editing.login.role})
              </div>
            )}
            {editing && showLoginFields && (
              <Field label="Login status">
                <Select
                  value={form.login_active ? "active" : "inactive"}
                  onChange={(e) => patchForm({ login_active: e.target.value === "active" })}
                >
                  <option value="active">Active</option>
                  <option value="inactive">Inactive</option>
                </Select>
              </Field>
            )}
            {!editing && showLoginFields && (
              <div className="small muted" style={{ alignSelf: "end", paddingBottom: 8 }}>
                Leave the password blank to use <strong>demo1234</strong>.
              </div>
            )}

            <Field label="Notes" className="span-2">
              <Textarea
                value={form.notes}
                onChange={(e) => patchForm({ notes: e.target.value })}
                placeholder="Responsibilities, certifications, availability…"
              />
            </Field>
          </div>
        </form>
      </Modal>
    </>
  );
}
