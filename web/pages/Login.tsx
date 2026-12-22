import { useState } from "react";
import { post, setToken } from "../lib/api";
import { Button, ErrorNote, Field, Input } from "../components/ui";

export default function Login({ onLogin }: { onLogin: (user: any) => void }) {
  const [email, setEmail] = useState("admin@palmcourt.demo");
  const [password, setPassword] = useState("demo1234");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const res = await post("/api/auth/login", { email, password });
      setToken(res.token);
      onLogin(res.user);
    } catch (err: any) {
      setError(err.message || "Could not sign in");
    } finally {
      setLoading(false);
    }
  }

  const accounts = [
    { label: "Admin", email: "admin@palmcourt.demo", hint: "Adaeze · full access" },
    { label: "Manager", email: "manager@palmcourt.demo", hint: "Kelechi · operations" },
    { label: "Staff", email: "staff@palmcourt.demo", hint: "Yusuf · front desk" },
  ];

  return (
    <div className="login-wrap">
      <div className="login-art">
        <div className="brand" style={{ padding: 0 }}>
          <div className="brand-mark">P</div>
          <div>
            <div className="brand-name">Palmcourt</div>
            <div className="brand-sub">HOTEL · KITCHEN · AI</div>
          </div>
        </div>
        <div>
          <h1>Every guest conversation, one property.</h1>
          <p style={{ marginTop: 18 }}>
            Reservations, dining, WhatsApp, phone calls and social — handled by AI agents, supervised by your team from a
            single desk.
          </p>
        </div>
        <div className="feature-list">
          <div>✦ WhatsApp concierge that books rooms and takes orders</div>
          <div>✦ Voice agent answering every call, day and night</div>
          <div>✦ One human takeover desk with full guest history</div>
          <div>✦ Social content planned, generated and measured</div>
        </div>
      </div>

      <div className="login-form-col">
        <form className="login-card" onSubmit={submit}>
          <h2>Welcome back</h2>
          <p className="muted" style={{ marginTop: 0, marginBottom: 22 }}>
            Sign in to the Palmcourt operations desk.
          </p>

          <div className="stack-sm">
            <Field label="Work email">
              <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@palmcourt.demo" autoComplete="username" />
            </Field>
            <Field label="Password">
              <Input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••••••" autoComplete="current-password" />
            </Field>
          </div>

          <div className="mt-16">
            <ErrorNote message={error} />
          </div>

          <Button variant="primary" type="submit" disabled={loading} className="mt-16" style={{ width: "100%", padding: "11px 16px" }}>
            {loading ? "Signing in…" : "Sign in"}
          </Button>

          <div className="mt-24">
            <div className="label">Demo accounts — password demo1234</div>
            <div className="demo-accounts">
              {accounts.map((a) => (
                <button
                  type="button"
                  key={a.email}
                  className="demo-account"
                  onClick={() => {
                    setEmail(a.email);
                    setPassword("demo1234");
                    setError(null);
                  }}
                >
                  <strong>{a.label}</strong>
                  <span>{a.hint}</span>
                </button>
              ))}
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
