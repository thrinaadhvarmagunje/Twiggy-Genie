const API_BASE = import.meta.env.VITE_API_URL || "";
const TOKEN_KEY = "twiggy_genie_token";

export function getStoredToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setStoredToken(token: string | null) {
  if (token) {
    localStorage.setItem(TOKEN_KEY, token);
  } else {
    localStorage.removeItem(TOKEN_KEY);
  }
}

export class ApiError extends Error {
  status: number;
  code?: string;
  payload?: unknown;

  constructor(message: string, status: number, code?: string, payload?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.payload = payload;
  }
}

export async function apiFetch<T = unknown>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const token = getStoredToken();
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(options.headers as Record<string, string> | undefined),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
  });

  if (!res.ok) {
    let errMsg = `Request failed (${res.status})`;
    let code: string | undefined;
    let payload: unknown;
    try {
      const data = await res.json();
      payload = data;
      if (data?.detail && typeof data.detail === "object") {
        errMsg = data.detail.message || errMsg;
        code = data.detail.code;
      } else if (typeof data?.detail === "string") {
        errMsg = data.detail;
      } else if (data?.message) {
        errMsg = data.message;
        code = data.code;
      }
    } catch {
      // ignore non-json error body
    }
    throw new ApiError(errMsg, res.status, code, payload);
  }
  const contentType = res.headers.get("content-type") || "";
  if (!contentType.includes("application/json")) {
    throw new ApiError(
      "API returned non-JSON response. Make sure VITE_API_URL points to the running FastAPI backend.",
      res.status,
      "API_NOT_CONNECTED",
    );
  }
  return (await res.json()) as T;
}

export function getOrderSseUrl(orderId: string): string {
  const token = getStoredToken() || "";
  return `${API_BASE}/api/orders/${encodeURIComponent(orderId)}/events?token=${encodeURIComponent(token)}`;
}

export function getOrdersWebSocketUrl(): string {
  const token = getStoredToken() || "";
  if (API_BASE) {
    const wsBase = API_BASE.replace(/^http/i, "ws").replace(/\/$/, "");
    return `${wsBase}/ws/orders?token=${encodeURIComponent(token)}`;
  }
  const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
  return `${proto}//${window.location.host}/ws/orders?token=${encodeURIComponent(token)}`;
}

export function getAgentChatUrl(): string {
  return import.meta.env.VITE_AGENT_URL || `${API_BASE}/api/agent/chat`;
}

export function getAgentTranscribeUrl(): string {
  return `${API_BASE}/api/agent/transcribe`;
}
