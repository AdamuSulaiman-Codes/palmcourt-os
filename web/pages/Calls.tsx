import { useEffect, useRef, useState } from "react";
import {
  PhoneCall,
  Phone,
  PhoneOff,
  Send,
  Clock,
  RefreshCw,
  Mic,
  MicOff,
  Volume2,
  VolumeX,
} from "lucide-react";
import { get, post, getToken, fmtMoney, fmtDate, fmtTime, timeAgo, titleCase } from "../lib/api";
import {
  PageHead,
  Card,
  Button,
  Badge,
  StatusPill,
  Input,
  Select,
  EmptyState,
  Loading,
  ErrorNote,
  toast,
  useAsync,
} from "../components/ui";

const CALL_PHRASES = [
  "Hello!",
  "Hi, I'd like to book a room for this weekend",
  "How much is a Deluxe room?",
  "I want to order 2 jollof rice and 1 chapman",
  "Reserve a table for 2 tomorrow at 7pm",
  "Thanks, that's all. Goodbye.",
];

const VOICE_OPTIONS = [
  { id: "ng", label: "Nigerian English", lang: "en-NG" },
  { id: "us", label: "US English", lang: "en-US" },
  { id: "gb", label: "British English", lang: "en-GB" },
  { id: "au", label: "Australian English", lang: "en-AU" },
];

