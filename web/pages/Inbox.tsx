import { useEffect, useRef, useState, type CSSProperties } from "react";
import { MessageCircle, Plus, Send, UserCog, Bot, X, RefreshCw } from "lucide-react";
import { get, post, fmtTime, timeAgo } from "../lib/api";
import {
  PageHead,
  Button,
  StatusPill,
  Input,
  EmptyState,
  Loading,
  ErrorNote,
  Avatar,
  toast,
  useAsync,
} from "../components/ui";

const QUICK_REPLIES = [
  "Book a room for this weekend",
  "What's on the menu?",
  "Reserve a table for 2 tomorrow at 7pm",
  "Where is my order?",
  "I want to speak to a human",
];

const MULTILINGUAL_REPLIES = [
  { label: "Hausa", text: "Sannu! Ina son daki" },
  { label: "Igbo", text: "Kedu! Achọrọ m ụlọ" },
  { label: "Yoruba", text: "Ẹ káàbọ̀, mo fẹ́ yàrá" },
  { label: "Pidgin", text: "Abeg I wan room" },
];

const CHIP_STYLE: CSSProperties = {
  border: "1px solid var(--line-strong)",
  background: "var(--surface)",
  color: "var(--ink-2)",
  borderRadius: 99,
  padding: "5px 11px",
  fontSize: 12.5,
  fontWeight: 500,
  cursor: "pointer",
  lineHeight: 1.35,
  transition: "background 0.15s, border-color 0.15s",
};

function makeDemoContact() {
  const digits = Math.floor(100 + Math.random() * 900);
  return `+234 800 555 0${digits}`;
}

function parseMeta(m: any): any {
  let meta = m?.meta;
  if (typeof meta === "string") {
    try {
      meta = JSON.parse(meta);
    } catch {
      meta = null;
    }
  }
  return meta && typeof meta === "object" ? meta : {};
}

