import { useState, type CSSProperties, type ReactNode } from "react";
import {
  MapPin,
  Phone,
  Mail,
  MessageCircle,
  PhoneCall,
  Clock,
  Sparkles,
  HelpCircle,
  Plus,
  Pencil,
  Trash2,
  RefreshCw,
  Settings2,
  Send,
  CheckCircle2,
  Copy,
} from "lucide-react";
import { get, post, patch, del } from "../lib/api";
import {
  PageHead,
  Card,
  Button,
  Badge,
  Field,
  Input,
  Select,
  Textarea,
  Modal,
  EmptyState,
  Loading,
  ErrorNote,
  toast,
  useAsync,
} from "../components/ui";

const CODE_STYLE: CSSProperties = {
  fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
  fontSize: 12,
  background: "var(--surface-2)",
  border: "1px solid var(--line)",
  borderRadius: 6,
  padding: "3px 7px",
  wordBreak: "break-all",
  color: "var(--ink-2)",
};

function InfoItem({ icon, label, value }: { icon?: ReactNode; label: string; value: ReactNode }) {
  return (
    <div style={{ display: "flex", gap: 9, alignItems: "flex-start", minWidth: 0 }}>
      {icon && (
        <span
          style={{
            width: 28,
            height: 28,
            borderRadius: 8,
            background: "var(--brand-soft)",
            color: "var(--brand-strong)",
            display: "grid",
            placeItems: "center",
            flexShrink: 0,
          }}
        >
          {icon}
        </span>
      )}
      <div style={{ minWidth: 0 }}>
        <div className="small muted" style={{ fontSize: 11.5, fontWeight: 600 }}>
          {label}
        </div>
        <div className="semibold" style={{ overflowWrap: "anywhere", fontSize: 12.5, lineHeight: 1.35 }}>
          {value}
        </div>
      </div>
    </div>
  );
}