function fmtDuration(sec: any): string {
  const s = Math.max(0, Math.round(Number(sec || 0)));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return m > 0 ? `${m}m ${r}s` : `${r}s`;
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

function formatForFallbackSpeech(raw: string): string {
  return String(raw || "")
    .replace(/₦\s*([\d,]+)/g, "$1 naira")
    .replace(/(\d+)\s*×\s*/g, "$1 ")
    .replace(/[—–]/g, ", ")
    .replace(/\n+/g, ". ")
    .replace(/\s{2,}/g, " ")
    .trim();
}

function getSpeechRecognitionCtor(): any {
  if (typeof window === "undefined") return null;
  return (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition || null;
}

export default function Calls() {
  const calls = useAsync(() => get("/api/calls"), []);
  const list: any[] = calls.data?.calls || [];

  const [active, setActive] = useState<any>(null);
  const [callerText, setCallerText] = useState("");
  const [starting, setStarting] = useState(false);
  const [sending, setSending] = useState(false);
  const [ending, setEnding] = useState(false);

  // Live phone call audio & automatic mic states
  const [voiceId, setVoiceId] = useState("ng");
  const [voiceOn, setVoiceOn] = useState(true);
  const [micMuted, setMicMuted] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [interimText, setInterimText] = useState("");
  const [micError, setMicError] = useState<string | null>(null);

  const micSupported = Boolean(getSpeechRecognitionCtor());

  const bodyRef = useRef<HTMLDivElement>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioUrlRef = useRef<string | null>(null);
  const ttsAbortRef = useRef<AbortController | null>(null);
  const recRef = useRef<any>(null);
  const silenceTimerRef = useRef<any>(null);
  const restartTimerRef = useRef<any>(null);

  const activeRef = useRef<any>(null);
  const sendingRef = useRef(false);
  const speakingRef = useRef(false);
  const voiceOnRef = useRef(true);
  const voiceIdRef = useRef("ng");
  const micMutedRef = useRef(false);
  const micPermissionDeniedRef = useRef(false);

  const isLive = !!active && active.status === "in_progress";

  useEffect(() => {
    activeRef.current = active;
  }, [active]);

  useEffect(() => {
    sendingRef.current = sending;
  }, [sending]);

  useEffect(() => {
    voiceOnRef.current = voiceOn;
  }, [voiceOn]);

  useEffect(() => {
    voiceIdRef.current = voiceId;
  }, [voiceId]);

  useEffect(() => {
    micMutedRef.current = micMuted;
  }, [micMuted]);

  useEffect(() => {
    return () => {
      stopAllAudio();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const el = bodyRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  }, [active?.id, active?.transcript?.length, active?.status, interimText]);

  function clearTimers() {
    if (silenceTimerRef.current) {
      clearTimeout(silenceTimerRef.current);
      silenceTimerRef.current = null;
    }
    if (restartTimerRef.current) {
      clearTimeout(restartTimerRef.current);
      restartTimerRef.current = null;
    }
  }

  function stopListening() {
    clearTimers();
    if (recRef.current) {
      try {
        recRef.current.onend = null;
        recRef.current.onresult = null;
        recRef.current.onerror = null;
        recRef.current.abort?.();
        recRef.current.stop?.();
      } catch {
        // ignore
      }
      recRef.current = null;
    }
    setIsListening(false);
    setInterimText("");
  }

  function stopSpeaking() {
    if (ttsAbortRef.current) {
      try {
        ttsAbortRef.current.abort();
      } catch {
        // ignore
      }
      ttsAbortRef.current = null;
    }
    if (audioRef.current) {
      try {
        audioRef.current.onended = null;
        audioRef.current.onerror = null;
        audioRef.current.pause();
        audioRef.current.currentTime = 0;
      } catch {
        // ignore
      }
    }
    if (audioUrlRef.current) {
      URL.revokeObjectURL(audioUrlRef.current);
      audioUrlRef.current = null;
    }
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
    }
    speakingRef.current = false;
    setIsSpeaking(false);
  }

  function stopAllAudio() {
    stopSpeaking();
    stopListening();
  }

  function canAutoListenNow(): boolean {
    return Boolean(
      activeRef.current &&
        activeRef.current.status === "in_progress" &&
        !micMutedRef.current &&
        !micPermissionDeniedRef.current &&
        !speakingRef.current &&
        !sendingRef.current &&
        getSpeechRecognitionCtor(),
    );
  }

  function scheduleAutoListen(delayMs = 250) {
    if (restartTimerRef.current) clearTimeout(restartTimerRef.current);
    restartTimerRef.current = setTimeout(() => {
      restartTimerRef.current = null;
      if (canAutoListenNow()) startListening();
    }, delayMs);
  }

  function startListening() {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setMicError("Live microphone works in Chrome, Edge, or Safari. You can still type below.");
      return;
    }
    if (!canAutoListenNow()) return;

    stopListening();
    setMicError(null);

    try {
      const rec = new Ctor();
      rec.lang = VOICE_OPTIONS.find((v) => v.id === voiceIdRef.current)?.lang || "en-NG";
      rec.continuous = true;
      rec.interimResults = true;
      rec.maxAlternatives = 1;

      let committed = "";
      let latestFull = "";
      let submitted = false;

      const submitNow = () => {
        if (submitted) return;
        const spoken = latestFull.trim();
        if (!spoken) return;
        submitted = true;
        stopListening();
        if (activeRef.current?.status === "in_progress") {
          void sendCall(spoken);
        }
      };

      rec.onstart = () => {
        setIsListening(true);
        setInterimText("");
      };

      rec.onresult = (event: any) => {
        if (submitted) return;
        let interim = "";
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const piece = (event.results[i][0]?.transcript || "").trim();
          if (!piece) continue;
          if (event.results[i].isFinal) {
            committed = committed ? `${committed} ${piece}` : piece;
          } else {
            interim = interim ? `${interim} ${piece}` : piece;
          }
        }
        latestFull = [committed, interim].filter(Boolean).join(" ").trim();
        setInterimText(latestFull);

        // Wait ~1.5s of silence after the caller finishes speaking, then send automatically
        if (silenceTimerRef.current) clearTimeout(silenceTimerRef.current);
        if (latestFull) {
          silenceTimerRef.current = setTimeout(() => {
            submitNow();
          }, 1500);
        }
      };

      rec.onerror = (event: any) => {
        const code = event?.error || "";
        if (code === "not-allowed" || code === "service-not-allowed") {
          micPermissionDeniedRef.current = true;
          setMicMuted(true);
          setMicError("Microphone permission was blocked. Allow mic access in your browser address bar, then unmute.");
        } else if (code === "audio-capture") {
          setMicError("No microphone found. Plug in or select a microphone in your system settings.");
        } else if (code === "no-speech" || code === "aborted") {
          // Normal silence timeout — onend will silently restart listening
        } else if (code === "network") {
          setMicError(
            "Built-in browser speech recognition is blocked in this browser (common in Brave, Arc, or embedded browsers). Open palmcourt-os.vercel.app in Google Chrome or Safari for automatic live mic.",
          );
          stopListening();
        }
      };

      rec.onend = () => {
        recRef.current = null;
        setIsListening(false);
        if (!submitted && latestFull.trim()) {
          submitNow();
          return;
        }
        setInterimText("");
        // Keep the mic automatically live for the whole call!
        if (!submitted && canAutoListenNow()) {
          scheduleAutoListen(250);
        }
      };

      recRef.current = rec;
      rec.start();
    } catch {
      setIsListening(false);
      if (canAutoListenNow()) scheduleAutoListen(600);
    }
  }

  function speakFallbackBrowser(text: string, resumeMicAfter: boolean) {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) {
      speakingRef.current = false;
      setIsSpeaking(false);
      if (resumeMicAfter) scheduleAutoListen(200);
      return;
    }
    try {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(formatForFallbackSpeech(text));
      const targetLang = VOICE_OPTIONS.find((v) => v.id === voiceIdRef.current)?.lang || "en-US";
      utter.lang = targetLang;
      const voices = window.speechSynthesis.getVoices();
      const match =
        voices.find((v) => v.lang.toLowerCase() === targetLang.toLowerCase()) ||
        voices.find((v) => /Google|Samantha|Karen|Daniel|Moira|Tessa/i.test(v.name));
      if (match) utter.voice = match;
      utter.rate = 1.0;
      utter.onstart = () => {
        speakingRef.current = true;
        setIsSpeaking(true);
      };
      utter.onend = () => {
        speakingRef.current = false;
        setIsSpeaking(false);
        if (resumeMicAfter) scheduleAutoListen(200);
      };
      utter.onerror = () => {
        speakingRef.current = false;
        setIsSpeaking(false);
        if (resumeMicAfter) scheduleAutoListen(200);
      };
      window.speechSynthesis.speak(utter);
    } catch {
      speakingRef.current = false;
      setIsSpeaking(false);
      if (resumeMicAfter) scheduleAutoListen(200);
    }
  }

  async function speakReply(text: string, resumeMicAfter: boolean) {
    if (!voiceOnRef.current || !text.trim()) {
      if (resumeMicAfter) scheduleAutoListen(200);
      return;
    }

    stopListening();
    stopSpeaking();

    speakingRef.current = true;
    setIsSpeaking(true);

    const controller = new AbortController();
    ttsAbortRef.current = controller;

    try {
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      const token = getToken();
      if (token) headers.Authorization = `Bearer ${token}`;

      const res = await fetch("/api/voice/tts", {
        method: "POST",
        headers,
        body: JSON.stringify({ text, voice: voiceIdRef.current }),
        credentials: "same-origin",
        signal: controller.signal,
      });

      if (!res.ok) throw new Error(`TTS HTTP ${res.status}`);
      const blob = await res.blob();
      if (controller.signal.aborted) return;

      const url = URL.createObjectURL(blob);
      audioUrlRef.current = url;

      if (!audioRef.current) {
        audioRef.current = new Audio();
      }
      const audio = audioRef.current;
      audio.src = url;
      audio.onended = () => {
        if (audioUrlRef.current === url) {
          URL.revokeObjectURL(url);
          audioUrlRef.current = null;
        }
        speakingRef.current = false;
        setIsSpeaking(false);
        if (resumeMicAfter) scheduleAutoListen(200);
      };
      audio.onerror = () => {
        speakingRef.current = false;
        setIsSpeaking(false);
        if (resumeMicAfter) scheduleAutoListen(200);
      };

      await audio.play();
    } catch (err: any) {
      if (err?.name === "AbortError" || controller.signal.aborted) return;
      // Seamless fallback if neural TTS is temporarily unreachable
      speakFallbackBrowser(text, resumeMicAfter);
    }
  }

  async function requestMicPermissionOnClick(): Promise<boolean> {
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      return Boolean(getSpeechRecognitionCtor());
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      // Release the probe stream immediately so SpeechRecognition gets exclusive mic access
      stream.getTracks().forEach((t) => t.stop());
      micPermissionDeniedRef.current = false;
      return true;
    } catch (err: any) {
      const name = String(err?.name || "");
      if (name === "NotAllowedError" || name === "PermissionDeniedError") {
        micPermissionDeniedRef.current = true;
        setMicMuted(true);
        setMicError("Microphone permission was denied. Allow mic access in your browser to talk automatically.");
        return false;
      }
      // Other getUserMedia quirks shouldn't lock the mic muted — let SpeechRecognition still try
      return true;
    }
  }

  async function startCall() {
    if (starting) return;
    stopAllAudio();
    setMicError(null);
    setMicMuted(false);
    micMutedRef.current = false;
    setStarting(true);

    // Unlock audio element synchronously inside user click gesture (Safari/Chrome autoplay policy)
    if (!audioRef.current) {
      audioRef.current = new Audio();
    }
    // Request mic permission immediately while user gesture is active
    if (micSupported) {
      await requestMicPermissionOnClick();
    }

    try {
      const res = await post("/api/voice/start", {});
      activeRef.current = res.call;
      setActive(res.call);
      setCallerText("");
      calls.reload();
      toast("Live call connected — just speak naturally");
      if (res.reply) {
        void speakReply(res.reply, true);
      } else {
        scheduleAutoListen(200);
      }
    } catch (e: any) {
      toast(e?.message || "Could not start call", "error");
    } finally {
      setStarting(false);
    }
  }

  async function sendCall(textArg?: string) {
    const current = activeRef.current;
    const text = (textArg ?? callerText).trim();
    if (!text || !current || current.status !== "in_progress" || sendingRef.current) return;
    stopListening();
    stopSpeaking();
    sendingRef.current = true;
    setSending(true);
    try {
      const res = await post("/api/voice/simulate", {
        call_id: current.id,
        caller: current.caller,
        utterance: text,
        fallback_state: parseMaybe(current.state) || {},
        fallback_transcript: parseMaybe(current.transcript) || [],
      });
      activeRef.current = res.call;
      setActive(res.call);
      setCallerText("");
      calls.reload();
      const callEnded = Boolean(res.done || res.call?.status !== "in_progress");
      if (res.reply) {
        void speakReply(res.reply, !callEnded);
      } else if (!callEnded) {
        scheduleAutoListen(200);
      }
      if (callEnded) toast("Call completed");
    } catch (e: any) {
      toast(e?.message || "Could not send caller message", "error");
      scheduleAutoListen(400);
    } finally {
      sendingRef.current = false;
      setSending(false);
    }
  }

  async function endCall() {
    if (!active || ending) return;
    stopAllAudio();
    setEnding(true);
    try {
      const res = await post(`/api/calls/${active.id}/end`, {});
      activeRef.current = res.call;
      setActive(res.call);
      calls.reload();
      toast("Call ended");
    } catch (e: any) {
      toast(e?.message || "Could not end call", "error");
    } finally {
      setEnding(false);
    }
  }

  function selectCall(c: any) {
    if (active?.id !== c.id) stopAllAudio();
    activeRef.current = c;
    setActive(c);
    setCallerText("");
    setMicError(null);
  }

  function toggleVoice() {
    const next = !voiceOn;
    setVoiceOn(next);
    if (!next) {
      stopSpeaking();
      if (isLive) scheduleAutoListen(200);
    }
  }

  async function toggleMicMute() {
    if (!isLive) return;
    if (micMuted) {
      const ok = await requestMicPermissionOnClick();
      if (!ok) return;
      setMicMuted(false);
      micMutedRef.current = false;
      setMicError(null);
      if (!speakingRef.current && !sendingRef.current) {
        startListening();
      }
    } else {
      setMicMuted(true);
      micMutedRef.current = true;
      stopListening();
    }
  }

  function interruptAndListen() {
    if (!isLive) return;
    stopSpeaking();
    setMicMuted(false);
    micMutedRef.current = false;
    scheduleAutoListen(80);
  }

  const transcript: any[] = (() => {
    const t = parseMaybe(active?.transcript);
    return Array.isArray(t) ? t : [];
  })();
  const state = parseMaybe(active?.state) || {};
  const booking = state?.lastBooking;
  const order = state?.lastOrder;
  const showSummary = !!active && !isLive;

  return (
    <>
      <PageHead
        title="Phone agent"
        subtitle="Click Start live call — the AI answers in a natural voice and automatically listens hands-free like a real phone call."
        actions={
          <div className="row" style={{ gap: 8 }}>
            <Select
              value={voiceId}
              onChange={(e) => setVoiceId(e.target.value)}
              aria-label="AI voice"
              style={{ width: 170 }}
            >
              {VOICE_OPTIONS.map((v) => (
                <option key={v.id} value={v.id}>
                  Voice: {v.label}
                </option>
              ))}
            </Select>
            <Button variant="primary" onClick={startCall} disabled={starting}>
              <PhoneCall size={15} /> {starting ? "Connecting…" : "Start live call"}
            </Button>
          </div>
        }
      />

      <div className="grid grid-1-2">
        <div className="stack">
          <Card
            title="Recent calls"
            subtitle={calls.loading && calls.data ? "Refreshing…" : `${list.length} call${list.length === 1 ? "" : "s"}`}
            noPad
          >
            {calls.loading && !calls.data ? (
              <Loading label="Loading calls" />
            ) : calls.error && !calls.data ? (
              <div style={{ padding: 16 }} className="stack-sm">
                <ErrorNote message={calls.error} />
                <div>
                  <Button size="sm" variant="secondary" onClick={calls.reload}>
                    <RefreshCw size={13} /> Try again
                  </Button>
                </div>
              </div>
            ) : list.length === 0 ? (
              <EmptyState
                icon={<Phone size={18} />}
                title="No calls yet"
                text="Start a live call and talk naturally to the AI phone concierge."
                action={
                  <Button size="sm" variant="primary" onClick={startCall} disabled={starting}>
                    <PhoneCall size={14} /> Start live call
                  </Button>
                }
              />
            ) : (
              <div className="convo-list" style={{ maxHeight: 420 }}>
                {list.map((c) => {
                  const live = c.status === "in_progress";
                  return (
                    <button
                      key={c.id}
                      type="button"
                      className={`convo-item ${active?.id === c.id ? "active" : ""}`}
                      onClick={() => selectCall(c)}
                      aria-label={`Open call with ${c.caller}`}
                    >
                      <div
                        style={{
                          width: 36,
                          height: 36,
                          borderRadius: 10,
                          display: "grid",
                          placeItems: "center",
                          background: live ? "var(--brand-soft)" : "#eceae4",
                          color: live ? "var(--brand-strong)" : "#5b6660",
                          flexShrink: 0,
                        }}
                      >
                        <Phone size={16} />
                      </div>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div className="between" style={{ gap: 6 }}>
                          <span className="semibold truncate" style={{ minWidth: 0 }}>
                            {c.caller || "Unknown caller"}
                          </span>
                          <span className="small muted nowrap">{timeAgo(c.started_at)}</span>
                        </div>
                        <div className="row-wrap" style={{ gap: 6, marginTop: 4 }}>
                          <StatusPill status={c.outcome || c.status} />
                          <span className="small muted nowrap">{c.duration_sec ? fmtDuration(c.duration_sec) : "—"}</span>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </Card>

          <Card title="Phone webhook" subtitle="Connect a real phone number later">
            <div className="stack-sm">
              <div className="small muted">
                Live browser calls work right now with a natural AI voice and automatic hands-free mic. When ready to
                connect a real phone number, point Twilio Voice, Vapi, or Retell at:
              </div>
              <div className="row-wrap" style={{ gap: 8 }}>
                <span className="pill pill-gray" style={{ fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace" }}>
                  POST
                </span>
                <code
                  style={{
                    fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
                    fontSize: 12,
                    background: "var(--surface-2)",
                    border: "1px solid var(--line)",
                    borderRadius: 6,
                    padding: "3px 7px",
                    wordBreak: "break-all",
                  }}
                >
                  /api/voice/webhook
                </code>
              </div>
            </div>
          </Card>
        </div>

        <div className="stack">
          <div
            className="card chat-col"
            style={{ overflow: "hidden", height: "min(620px, 76vh)", minHeight: 460 }}
          >
            {!active ? (
              <div style={{ flex: 1, display: "grid", placeItems: "center" }}>
                <EmptyState
                  icon={<PhoneCall size={22} />}
                  title="Ready to call the AI concierge"
                  text="Click Start live call — the AI will greet you in a natural voice and automatically listen to your microphone for a real hands-free conversation."
                  action={
                    <Button size="sm" variant="primary" onClick={startCall} disabled={starting}>
                      <PhoneCall size={14} /> {starting ? "Connecting…" : "Start live call"}
                    </Button>
                  }
                />
              </div>
            ) : (
              <>
                <div className="chat-head" style={{ flexShrink: 0 }}>
                  <div className="row" style={{ gap: 10, minWidth: 0 }}>
                    <div
                      style={{
                        width: 36,
                        height: 36,
                        borderRadius: 10,
                        display: "grid",
                        placeItems: "center",
                        background: isLive ? "var(--brand-soft)" : "#eceae4",
                        color: isLive ? "var(--brand-strong)" : "#5b6660",
                        flexShrink: 0,
                      }}
                    >
                      <Phone size={16} />
                    </div>
                    <div style={{ minWidth: 0 }}>
                      <div className="semibold truncate">{active.caller || "Live call"}</div>
                      <div className="row small muted" style={{ gap: 6, marginTop: 2 }}>
                        {isLive ? (
                          <>
                            <span className="pulse-dot" />
                            <span>
                              {isSpeaking
                                ? "AI is speaking…"
                                : sending
                                  ? "AI is thinking…"
                                  : isListening
                                    ? "Listening — speak naturally…"
                                    : micMuted
                                      ? "Microphone muted"
                                      : "Connected — hands-free"}
                            </span>
                          </>
                        ) : (
                          <>
                            <Clock size={12} />
                            <span>
                              {titleCase(active.outcome || active.status)} · {fmtDuration(active.duration_sec)}
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                  <div className="row-wrap" style={{ gap: 6 }}>
                    {isLive && (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={toggleVoice}
                        title={voiceOn ? "Mute AI voice" : "Unmute AI voice"}
                      >
                        {voiceOn ? <Volume2 size={14} /> : <VolumeX size={14} />}
                        {voiceOn ? "Speaker on" : "Muted"}
                      </Button>
                    )}
                    <StatusPill status={active.outcome || active.status} />
                    {isLive && (
                      <Button size="sm" variant="danger" onClick={endCall} disabled={ending}>
                        <PhoneOff size={14} /> {ending ? "Ending…" : "End call"}
                      </Button>
                    )}
                  </div>
                </div>

                <div className="chat-body" ref={bodyRef} style={{ minHeight: 0 }}>
                  {transcript.length === 0 ? (
                    <div style={{ margin: "auto", width: "100%" }}>
                      <EmptyState
                        icon={<PhoneCall size={18} />}
                        title="Call connected"
                        text="Just speak naturally — the AI is listening automatically."
                      />
                    </div>
                  ) : (
                    transcript.map((t: any, i: number) => {
                      const role = String(t.role || "agent").toLowerCase();
                      const isCaller = role === "caller" || role === "user";
                      return (
                        <div key={i} className={`bubble-row ${isCaller ? "out" : ""}`}>
                          <div className={`bubble ${isCaller ? "out" : "in"}`}>
                            <div>{t.text}</div>
                            <div className="bubble-meta" style={{ textAlign: isCaller ? "right" : "left" }}>
                              {isCaller ? "You (Caller)" : "AI Concierge"}
                              {t.at ? ` · ${fmtTime(t.at)}` : ""}
                            </div>
                          </div>
                        </div>
                      );
                    })
                  )}
                  {isListening && interimText && (
                    <div className="bubble-row out">
                      <div className="bubble out" style={{ opacity: 0.72, fontStyle: "italic" }}>
                        <div>{interimText}…</div>
                        <div className="bubble-meta" style={{ textAlign: "right" }}>
                          Listening…
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                {isLive ? (
                  <div style={{ flexShrink: 0, background: "var(--surface)" }}>
                    {/* Automatic Hands-Free Call Bar */}
                    <div
                      className="between"
                      style={{
                        padding: "10px 14px",
                        borderTop: "1px solid var(--line)",
                        background: isListening
                          ? "var(--brand-soft)"
                          : isSpeaking
                            ? "var(--surface-2)"
                            : "var(--surface)",
                        gap: 10,
                        flexWrap: "wrap",
                      }}
                    >
                      <div className="row" style={{ gap: 10, alignItems: "center" }}>
                        {isListening ? (
                          <span className="pulse-dot" />
                        ) : (
                          <Mic size={15} color={micMuted ? "#991b1b" : "var(--brand-strong)"} />
                        )}
                        <div className="small semibold" style={{ color: "var(--ink)" }}>
                          {isSpeaking
                            ? "AI is speaking…"
                            : sending
                              ? "Thinking…"
                              : isListening
                                ? "Mic is live — just talk naturally"
                                : micMuted
                                  ? "Microphone muted"
                                  : micSupported
                                    ? "Automatic hands-free call active"
                                    : "Use Chrome, Edge, or Safari for live mic"}
                        </div>
                      </div>
                      <div className="row" style={{ gap: 6 }}>
                        {isSpeaking && micSupported && (
                          <Button type="button" size="sm" variant="secondary" onClick={interruptAndListen}>
                            <Mic size={14} /> Interrupt
                          </Button>
                        )}
                        {micSupported && (
                          <Button
                            type="button"
                            size="sm"
                            variant={micMuted ? "primary" : "secondary"}
                            onClick={toggleMicMute}
                          >
                            {micMuted ? <Mic size={14} /> : <MicOff size={14} />}
                            {micMuted ? "Unmute mic" : "Mute mic"}
                          </Button>
                        )}
                      </div>
                    </div>

                    {micError && (
                      <div
                        className="small"
                        style={{
                          padding: "6px 14px",
                          background: "var(--red-soft, #fef2f2)",
                          color: "var(--red-strong, #991b1b)",
                          borderTop: "1px solid var(--line)",
                        }}
                      >
                        {micError}
                      </div>
                    )}

                    <div
                      className="row-wrap"
                      style={{ padding: "8px 14px", gap: 6, borderTop: "1px solid var(--line)" }}
                    >
                      <span className="small muted" style={{ marginRight: 2 }}>
                        Quick say:
                      </span>
                      {CALL_PHRASES.map((p) => (
                        <button
                          key={p}
                          type="button"
                          onClick={() => sendCall(p)}
                          disabled={sending}
                          style={{
                            border: "1px solid var(--line-strong)",
                            background: "var(--surface)",
                            color: "var(--ink-2)",
                            borderRadius: 99,
                            padding: "4px 10px",
                            fontSize: 12,
                            fontWeight: 500,
                            cursor: sending ? "not-allowed" : "pointer",
                            lineHeight: 1.35,
                            opacity: sending ? 0.55 : 1,
                          }}
                        >
                          {p}
                        </button>
                      ))}
                    </div>

                    <form
                      className="chat-input"
                      onSubmit={(e) => {
                        e.preventDefault();
                        sendCall();
                      }}
                      style={{ borderTop: "1px solid var(--line)" }}
                    >
                      <Input
                        value={callerText}
                        onChange={(e) => setCallerText(e.target.value)}
                        placeholder="Or type what the caller says…"
                        aria-label="Speak or type as the caller"
                        disabled={sending}
                        autoComplete="off"
                      />
                      <Button type="submit" variant="primary" disabled={!callerText.trim() || sending}>
                        <Send size={15} /> {sending ? "Sending…" : "Send"}
                      </Button>
                    </form>
                  </div>
                ) : (
                  <div
                    className="small muted"
                    style={{
                      padding: "12px 16px",
                      borderTop: "1px solid var(--line)",
                      background: "var(--surface)",
                      flexShrink: 0,
                    }}
                  >
                    Call ended — transcript is read-only. Start a new live call to try again.
                  </div>
                )}
              </>
            )}
          </div>

          {active && showSummary && (
            <div className="card card-pad">
              <div className="between" style={{ alignItems: "flex-start", gap: 10 }}>
                <div>
                  <div className="card-title">Call summary</div>
                  <div className="card-sub">
                    {fmtDate(active.started_at, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })} ·
                    Duration {fmtDuration(active.duration_sec)}
                  </div>
                </div>
                <StatusPill status={active.outcome || active.status} />
              </div>
              {active.summary ? (
                <p style={{ margin: "10px 0 0", lineHeight: 1.55 }}>{active.summary}</p>
              ) : (
                <div className="small muted" style={{ marginTop: 10 }}>
                  No summary recorded for this call.
                </div>
              )}
              {(booking || order) && (
                <div
                  style={{
                    marginTop: 12,
                    background: "var(--brand-soft)",
                    border: "1px solid #cfe5da",
                    borderRadius: 10,
                    padding: "10px 12px",
                  }}
                >
                  {booking && (
                    <div className="row-wrap" style={{ gap: 8 }}>
                      <Badge tone="green">Booked</Badge>
                      <span className="semibold">{booking.code}</span>
                      <span className="small muted">
                        Room {booking.room} · {booking.check_in} → {booking.check_out}
                        {booking.total != null ? ` · ${fmtMoney(booking.total)}` : ""}
                      </span>
                    </div>
                  )}
                  {order && (
                    <div className="row-wrap" style={{ gap: 8, marginTop: booking ? 6 : 0 }}>
                      <Badge tone="amber">Order</Badge>
                      <span className="semibold">{order.code}</span>
                      <span className="small muted">{order.total != null ? fmtMoney(order.total) : ""}</span>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </>
  );
}