export default function Inbox() {
  const list = useAsync(() => get("/api/inbox/conversations"), []);
  const convos: any[] = list.data?.conversations || [];

  const [activeId, setActiveId] = useState<number | null>(null);
  const [newMode, setNewMode] = useState(false);
  const [freshContact, setFreshContact] = useState(() => makeDemoContact());
  const [activeConvo, setActiveConvo] = useState<any>(null);
  const [messages, setMessages] = useState<any[]>([]);
  const [loadingThread, setLoadingThread] = useState(false);

  const [guestText, setGuestText] = useState("");
  const [staffText, setStaffText] = useState("");
  const [sendingGuest, setSendingGuest] = useState(false);
  const [sendingStaff, setSendingStaff] = useState(false);
  const [toggling, setToggling] = useState(false);
  const [closing, setClosing] = useState(false);

  const bodyRef = useRef<HTMLDivElement>(null);
  const autoSelected = useRef(false);
  const requestRef = useRef(0);

  function mergeConvo(resConvo: any, prev?: any) {
    if (!resConvo) return prev || null;
    return {
      ...(prev || {}),
      ...resConvo,
      customer_name: resConvo.customer_name || prev?.customer_name,
    };
  }

  async function selectConvo(c: any) {
    if (activeId === c.id && !newMode) return;
    const reqId = ++requestRef.current;
    setActiveId(c.id);
    setNewMode(false);
    setActiveConvo(mergeConvo(c));
    setMessages([]);
    setGuestText("");
    setStaffText("");
    setLoadingThread(true);
    try {
      const res = await get(`/api/inbox/conversations/${c.id}`);
      if (reqId !== requestRef.current) return;
      setActiveConvo(mergeConvo(res.conversation, c));
      setMessages(res.messages || []);
    } catch (e: any) {
      if (reqId === requestRef.current) toast(e?.message || "Could not open conversation", "error");
    } finally {
      if (reqId === requestRef.current) setLoadingThread(false);
    }
  }

  useEffect(() => {
    if (!newMode && activeId == null && !autoSelected.current && convos.length > 0) {
      autoSelected.current = true;
      selectConvo(convos[0]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [convos, newMode, activeId]);

  useEffect(() => {
    const iv = setInterval(async () => {
      try {
        const latest = await get("/api/inbox/conversations");
        list.setData(latest);
      } catch {
        // silent background refresh
      }
      if (activeId != null && !newMode) {
        try {
          const res = await get(`/api/inbox/conversations/${activeId}`);
          const nextMsgs = res.messages || [];
          setMessages((prev) => {
            const prevKey = prev.map((m: any) => m.id).join(",");
            const nextKey = nextMsgs.map((m: any) => m.id).join(",");
            return prevKey === nextKey && prev.length === nextMsgs.length ? prev : nextMsgs;
          });
          setActiveConvo((prev: any) => {
            if (!prev) return res.conversation;
            if (
              prev.id === res.conversation.id &&
              prev.status === res.conversation.status &&
              prev.handoff_reason === res.conversation.handoff_reason &&
              prev.contact === res.conversation.contact
            ) {
              return prev;
            }
            return mergeConvo(res.conversation, prev);
          });
        } catch {
          // silent background refresh
        }
      }
    }, 5000);
    return () => clearInterval(iv);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeId, newMode]);

  useEffect(() => {
    const el = bodyRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  }, [messages, activeId, newMode, loadingThread]);

  function startNewChat() {
    requestRef.current++;
    setNewMode(true);
    setActiveId(null);
    setActiveConvo(null);
    setMessages([]);
    setFreshContact(makeDemoContact());
    setGuestText("");
    setStaffText("");
    setLoadingThread(false);
  }

  async function sendGuest(textArg?: string) {
    const text = (textArg ?? guestText).trim();
    if (!text || sendingGuest) return;
    setSendingGuest(true);
    try {
      const usingExisting = !newMode && activeId != null && activeConvo?.contact;
      const contact = usingExisting ? activeConvo.contact : freshContact;
      const name = usingExisting ? activeConvo.customer_name || undefined : "New Guest";
      const res = await post("/api/inbox/simulate", { contact, name, message: text });
      requestRef.current++;
      setNewMode(false);
      setActiveId(res.conversation.id);
      setActiveConvo(mergeConvo(res.conversation, { customer_name: usingExisting ? activeConvo.customer_name : "New Guest" }));
      setMessages(res.messages || []);
      setGuestText("");
      if (res.handoff) toast("Handed to human team");
      list.reload();
    } catch (e: any) {
      toast(e?.message || "Could not send guest message", "error");
    } finally {
      setSendingGuest(false);
    }
  }

  async function sendStaff() {
    const text = staffText.trim();
    if (!text || activeId == null || sendingStaff) return;
    setSendingStaff(true);
    try {
      const res = await post(`/api/inbox/conversations/${activeId}/reply`, { content: text });
      setActiveConvo((prev: any) => mergeConvo(res.conversation, prev));
      if (res.messages) setMessages(res.messages);
      setStaffText("");
      list.reload();
      toast("Reply sent");
    } catch (e: any) {
      toast(e?.message || "Could not send staff reply", "error");
    } finally {
      setSendingStaff(false);
    }
  }

  async function setMode(mode: "ai" | "human") {
    if (activeId == null || toggling) return;
    setToggling(true);
    try {
      const res = await post(`/api/inbox/conversations/${activeId}/mode`, { mode });
      setActiveConvo((prev: any) => mergeConvo(res.conversation, prev));
      if (res.messages) setMessages(res.messages);
      list.reload();
      toast(mode === "human" ? "You've taken over this chat" : "AI assistant is back on");
    } catch (e: any) {
      toast(e?.message || "Could not change conversation mode", "error");
    } finally {
      setToggling(false);
    }
  }

  async function closeConversation() {
    if (activeId == null || closing) return;
    setClosing(true);
    try {
      const res = await post(`/api/inbox/conversations/${activeId}/close`, {});
      setActiveConvo((prev: any) => mergeConvo(res.conversation, prev));
      list.reload();
      toast("Conversation closed");
    } catch (e: any) {
      toast(e?.message || "Could not close conversation", "error");
    } finally {
      setClosing(false);
    }
  }

  const status = newMode ? "ai" : activeConvo?.status || "ai";
  const isHuman = status === "human";
  const isClosed = status === "closed";
  const displayName = newMode ? "New Guest" : activeConvo?.customer_name || "Guest";
  const displayContact = newMode ? freshContact : activeConvo?.contact || "";
  const hasThread = newMode || activeId != null || activeConvo != null;

  function previewOf(c: any) {
    if (!c.last_message) return "No messages yet";
    const prefix = c.last_sender === "ai" ? "AI: " : c.last_sender === "staff" ? "Staff: " : "";
    return prefix + c.last_message;
  }

  return (
    <>
      <PageHead
        title="WhatsApp inbox"
        subtitle="Watch the AI concierge book rooms, take orders and hand off to your team — in English, Hausa, Igbo, Yoruba or Pidgin."
      />

      <div className="inbox-layout">
        <div className="card" style={{ display: "flex", flexDirection: "column", overflow: "hidden", minHeight: 0 }}>
          <div
            style={{
              padding: "14px 16px",
              borderBottom: "1px solid var(--line)",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 10,
              flexShrink: 0,
            }}
          >
            <div>
              <div className="card-title">Conversations</div>
              <div className="card-sub">
                {list.loading && list.data ? "Refreshing…" : `${convos.length} chat${convos.length === 1 ? "" : "s"}`}
              </div>
            </div>
            <Button variant="primary" size="sm" onClick={startNewChat}>
              <Plus size={14} /> New chat
            </Button>
          </div>

          <div className="convo-list" style={{ flex: 1 }}>
            {list.loading && !list.data ? (
              <Loading label="Loading chats" />
            ) : list.error && !list.data ? (
              <div style={{ padding: 14 }} className="stack-sm">
                <ErrorNote message={list.error} />
                <div>
                  <Button size="sm" variant="secondary" onClick={list.reload}>
                    <RefreshCw size={13} /> Try again
                  </Button>
                </div>
              </div>
            ) : convos.length === 0 ? (
              <EmptyState
                icon={<MessageCircle size={18} />}
                title="No conversations yet"
                text="Start a new chat and send a message as a guest to see the AI in action."
                action={
                  <Button size="sm" variant="primary" onClick={startNewChat}>
                    <Plus size={14} /> New chat
                  </Button>
                }
              />
            ) : (
              convos.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  className={`convo-item ${activeId === c.id && !newMode ? "active" : ""}`}
                  onClick={() => selectConvo(c)}
                  aria-label={`Open conversation with ${c.customer_name || c.contact}`}
                >
                  <Avatar name={c.customer_name || "Guest"} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div className="between" style={{ gap: 6 }}>
                      <span className="semibold truncate" style={{ minWidth: 0 }}>
                        {c.customer_name || "Guest"}
                      </span>
                      <span className="small muted nowrap">{timeAgo(c.last_message_at)}</span>
                    </div>
                    <div className="small muted truncate">{c.contact}</div>
                    <div className="between" style={{ gap: 8, marginTop: 4 }}>
                      <span className="small muted truncate" style={{ flex: 1, minWidth: 0 }}>
                        {previewOf(c)}
                      </span>
                      <StatusPill status={c.status} />
                    </div>
                  </div>
                </button>
              ))
            )}
          </div>
        </div>

        <div className="card chat-col" style={{ overflow: "hidden" }}>
          {!hasThread ? (
            <div style={{ flex: 1, display: "grid", placeItems: "center" }}>
              <EmptyState
                icon={<MessageCircle size={20} />}
                title="Select a conversation"
                text="Pick a chat on the left, or start a fresh WhatsApp demo chat."
                action={
                  <Button size="sm" variant="primary" onClick={startNewChat}>
                    <Plus size={14} /> New chat
                  </Button>
                }
              />
            </div>
          ) : (
            <>
              <div className="chat-head" style={{ flexShrink: 0 }}>
                <div className="row" style={{ gap: 10, minWidth: 0 }}>
                  <Avatar name={displayName} />
                  <div style={{ minWidth: 0 }}>
                    <div className="semibold truncate">{displayName}</div>
                    <div className="small muted truncate">{displayContact || "WhatsApp guest"}</div>
                  </div>
                </div>
                <div className="row-wrap" style={{ gap: 6 }}>
                  <StatusPill status={status} />
                  {status === "ai" && (
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => setMode("human")}
                      disabled={activeId == null || toggling}
                      title="Pause the AI and reply as staff"
                    >
                      <UserCog size={14} /> {toggling ? "…" : "Take over"}
                    </Button>
                  )}
                  {status === "human" && (
                    <Button
                      size="sm"
                      variant="primary"
                      onClick={() => setMode("ai")}
                      disabled={activeId == null || toggling}
                      title="Re-enable AI replies"
                    >
                      <Bot size={14} /> {toggling ? "…" : "Return to AI"}
                    </Button>
                  )}
                  {isClosed && (
                    <Button
                      size="sm"
                      variant="primary"
                      onClick={() => setMode("ai")}
                      disabled={activeId == null || toggling}
                      title="Reopen this chat with the AI assistant"
                    >
                      <Bot size={14} /> {toggling ? "…" : "Reopen with AI"}
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="ghost"
                    className="btn-icon"
                    aria-label="Close conversation"
                    title="Close conversation"
                    onClick={closeConversation}
                    disabled={activeId == null || isClosed || closing}
                  >
                    <X size={16} />
                  </Button>
                </div>
              </div>

              {isHuman && (
                <div className="banner" style={{ margin: "10px 14px 0", flexShrink: 0 }}>
                  <UserCog size={15} />
                  <span>
                    <strong>Human takeover active</strong> — AI replies are paused
                    {activeConvo?.handoff_reason ? ` · ${activeConvo.handoff_reason}` : ""}.
                  </span>
                </div>
              )}
              {isClosed && (
                <div className="banner" style={{ margin: "10px 14px 0", flexShrink: 0 }}>
                  <span>
                    <strong>Conversation closed.</strong> Reopen with AI to resume replies.
                  </span>
                </div>
              )}

              <div className="chat-body" ref={bodyRef} style={{ minHeight: 260 }}>
                {loadingThread ? (
                  <Loading label="Opening chat" />
                ) : messages.length === 0 ? (
                  <div style={{ margin: "auto", width: "100%" }}>
                    <EmptyState
                      icon={<MessageCircle size={19} />}
                      title={newMode ? "New WhatsApp chat" : "No messages yet"}
                      text={
                        newMode
                          ? `Send a message as a guest from ${freshContact} — or tap a suggestion below.`
                          : "Send a message as a guest below to restart the conversation."
                      }
                    />
                  </div>
                ) : (
                  messages.map((m, i) => {
                    const sender = String(m.sender || "customer").toLowerCase();
                    if (sender === "system") {
                      return (
                        <div key={m.id ?? i} style={{ textAlign: "center" }}>
                          <span
                            style={{
                              display: "inline-block",
                              fontSize: 11.5,
                              color: "var(--muted)",
                              background: "#eceae4",
                              borderRadius: 99,
                              padding: "3px 11px",
                            }}
                          >
                            {m.content}
                          </span>
                        </div>
                      );
                    }
                    const isStaffMsg = sender === "staff" || sender === "human";
                    const isOut = isStaffMsg || sender === "ai" || sender === "bot" || sender === "agent" || sender === "assistant";
                    const meta = parseMeta(m);
                    const label = isStaffMsg
                      ? meta.author || "Staff"
                      : isOut
                        ? "Palmcourt AI"
                        : "Guest";
                    return (
                      <div key={m.id ?? i} className={`bubble-row ${isOut ? "out" : ""}`}>
                        <div className={`bubble ${isOut ? "out" : "in"} ${isStaffMsg ? "staff" : ""}`}>
                          <div>{m.content}</div>
                          <div className="bubble-meta" style={{ textAlign: isOut ? "right" : "left" }}>
                            {label} · {fmtTime(m.created_at)}
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              <div style={{ flexShrink: 0, background: "var(--surface)" }}>
                {messages.length <= 2 && (
                  <div style={{ borderTop: "1px solid var(--line)" }}>
                    <div
                      className="row-wrap"
                      style={{
                        padding: "10px 14px 6px",
                        gap: 6,
                      }}
                    >
                      <span className="small muted" style={{ marginRight: 2 }}>
                        Try:
                      </span>
                      {QUICK_REPLIES.map((q) => (
                        <button
                          key={q}
                          type="button"
                          onClick={() => sendGuest(q)}
                          disabled={sendingGuest}
                          style={{ ...CHIP_STYLE, opacity: sendingGuest ? 0.55 : 1 }}
                        >
                          {q}
                        </button>
                      ))}
                    </div>
                    <div
                      className="row-wrap"
                      style={{
                        padding: "0 14px 10px",
                        gap: 6,
                      }}
                    >
                      <span className="small muted" style={{ marginRight: 2 }}>
                        Speak your language:
                      </span>
                      {MULTILINGUAL_REPLIES.map((m) => (
                        <button
                          key={m.label}
                          type="button"
                          onClick={() => sendGuest(m.text)}
                          disabled={sendingGuest}
                          title={m.text}
                          style={{ ...CHIP_STYLE, opacity: sendingGuest ? 0.55 : 1 }}
                        >
                          <strong style={{ fontWeight: 600 }}>{m.label}</strong> · {m.text}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {isHuman && activeId != null && (
                  <form
                    className="chat-input"
                    onSubmit={(e) => {
                      e.preventDefault();
                      sendStaff();
                    }}
                    style={{ background: "var(--blue-soft)", borderTop: "1px solid var(--line)", alignItems: "stretch" }}
                  >
                    <div style={{ width: "100%" }}>
                      <div className="row" style={{ gap: 6, marginBottom: 6 }}>
                        <UserCog size={13} color="#2d5694" />
                        <span className="small semibold" style={{ color: "#2d5694" }}>
                          Reply as staff
                        </span>
                        <span className="small muted">AI is paused — your reply goes out as a human agent.</span>
                      </div>
                      <div className="row" style={{ gap: 8 }}>
                        <Input
                          value={staffText}
                          onChange={(e) => setStaffText(e.target.value)}
                          placeholder="Reply as staff…"
                          aria-label="Reply as staff"
                          disabled={sendingStaff}
                          autoComplete="off"
                        />
                        <Button type="submit" variant="primary" disabled={!staffText.trim() || sendingStaff}>
                          <Send size={15} /> {sendingStaff ? "Sending…" : "Send"}
                        </Button>
                      </div>
                    </div>
                  </form>
                )}

                <form
                  className="chat-input"
                  onSubmit={(e) => {
                    e.preventDefault();
                    sendGuest();
                  }}
                  style={{ borderTop: "1px solid var(--line)" }}
                >
                  <Input
                    value={guestText}
                    onChange={(e) => setGuestText(e.target.value)}
                    placeholder={isHuman ? "Demo: message as guest (AI paused)…" : "Demo: message as guest on WhatsApp…"}
                    aria-label="Send a demo message as a WhatsApp guest"
                    disabled={sendingGuest}
                    autoComplete="off"
                  />
                  <Button type="submit" variant={isHuman ? "secondary" : "primary"} disabled={!guestText.trim() || sendingGuest}>
                    <Send size={15} /> {sendingGuest ? "Sending…" : "Send"}
                  </Button>
                </form>
              </div>
            </>
          )}
        </div>
      </div>
    </>
  );
}