export default function Settings() {
  const businessQ = useAsync(() => get("/api/settings/business"), []);
  const integQ = useAsync(() => get("/api/settings/integrations"), []);
  const faqQ = useAsync(() => get("/api/settings/faqs"), []);

  const business = businessQ.data?.business;
  const integrations = integQ.data;
  const faqs: any[] = faqQ.data?.faqs || [];

  // FAQ modal state
  const [faqOpen, setFaqOpen] = useState(false);
  const [editing, setEditing] = useState<any>(null);
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState("");
  const [keywords, setKeywords] = useState("");
  const [saving, setSaving] = useState(false);
  const [faqError, setFaqError] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<number | null>(null);

  // Business edit modal state
  const [bizOpen, setBizOpen] = useState(false);
  const [bizForm, setBizForm] = useState<Record<string, string>>({});
  const [bizSaving, setBizSaving] = useState(false);

  // Integration config modal state ("llm" | "whatsapp" | "voice" | null)
  const [configModal, setConfigModal] = useState<"llm" | "whatsapp" | "voice" | null>(null);
  const [cfgForm, setCfgForm] = useState<Record<string, string>>({});
  const [cfgSaving, setCfgSaving] = useState(false);
  const [cfgError, setCfgError] = useState<string | null>(null);

  // Live test states
  const [testingLlm, setTestingLlm] = useState(false);
  const [llmTestResult, setLlmTestResult] = useState<any>(null);
  const [waTestOpen, setWaTestOpen] = useState(false);
  const [waTestTo, setWaTestTo] = useState("");
  const [waTestMsg, setWaTestMsg] = useState("");
  const [waTesting, setWaTesting] = useState(false);
  const [waTestResult, setWaTestResult] = useState<any>(null);

  function copyText(text: string, label: string) {
    navigator.clipboard?.writeText(text).then(
      () => toast(`${label} copied`),
      () => toast("Could not copy to clipboard", "error"),
    );
  }

  function openBizEdit() {
    if (!business) return;
    setBizForm({
      name: business.name || "",
      address: business.address || "",
      phone: business.phone || "",
      whatsapp: business.whatsapp || "",
      email: business.email || "",
      check_in: business.check_in || "",
      check_out: business.check_out || "",
      restaurant_hours: business.restaurant_hours || "",
      room_service_until: business.room_service_until || "",
    });
    setBizOpen(true);
  }

  async function saveBusiness() {
    if (bizSaving) return;
    setBizSaving(true);
    try {
      await patch("/api/settings/business", bizForm);
      toast("Business profile updated");
      setBizOpen(false);
      businessQ.reload();
    } catch (e: any) {
      toast(e?.message || "Could not save business profile", "error");
    } finally {
      setBizSaving(false);
    }
  }

  function openConfigModal(kind: "llm" | "whatsapp" | "voice") {
    setCfgError(null);
    if (kind === "llm") {
      setCfgForm({
        LLM_PROVIDER: integrations?.llm?.explicit_provider || "",
        LLM_API_KEY: "",
        LLM_MODEL: integrations?.llm?.explicit_model || "",
        LLM_BASE_URL: integrations?.llm?.explicit_base_url || "",
      });
    } else if (kind === "whatsapp") {
      setCfgForm({
        PUBLIC_BASE_URL: integrations?.public_base_url || "",
        WHATSAPP_TOKEN: "",
        WHATSAPP_PHONE_NUMBER_ID: integrations?.whatsapp?.phone_number_id || "",
        WHATSAPP_VERIFY_TOKEN: integrations?.whatsapp?.verify_token || "palmcourt-demo",
        WHATSAPP_APP_SECRET: "",
        TWILIO_ACCOUNT_SID: integrations?.whatsapp?.twilio_account_sid || "",
        TWILIO_AUTH_TOKEN: "",
        TWILIO_WHATSAPP_NUMBER: integrations?.whatsapp?.twilio_whatsapp_number || "",
      });
    } else {
      setCfgForm({
        PUBLIC_BASE_URL: integrations?.public_base_url || "",
        TWILIO_ACCOUNT_SID: integrations?.whatsapp?.twilio_account_sid || "",
        TWILIO_AUTH_TOKEN: "",
        TWILIO_PHONE_NUMBER: integrations?.voice?.twilio_phone_number || "",
        VOICE_TRANSFER_NUMBER: integrations?.voice?.transfer_number || "",
        VOICE_PROVIDER_API_KEY: "",
      });
    }
    setConfigModal(kind);
  }

  async function saveIntegrationConfig() {
    if (cfgSaving || !configModal) return;
    setCfgSaving(true);
    setCfgError(null);
    try {
      // Only send secret fields if the user typed a new value
      const secretFields = new Set([
        "LLM_API_KEY",
        "WHATSAPP_TOKEN",
        "WHATSAPP_APP_SECRET",
        "TWILIO_AUTH_TOKEN",
        "VOICE_PROVIDER_API_KEY",
      ]);
      const payload: Record<string, string> = {};
      for (const [k, v] of Object.entries(cfgForm)) {
        if (secretFields.has(k) && !v.trim()) continue;
        payload[k] = v;
      }
      await patch("/api/settings/integrations", payload);
      toast("Integration settings saved");
      setConfigModal(null);
      setLlmTestResult(null);
      integQ.reload();
      businessQ.reload();
    } catch (e: any) {
      const msg = e?.message || "Could not save settings";
      setCfgError(msg);
      toast(msg, "error");
    } finally {
      setCfgSaving(false);
    }
  }

  async function runLlmTest() {
    if (testingLlm) return;
    setTestingLlm(true);
    setLlmTestResult(null);
    try {
      const res = await post("/api/settings/test/llm", {});
      setLlmTestResult(res);
      if (res.ok) toast(`AI key works (${res.provider} / ${res.model}, ${res.latencyMs}ms)`);
      else toast(res.error || "AI test failed", "error");
    } catch (e: any) {
      toast(e?.message || "AI test failed", "error");
    } finally {
      setTestingLlm(false);
    }
  }

  async function runWaTest() {
    if (waTesting) return;
    if (!waTestTo.trim()) {
      toast("Enter a recipient phone number (with country code)", "error");
      return;
    }
    setWaTesting(true);
    setWaTestResult(null);
    try {
      const res = await post("/api/settings/test/whatsapp", {
        to: waTestTo.trim(),
        message: waTestMsg.trim() || undefined,
      });
      setWaTestResult(res);
      if (res.ok) toast(`Test WhatsApp message sent via ${res.provider}`);
      else toast(res.error || "WhatsApp send failed", "error");
    } catch (e: any) {
      toast(e?.message || "WhatsApp test failed", "error");
    } finally {
      setWaTesting(false);
    }
  }

  function openAdd() {
    setEditing(null);
    setQuestion("");
    setAnswer("");
    setKeywords("");
    setFaqError(null);
    setFaqOpen(true);
  }

  function openEdit(f: any) {
    setEditing(f);
    setQuestion(f.question || "");
    setAnswer(f.answer || "");
    setKeywords(f.keywords || "");
    setFaqError(null);
    setFaqOpen(true);
  }

  async function saveFaq() {
    if (saving) return;
    if (!question.trim() || !answer.trim()) {
      setFaqError("Question and answer are required.");
      toast("Question and answer are required", "error");
      return;
    }
    setSaving(true);
    setFaqError(null);
    try {
      const cleanKeywords = keywords
        .split(",")
        .map((k) => k.trim())
        .filter(Boolean)
        .join(", ");
      const body = { question: question.trim(), answer: answer.trim(), keywords: cleanKeywords };
      if (editing) {
        await patch(`/api/settings/faqs/${editing.id}`, body);
        toast("FAQ updated");
      } else {
        await post("/api/settings/faqs", body);
        toast("FAQ added");
      }
      setFaqOpen(false);
      faqQ.reload();
    } catch (e: any) {
      const msg = e?.message || "Could not save FAQ";
      setFaqError(msg);
      toast(msg, "error");
    } finally {
      setSaving(false);
    }
  }

  async function deleteFaq(f: any) {
    if (deletingId != null) return;
    setDeletingId(f.id);
    try {
      await del(`/api/settings/faqs/${f.id}`);
      toast("FAQ deleted");
      faqQ.reload();
    } catch (e: any) {
      toast(e?.message || "Could not delete FAQ", "error");
    } finally {
      setDeletingId(null);
    }
  }

  const integrationRows = integrations
    ? [
        {
          key: "whatsapp" as const,
          icon: <MessageCircle size={17} />,
          title: "WhatsApp Business Bot",
          desc: integrations.whatsapp?.configured
            ? `Live via ${integrations.whatsapp.provider === "meta" ? "Meta Cloud API" : "Twilio WhatsApp"}. Incoming messages and staff replies sync automatically.`
            : "Connect Meta Cloud API or Twilio WhatsApp Sandbox to receive and reply to real WhatsApp messages.",
          endpoint: integrations.whatsapp?.full_webhook || integrations.whatsapp?.webhook,
          method: "POST",
          configured: !!integrations.whatsapp?.configured,
          badgeText: integrations.whatsapp?.configured
            ? integrations.whatsapp.provider === "meta"
              ? "Meta Live"
              : "Twilio Live"
            : "Demo mode",
        },
        {
          key: "voice" as const,
          icon: <PhoneCall size={17} />,
          title: "Voice / Phone Agent",
          desc: integrations.voice?.configured
            ? `Live via ${integrations.voice.provider === "twilio" ? `Twilio (${integrations.voice.twilio_phone_number})` : "Vapi / Retell"}. Calls use the same booking & ordering tools.`
            : "Connect a Twilio phone number (TwiML speech) or Vapi / Retell to answer live phone calls.",
          endpoint: integrations.voice?.full_webhook || integrations.voice?.webhook,
          method: "POST",
          configured: !!integrations.voice?.configured,
          badgeText: integrations.voice?.configured
            ? integrations.voice.provider === "twilio"
              ? "Twilio Voice"
              : "Vapi / Retell"
            : "Demo mode",
        },
        {
          key: "llm" as const,
          icon: <Sparkles size={17} />,
          title: "AI Language Model",
          desc: integrations.llm?.configured
            ? `Connected to ${integrations.llm.provider} (${integrations.llm.model}) — key ${integrations.llm.api_key_hint || "set"}.`
            : "Add an OpenAI, Gemini, Groq, or OpenRouter API key for richer fallback replies and social copy.",
          endpoint: integrations.llm ? `${integrations.llm.provider} · ${integrations.llm.model}` : "",
          method: "",
          configured: !!integrations.llm?.configured,
          badgeText: integrations.llm?.configured ? "Connected" : "No API key",
        },
      ]
    : [];

  return (
    <>
      <PageHead
        title="Settings"
        subtitle="Business details, live phone/WhatsApp channels, AI API key, and FAQ knowledge."
        actions={
          <Button
            variant="secondary"
            onClick={() => {
              businessQ.reload();
              integQ.reload();
              faqQ.reload();
            }}
            aria-label="Refresh settings"
          >
            <RefreshCw size={15} /> Refresh
          </Button>
        }
      />

      <div className="grid grid-2">
        <Card
          title="Business profile"
          subtitle="What guests see and what the AI agents quote."
          actions={
            business && (
              <Button size="sm" variant="secondary" onClick={openBizEdit}>
                <Pencil size={13} /> Edit
              </Button>
            )
          }
        >
          {businessQ.loading && !business ? (
            <Loading label="Loading business profile" />
          ) : businessQ.error && !business ? (
            <div className="stack-sm">
              <ErrorNote message={businessQ.error} />
              <div>
                <Button size="sm" variant="secondary" onClick={businessQ.reload}>
                  Try again
                </Button>
              </div>
            </div>
          ) : !business ? null : (
            <>
              <div className="display" style={{ fontSize: 23, fontWeight: 600, lineHeight: 1.2 }}>
                {business.name}
              </div>
              <div className="row small muted" style={{ gap: 6, marginTop: 7, alignItems: "flex-start" }}>
                <MapPin size={14} style={{ flexShrink: 0, marginTop: 2 }} />
                <span>{business.address}</span>
              </div>

              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))",
                  gap: 12,
                  marginTop: 16,
                }}
              >
                <InfoItem icon={<Phone size={14} />} label="Phone" value={business.phone} />
                <InfoItem icon={<MessageCircle size={14} />} label="WhatsApp" value={business.whatsapp} />
                <InfoItem icon={<Mail size={14} />} label="Email" value={business.email} />
                <InfoItem icon={<Sparkles size={14} />} label="Currency" value={`${business.currency || "NGN"} (₦)`} />
              </div>

              <hr className="divider" style={{ margin: "16px 0" }} />
              <div className="label" style={{ marginBottom: 10 }}>
                Hours &amp; policies
              </div>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(130px, 1fr))",
                  gap: 12,
                }}
              >
                <InfoItem icon={<Clock size={14} />} label="Check-in" value={business.check_in} />
                <InfoItem icon={<Clock size={14} />} label="Check-out" value={business.check_out} />
                <InfoItem icon={<Clock size={14} />} label="Room service until" value={business.room_service_until} />
              </div>
              <div
                style={{
                  marginTop: 14,
                  background: "var(--surface-2)",
                  border: "1px solid var(--line)",
                  borderRadius: 10,
                  padding: "10px 12px",
                }}
              >
                <div className="small muted" style={{ fontWeight: 600 }}>
                  Restaurant hours
                </div>
                <div className="semibold" style={{ marginTop: 2, lineHeight: 1.45 }}>
                  {business.restaurant_hours}
                </div>
              </div>
            </>
          )}
        </Card>

        <Card title="Integrations & Live Testing" subtitle="Configure keys here or in .env — changes apply immediately.">
          {integQ.loading && !integrations ? (
            <Loading label="Loading integrations" />
          ) : integQ.error && !integrations ? (
            <div className="stack-sm">
              <ErrorNote message={integQ.error} />
              <div>
                <Button size="sm" variant="secondary" onClick={integQ.reload}>
                  Try again
                </Button>
              </div>
            </div>
          ) : (
            <div>
              {integrationRows.map((row, i) => (
                <div
                  key={row.key}
                  style={{
                    display: "flex",
                    gap: 12,
                    alignItems: "flex-start",
                    padding: i === 0 ? "0 0 14px" : "14px 0",
                    borderBottom: i < integrationRows.length - 1 ? "1px solid var(--line)" : "none",
                  }}
                >
                  <div
                    style={{
                      width: 36,
                      height: 36,
                      borderRadius: 10,
                      background: "var(--brand-soft)",
                      color: "var(--brand-strong)",
                      display: "grid",
                      placeItems: "center",
                      flexShrink: 0,
                    }}
                  >
                    {row.icon}
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div className="between" style={{ gap: 8, alignItems: "flex-start" }}>
                      <span className="semibold">{row.title}</span>
                      <Badge tone={row.configured ? "green" : "gray"}>{row.badgeText}</Badge>
                    </div>
                    <div className="small muted" style={{ marginTop: 3, lineHeight: 1.5 }}>
                      {row.desc}
                    </div>
                    {row.endpoint && (
                      <div className="row-wrap" style={{ gap: 6, marginTop: 8, alignItems: "center" }}>
                        {row.method && (
                          <span className="pill pill-gray" style={{ fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace" }}>
                            {row.method}
                          </span>
                        )}
                        <code style={CODE_STYLE}>{row.endpoint}</code>
                        {row.method && (
                          <Button
                            size="sm"
                            variant="ghost"
                            className="btn-icon"
                            onClick={() => copyText(row.endpoint, `${row.title} webhook`)}
                            title="Copy webhook URL"
                          >
                            <Copy size={13} />
                          </Button>
                        )}
                      </div>
                    )}
                    <div className="row-wrap" style={{ gap: 8, marginTop: 10 }}>
                      <Button size="sm" variant="secondary" onClick={() => openConfigModal(row.key)}>
                        <Settings2 size={13} /> Configure
                      </Button>
                      {row.key === "llm" && (
                        <Button size="sm" variant="ghost" onClick={runLlmTest} disabled={testingLlm}>
                          <CheckCircle2 size={13} /> {testingLlm ? "Testing…" : "Test AI Key"}
                        </Button>
                      )}
                      {row.key === "whatsapp" && (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => {
                            setWaTestResult(null);
                            setWaTestOpen(true);
                          }}
                        >
                          <Send size={13} /> Send Test Message
                        </Button>
                      )}
                    </div>
                    {row.key === "llm" && llmTestResult && (
                      <div
                        className="small"
                        style={{
                          marginTop: 8,
                          padding: "7px 10px",
                          borderRadius: 8,
                          background: llmTestResult.ok ? "var(--green-soft, #ecfdf5)" : "var(--red-soft, #fef2f2)",
                          color: llmTestResult.ok ? "var(--green-strong, #065f46)" : "var(--red-strong, #991b1b)",
                        }}
                      >
                        {llmTestResult.ok
                          ? `Connected! ${llmTestResult.provider} / ${llmTestResult.model} replied "${llmTestResult.reply}" in ${llmTestResult.latencyMs}ms.`
                          : `Failed: ${llmTestResult.error}`}
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      <div className="mt-24">
        <Card
          title="FAQ knowledge base"
          subtitle="Answers the AI can quote when guests ask common questions."
          actions={
            <Button variant="primary" size="sm" onClick={openAdd}>
              <Plus size={14} /> Add FAQ
            </Button>
          }
        >
          {faqQ.loading && !faqQ.data ? (
            <Loading label="Loading FAQs" />
          ) : faqQ.error && !faqQ.data ? (
            <div className="stack-sm">
              <ErrorNote message={faqQ.error} />
              <div>
                <Button size="sm" variant="secondary" onClick={faqQ.reload}>
                  Try again
                </Button>
              </div>
            </div>
          ) : faqs.length === 0 ? (
            <EmptyState
              icon={<HelpCircle size={19} />}
              title="No FAQs yet"
              text="Add the questions guests ask most — check-in, parking, breakfast, policies — and the AI will answer from them."
              action={
                <Button size="sm" variant="primary" onClick={openAdd}>
                  <Plus size={14} /> Add FAQ
                </Button>
              }
            />
          ) : (
            <div>
              {faqs.map((f) => {
                const tags = String(f.keywords || "")
                  .split(",")
                  .map((k) => k.trim())
                  .filter(Boolean);
                return (
                  <div key={f.id} className="list-item" style={{ alignItems: "flex-start", gap: 12 }}>
                    <div
                      style={{
                        width: 34,
                        height: 34,
                        borderRadius: 10,
                        background: "var(--brand-soft)",
                        color: "var(--brand-strong)",
                        display: "grid",
                        placeItems: "center",
                        flexShrink: 0,
                      }}
                    >
                      <HelpCircle size={16} />
                    </div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div className="semibold">{f.question}</div>
                      <div className="small muted" style={{ marginTop: 3, lineHeight: 1.55 }}>
                        {f.answer}
                      </div>
                      {tags.length > 0 && (
                        <div className="row-wrap" style={{ gap: 5, marginTop: 7 }}>
                          {tags.map((k, i) => (
                            <span key={`${k}-${i}`} className="pill pill-gray" style={{ textTransform: "none", fontWeight: 500 }}>
                              {k}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                    <div className="row" style={{ gap: 4, flexShrink: 0 }}>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="btn-icon"
                        onClick={() => openEdit(f)}
                        aria-label={`Edit FAQ: ${f.question}`}
                        title="Edit FAQ"
                      >
                        <Pencil size={14} />
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="btn-icon"
                        onClick={() => deleteFaq(f)}
                        disabled={deletingId === f.id}
                        aria-label={`Delete FAQ: ${f.question}`}
                        title="Delete FAQ"
                      >
                        <Trash2 size={14} />
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Card>
      </div>

      {/* Business Profile Edit Modal */}
      <Modal
        open={bizOpen}
        onClose={() => !bizSaving && setBizOpen(false)}
        title="Edit business profile"
        subtitle="Update your phone number, WhatsApp number, and property details."
        footer={
          <>
            <Button type="button" variant="secondary" onClick={() => setBizOpen(false)} disabled={bizSaving}>
              Cancel
            </Button>
            <Button type="submit" form="biz-form" variant="primary" disabled={bizSaving}>
              {bizSaving ? "Saving…" : "Save changes"}
            </Button>
          </>
        }
      >
        <form
          id="biz-form"
          onSubmit={(e) => {
            e.preventDefault();
            saveBusiness();
          }}
          className="stack"
          style={{ gap: 12 }}
        >
          <Field label="Business name">
            <Input value={bizForm.name || ""} onChange={(e) => setBizForm({ ...bizForm, name: e.target.value })} />
          </Field>
          <div className="grid grid-2" style={{ gap: 12 }}>
            <Field label="Phone number">
              <Input
                value={bizForm.phone || ""}
                onChange={(e) => setBizForm({ ...bizForm, phone: e.target.value })}
                placeholder="+234 803 111 2202"
              />
            </Field>
            <Field label="WhatsApp number">
              <Input
                value={bizForm.whatsapp || ""}
                onChange={(e) => setBizForm({ ...bizForm, whatsapp: e.target.value })}
                placeholder="+234 803 111 2200"
              />
            </Field>
          </div>
          <Field label="Email">
            <Input value={bizForm.email || ""} onChange={(e) => setBizForm({ ...bizForm, email: e.target.value })} />
          </Field>
          <Field label="Address">
            <Input value={bizForm.address || ""} onChange={(e) => setBizForm({ ...bizForm, address: e.target.value })} />
          </Field>
          <div className="grid grid-2" style={{ gap: 12 }}>
            <Field label="Check-in time">
              <Input value={bizForm.check_in || ""} onChange={(e) => setBizForm({ ...bizForm, check_in: e.target.value })} />
            </Field>
            <Field label="Check-out time">
              <Input value={bizForm.check_out || ""} onChange={(e) => setBizForm({ ...bizForm, check_out: e.target.value })} />
            </Field>
          </div>
          <Field label="Restaurant hours">
            <Input
              value={bizForm.restaurant_hours || ""}
              onChange={(e) => setBizForm({ ...bizForm, restaurant_hours: e.target.value })}
            />
          </Field>
        </form>
      </Modal>

      {/* Integration Config Modal */}
      <Modal
        open={configModal !== null}
        onClose={() => !cfgSaving && setConfigModal(null)}
        title={
          configModal === "llm"
            ? "Configure AI Language Model"
            : configModal === "whatsapp"
              ? "Configure WhatsApp Bot"
              : "Configure Voice / Phone Agent"
        }
        subtitle="Leave secret fields blank to keep existing values. Changes take effect immediately."
        footer={
          <>
            <Button type="button" variant="secondary" onClick={() => setConfigModal(null)} disabled={cfgSaving}>
              Cancel
            </Button>
            <Button type="submit" form="cfg-form" variant="primary" disabled={cfgSaving}>
              {cfgSaving ? "Saving…" : "Save settings"}
            </Button>
          </>
        }
      >
        {cfgError && <ErrorNote message={cfgError} />}
        <form
          id="cfg-form"
          onSubmit={(e) => {
            e.preventDefault();
            saveIntegrationConfig();
          }}
          className="stack"
          style={{ gap: 12 }}
        >
          {configModal === "llm" && (
            <>
              <Field label="Provider">
                <Select
                  value={cfgForm.LLM_PROVIDER || ""}
                  onChange={(e) => setCfgForm({ ...cfgForm, LLM_PROVIDER: e.target.value })}
                >
                  <option value="">Auto-detect from API key</option>
                  <option value="deepseek">DeepSeek (deepseek-chat)</option>
                  <option value="openai">OpenAI (gpt-4o-mini)</option>
                  <option value="gemini">Google Gemini (gemini-2.5-flash)</option>
                  <option value="groq">Groq (llama-3.3-70b-versatile)</option>
                  <option value="openrouter">OpenRouter</option>
                  <option value="custom">Custom OpenAI-compatible</option>
                </Select>
              </Field>
              <Field label={`API Key ${integrations?.llm?.api_key_hint ? `(current: ${integrations.llm.api_key_hint})` : ""}`}>
                <Input
                  type="password"
                  value={cfgForm.LLM_API_KEY || ""}
                  onChange={(e) => setCfgForm({ ...cfgForm, LLM_API_KEY: e.target.value })}
                  placeholder="sk-... or AIza... or gsk_..."
                  autoComplete="off"
                />
              </Field>
              <Field label="Model (optional — defaults to provider standard)">
                <Input
                  value={cfgForm.LLM_MODEL || ""}
                  onChange={(e) => setCfgForm({ ...cfgForm, LLM_MODEL: e.target.value })}
                  placeholder={integrations?.llm?.model || "gpt-4o-mini"}
                />
              </Field>
              <Field label="Base URL (optional — leave blank for provider default)">
                <Input
                  value={cfgForm.LLM_BASE_URL || ""}
                  onChange={(e) => setCfgForm({ ...cfgForm, LLM_BASE_URL: e.target.value })}
                  placeholder={integrations?.llm?.base_url || "https://api.openai.com/v1"}
                />
              </Field>
            </>
          )}

          {configModal === "whatsapp" && (
            <>
              <Field label="Public Base URL (from ngrok / cloudflared / deployed host)">
                <Input
                  value={cfgForm.PUBLIC_BASE_URL || ""}
                  onChange={(e) => setCfgForm({ ...cfgForm, PUBLIC_BASE_URL: e.target.value })}
                  placeholder="https://your-tunnel.trycloudflare.com"
                />
              </Field>
              <div className="label" style={{ marginTop: 4 }}>
                Option 1: Meta WhatsApp Cloud API
              </div>
              <Field label={`Permanent / Test Access Token ${integrations?.whatsapp?.token_hint ? `(current: ${integrations.whatsapp.token_hint})` : ""}`}>
                <Input
                  type="password"
                  value={cfgForm.WHATSAPP_TOKEN || ""}
                  onChange={(e) => setCfgForm({ ...cfgForm, WHATSAPP_TOKEN: e.target.value })}
                  placeholder="EAA..."
                  autoComplete="off"
                />
              </Field>
              <div className="grid grid-2" style={{ gap: 12 }}>
                <Field label="Phone Number ID">
                  <Input
                    value={cfgForm.WHATSAPP_PHONE_NUMBER_ID || ""}
                    onChange={(e) => setCfgForm({ ...cfgForm, WHATSAPP_PHONE_NUMBER_ID: e.target.value })}
                    placeholder="123456789012345"
                  />
                </Field>
                <Field label="Webhook Verify Token">
                  <Input
                    value={cfgForm.WHATSAPP_VERIFY_TOKEN || ""}
                    onChange={(e) => setCfgForm({ ...cfgForm, WHATSAPP_VERIFY_TOKEN: e.target.value })}
                    placeholder="palmcourt-demo"
                  />
                </Field>
              </div>
              <Field label="Meta App Secret (optional, enables X-Hub-Signature-256 verification)">
                <Input
                  type="password"
                  value={cfgForm.WHATSAPP_APP_SECRET || ""}
                  onChange={(e) => setCfgForm({ ...cfgForm, WHATSAPP_APP_SECRET: e.target.value })}
                  placeholder="Leave blank if not using signature verification"
                  autoComplete="off"
                />
              </Field>
              <div className="label" style={{ marginTop: 6 }}>
                Option 2: Twilio WhatsApp Sandbox (quickest for testing)
              </div>
              <div className="grid grid-2" style={{ gap: 12 }}>
                <Field label="Twilio Account SID">
                  <Input
                    value={cfgForm.TWILIO_ACCOUNT_SID || ""}
                    onChange={(e) => setCfgForm({ ...cfgForm, TWILIO_ACCOUNT_SID: e.target.value })}
                    placeholder="ACxxxxxxxxxxxxxxxx"
                  />
                </Field>
                <Field label={`Twilio Auth Token ${integrations?.whatsapp?.twilio_auth_token_hint ? `(set)` : ""}`}>
                  <Input
                    type="password"
                    value={cfgForm.TWILIO_AUTH_TOKEN || ""}
                    onChange={(e) => setCfgForm({ ...cfgForm, TWILIO_AUTH_TOKEN: e.target.value })}
                    placeholder="Twilio Auth Token"
                    autoComplete="off"
                  />
                </Field>
              </div>
              <Field label="Twilio WhatsApp Number">
                <Input
                  value={cfgForm.TWILIO_WHATSAPP_NUMBER || ""}
                  onChange={(e) => setCfgForm({ ...cfgForm, TWILIO_WHATSAPP_NUMBER: e.target.value })}
                  placeholder="+14155238886"
                />
              </Field>
            </>
          )}

          {configModal === "voice" && (
            <>
              <Field label="Public Base URL (for Twilio / Vapi webhooks)">
                <Input
                  value={cfgForm.PUBLIC_BASE_URL || ""}
                  onChange={(e) => setCfgForm({ ...cfgForm, PUBLIC_BASE_URL: e.target.value })}
                  placeholder="https://your-tunnel.trycloudflare.com"
                />
              </Field>
              <div className="label" style={{ marginTop: 4 }}>
                Option 1: Twilio Voice Phone Number (TwiML Speech)
              </div>
              <div className="grid grid-2" style={{ gap: 12 }}>
                <Field label="Twilio Account SID">
                  <Input
                    value={cfgForm.TWILIO_ACCOUNT_SID || ""}
                    onChange={(e) => setCfgForm({ ...cfgForm, TWILIO_ACCOUNT_SID: e.target.value })}
                    placeholder="ACxxxxxxxxxxxxxxxx"
                  />
                </Field>
                <Field label="Twilio Auth Token">
                  <Input
                    type="password"
                    value={cfgForm.TWILIO_AUTH_TOKEN || ""}
                    onChange={(e) => setCfgForm({ ...cfgForm, TWILIO_AUTH_TOKEN: e.target.value })}
                    placeholder="Leave blank to keep current"
                    autoComplete="off"
                  />
                </Field>
              </div>
              <div className="grid grid-2" style={{ gap: 12 }}>
                <Field label="Twilio Voice Phone Number">
                  <Input
                    value={cfgForm.TWILIO_PHONE_NUMBER || ""}
                    onChange={(e) => setCfgForm({ ...cfgForm, TWILIO_PHONE_NUMBER: e.target.value })}
                    placeholder="+1234567890"
                  />
                </Field>
                <Field label="Human Transfer Number (optional)">
                  <Input
                    value={cfgForm.VOICE_TRANSFER_NUMBER || ""}
                    onChange={(e) => setCfgForm({ ...cfgForm, VOICE_TRANSFER_NUMBER: e.target.value })}
                    placeholder="+2348031112202"
                  />
                </Field>
              </div>
              <div className="label" style={{ marginTop: 6 }}>
                Option 2: Vapi / Retell AI Voice
              </div>
              <Field label={`Voice Provider API Key ${integrations?.voice?.api_key_hint ? `(current: ${integrations.voice.api_key_hint})` : ""}`}>
                <Input
                  type="password"
                  value={cfgForm.VOICE_PROVIDER_API_KEY || ""}
                  onChange={(e) => setCfgForm({ ...cfgForm, VOICE_PROVIDER_API_KEY: e.target.value })}
                  placeholder="Vapi / Retell API key"
                  autoComplete="off"
                />
              </Field>
            </>
          )}
        </form>
      </Modal>

      {/* WhatsApp Test Send Modal */}
      <Modal
        open={waTestOpen}
        onClose={() => !waTesting && setWaTestOpen(false)}
        title="Send Test WhatsApp Message"
        subtitle="Verify your WhatsApp credentials by sending a real message to your phone."
        footer={
          <>
            <Button type="button" variant="secondary" onClick={() => setWaTestOpen(false)} disabled={waTesting}>
              Close
            </Button>
            <Button type="submit" form="wa-test-form" variant="primary" disabled={waTesting}>
              {waTesting ? "Sending…" : "Send test"}
            </Button>
          </>
        }
      >
        <form
          id="wa-test-form"
          onSubmit={(e) => {
            e.preventDefault();
            runWaTest();
          }}
          className="stack"
          style={{ gap: 12 }}
        >
          <Field label="Recipient phone number (with country code)">
            <Input
              value={waTestTo}
              onChange={(e) => setWaTestTo(e.target.value)}
              placeholder="+2348012345678"
              autoComplete="off"
            />
          </Field>
          <Field label="Message (optional)">
            <Textarea
              value={waTestMsg}
              onChange={(e) => setWaTestMsg(e.target.value)}
              placeholder="Leave blank for the default test greeting…"
              style={{ minHeight: 80 }}
            />
          </Field>
          {waTestResult && (
            <div
              className="small"
              style={{
                padding: "8px 10px",
                borderRadius: 8,
                background: waTestResult.ok ? "var(--green-soft, #ecfdf5)" : "var(--red-soft, #fef2f2)",
                color: waTestResult.ok ? "var(--green-strong, #065f46)" : "var(--red-strong, #991b1b)",
              }}
            >
              {waTestResult.ok
                ? `Sent via ${waTestResult.provider}! ${waTestResult.messageId ? `ID: ${waTestResult.messageId}` : ""}`
                : `Not sent (${waTestResult.provider}): ${waTestResult.error}`}
            </div>
          )}
        </form>
      </Modal>

      {/* FAQ Add/Edit Modal */}
      <Modal
        open={faqOpen}
        onClose={() => {
          if (!saving) setFaqOpen(false);
        }}
        title={editing ? "Edit FAQ" : "Add FAQ"}
        subtitle={editing ? "Update the answer the AI gives guests." : "Teach the AI a common question and its answer."}
        footer={
          <>
            <Button type="button" variant="secondary" onClick={() => setFaqOpen(false)} disabled={saving}>
              Cancel
            </Button>
            <Button type="submit" form="faq-form" variant="primary" disabled={saving}>
              {saving ? "Saving…" : editing ? "Save changes" : "Add FAQ"}
            </Button>
          </>
        }
      >
        {faqError && <ErrorNote message={faqError} />}
        <form
          id="faq-form"
          onSubmit={(e) => {
            e.preventDefault();
            saveFaq();
          }}
          className="stack"
          style={{ gap: 14 }}
        >
          <Field label="Question">
            <Input
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="e.g. What time is check-in?"
              autoComplete="off"
            />
          </Field>
          <Field label="Answer">
            <Textarea
              value={answer}
              onChange={(e) => setAnswer(e.target.value)}
              placeholder="Write the answer the AI should give guests…"
              style={{ minHeight: 110 }}
            />
          </Field>
          <Field label="Keywords">
            <Input
              value={keywords}
              onChange={(e) => setKeywords(e.target.value)}
              placeholder="check-in, arrival, early, luggage"
              autoComplete="off"
            />
          </Field>
          <div className="small muted" style={{ marginTop: -6 }}>
            Comma-separated words guests might use when asking this question.
          </div>
        </form>
      </Modal>
    </>
  );
}
