import { getLlmConfig, type LlmProvider } from "../config";

export function llmAvailable(): boolean {
  return getLlmConfig().configured;
}

export interface LlmMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export async function llmChat(messages: LlmMessage[], opts?: { maxTokens?: number; temperature?: number }): Promise<string | null> {
  const cfg = getLlmConfig();
  if (!cfg.apiKey) return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      Authorization: `Bearer ${cfg.apiKey}`,
    };
    if (cfg.provider === "openrouter") {
      headers["HTTP-Referer"] = "https://palmcourt.local";
      headers["X-Title"] = "Palmcourt OS";
    }

    const body: Record<string, unknown> = {
      model: cfg.model,
      messages,
      temperature: opts?.temperature ?? 0.4,
    };
    if (opts?.maxTokens) body.max_tokens = opts.maxTokens;

    const res = await fetch(`${cfg.baseUrl}/chat/completions`, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    if (!res.ok) {
      const errBody = await res.text().catch(() => "");
      console.error(`[llm:${cfg.provider}] HTTP ${res.status}:`, errBody.slice(0, 300));
      return null;
    }
    const data: any = await res.json();
    const content = data?.choices?.[0]?.message?.content;
    if (typeof content !== "string") return null;
    const trimmed = content.trim();
    return trimmed.length ? trimmed : null;
  } catch (err) {
    console.error(`[llm:${cfg.provider}] error:`, err instanceof Error ? err.message : String(err));
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function llmText(
  system: string,
  user: string,
  history?: { sender: string; content: string }[],
): Promise<string | null> {
  const messages: LlmMessage[] = [{ role: "system", content: system }];
  if (Array.isArray(history) && history.length > 0) {
    // Include up to last 6 prior turns for conversational context
    const recent = history.slice(-7, -1);
    for (const h of recent) {
      if (!h?.content) continue;
      if (h.sender === "customer") messages.push({ role: "user", content: h.content });
      else if (h.sender === "ai" || h.sender === "staff") messages.push({ role: "assistant", content: h.content });
    }
  }
  messages.push({ role: "user", content: user });
  return llmChat(messages);
}

export async function llmJson<T>(system: string, user: string): Promise<T | null> {
  const raw = await llmText(
    `${system}\nRespond with strict JSON only — no markdown, no commentary, no code fences.`,
    user,
  );
  if (!raw) return null;
  let cleaned = raw.trim();
  cleaned = cleaned.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "").trim();
  try {
    return JSON.parse(cleaned) as T;
  } catch {
    const start = cleaned.search(/[[{]/);
    if (start < 0) return null;
    const closeChar = cleaned[start] === "{" ? "}" : "]";
    const end = cleaned.lastIndexOf(closeChar);
    if (end <= start) return null;
    try {
      return JSON.parse(cleaned.slice(start, end + 1)) as T;
    } catch {
      return null;
    }
  }
}

export interface LlmTestResult {
  ok: boolean;
  provider: LlmProvider;
  model: string;
  baseUrl: string;
  latencyMs: number;
  reply?: string;
  error?: string;
}

export async function testLlmConnection(): Promise<LlmTestResult> {
  const cfg = getLlmConfig();
  const started = Date.now();
  if (!cfg.apiKey) {
    return {
      ok: false,
      provider: cfg.provider,
      model: cfg.model,
      baseUrl: cfg.baseUrl,
      latencyMs: 0,
      error: "No AI API key configured. Add LLM_API_KEY (or OPENAI_API_KEY / GEMINI_API_KEY / GROQ_API_KEY).",
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      Authorization: `Bearer ${cfg.apiKey}`,
    };
    if (cfg.provider === "openrouter") {
      headers["HTTP-Referer"] = "https://palmcourt.local";
      headers["X-Title"] = "Palmcourt OS";
    }
    const res = await fetch(`${cfg.baseUrl}/chat/completions`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        model: cfg.model,
        messages: [
          { role: "system", content: "Reply with a short confirmation." },
          { role: "user", content: "Reply with exactly: OK" },
        ],
        max_tokens: 16,
        temperature: 0,
      }),
      signal: controller.signal,
    });
    const latencyMs = Date.now() - started;
    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      let detail = errText;
      try {
        const parsed = JSON.parse(errText);
        detail = parsed?.error?.message || parsed?.message || errText;
      } catch {
        // raw text
      }
      return {
        ok: false,
        provider: cfg.provider,
        model: cfg.model,
        baseUrl: cfg.baseUrl,
        latencyMs,
        error: `HTTP ${res.status}: ${String(detail).slice(0, 240)}`,
      };
    }
    const data: any = await res.json();
    const reply = String(data?.choices?.[0]?.message?.content ?? "").trim();
    return {
      ok: true,
      provider: cfg.provider,
      model: cfg.model,
      baseUrl: cfg.baseUrl,
      latencyMs,
      reply: reply || "OK",
    };
  } catch (err) {
    return {
      ok: false,
      provider: cfg.provider,
      model: cfg.model,
      baseUrl: cfg.baseUrl,
      latencyMs: Date.now() - started,
      error: err instanceof Error ? err.message : String(err),
    };
  } finally {
    clearTimeout(timer);
  }
}
