import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Bell, Bike, CheckCircle2, ChefHat, Clock, X, XCircle } from "lucide-react";
import { apiFetch, getOrdersWebSocketUrl } from "../lib/api";
import type { Order } from "../lib/types";
import { useAuth } from "./AuthContext";

export interface LiveNotification {
  id: string;
  order_id: string;
  restaurant_name: string;
  status: string;
  message: string;
  eta_minutes?: number;
  rider_name?: string | null;
  rider_phone?: string | null;
  created_at: string;
  read: boolean;
}

interface OrderNotificationContextValue {
  notifications: LiveNotification[];
  unreadCount: number;
  wsConnected: boolean;
  latestOrderEvent: LiveNotification | null;
  browserPermission: NotificationPermission | "unsupported";
  requestBrowserPermission: () => Promise<void>;
  markAllRead: () => void;
  watchOrdersNow: () => void;
}

const OrderNotificationContext = createContext<OrderNotificationContextValue | null>(null);

function playChime() {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(660, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.14);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.35);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.35);
  } catch {
    // ignore autoplay restriction
  }
}

function statusMeta(status: string) {
  switch (status) {
    case "ACCEPTED":
      return { title: "Order Accepted! 🎉", color: "bg-[#1BA672]", Icon: CheckCircle2 };
    case "PREPARING":
      return { title: "Chef is Preparing 🍳", color: "bg-[#FC8019]", Icon: ChefHat };
    case "OUT_FOR_DELIVERY":
      return { title: "Out for Delivery 🛵", color: "bg-blue-600", Icon: Bike };
    case "DELIVERED":
      return { title: "Order Delivered! ✅", color: "bg-[#1BA672]", Icon: CheckCircle2 };
    case "CANCELLED":
      return { title: "Order Cancelled", color: "bg-red-600", Icon: XCircle };
    default:
      return { title: "Order Update", color: "bg-[#02060C]", Icon: Clock };
  }
}

export const OrderNotificationProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const { user, token } = useAuth();
  const navigate = useNavigate();

  const [notifications, setNotifications] = useState<LiveNotification[]>([]);
  const [banner, setBanner] = useState<LiveNotification | null>(null);
  const [latestOrderEvent, setLatestOrderEvent] = useState<LiveNotification | null>(null);
  const [wsConnected, setWsConnected] = useState(false);
  const [browserPermission, setBrowserPermission] = useState<NotificationPermission | "unsupported">(
    typeof window !== "undefined" && "Notification" in window
      ? Notification.permission
      : "unsupported",
  );

  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const pingTimerRef = useRef<number | null>(null);
  const lastStatusMapRef = useRef<Map<string, string>>(new Map());
  const seenKeysRef = useRef<Set<string>>(new Set());

  const fireNotification = useCallback(
    (notif: LiveNotification) => {
      const dedupeKey = `${notif.order_id}:${notif.status}`;
      if (seenKeysRef.current.has(dedupeKey)) return;
      seenKeysRef.current.add(dedupeKey);
      lastStatusMapRef.current.set(notif.order_id, notif.status);

      setLatestOrderEvent(notif);
      setNotifications((prev) => [notif, ...prev].slice(0, 25));
      setBanner(notif);
      playChime();

      if (
        typeof window !== "undefined" &&
        "Notification" in window &&
        Notification.permission === "granted"
      ) {
        const meta = statusMeta(notif.status);
        const title = `${meta.title} (${notif.order_id})`;
        const opts: NotificationOptions = {
          body: `${notif.restaurant_name}: ${notif.message}`,
          icon: "/icon.svg",
          badge: "/icon.svg",
          tag: `${notif.order_id}-${notif.status}`,
          data: { url: "/orders" },
        };
        if ("serviceWorker" in navigator) {
          navigator.serviceWorker.ready
            .then((reg) => reg.showNotification(title, opts))
            .catch(() => {
              try {
                new Notification(title, opts);
              } catch {
                // ignore
              }
            });
        } else {
          try {
            const n = new Notification(title, opts);
            n.onclick = () => {
              window.focus();
              navigate("/orders");
              n.close();
            };
          } catch {
            // ignore
          }
        }
      }

      setTimeout(() => {
        setBanner((prev) => (prev?.id === notif.id ? null : prev));
      }, 6500);
    },
    [navigate],
  );

  // Sync status-diff fallback so even if a mobile carrier briefly drops WS, zero updates are ever missed!
  const syncOrderStatuses = useCallback(async () => {
    if (!user) return;
    try {
      const res = await apiFetch<{ orders: Order[] }>("/api/orders");
      for (const ord of res.orders) {
        const prevStatus = lastStatusMapRef.current.get(ord.order_id);
        if (!prevStatus) {
          // First time seeing this order: seed baseline status silently
          lastStatusMapRef.current.set(ord.order_id, ord.status);
          seenKeysRef.current.add(`${ord.order_id}:${ord.status}`);
        } else if (prevStatus !== ord.status) {
          const latestMsg =
            ord.events?.[ord.events.length - 1]?.message ||
            `Order status updated to ${ord.status.replace(/_/g, " ")}`;
          fireNotification({
            id: `notif_${ord.order_id}_${ord.status}_${Date.now()}`,
            order_id: ord.order_id,
            restaurant_name: ord.restaurant_name,
            status: ord.status,
            message: latestMsg,
            eta_minutes: ord.eta_minutes,
            created_at: ord.updated_at || new Date().toISOString(),
            read: false,
          });
        }
      }
    } catch {
      // ignore transient network error
    }
  }, [user, fireNotification]);

  // Persistent multiplexed WebSocket (/ws/orders) with auto-reconnect + heartbeat ping
  useEffect(() => {
    if (!user || !token) {
      setWsConnected(false);
      return;
    }

    let cancelled = false;
    let attempt = 0;

    const connect = () => {
      if (cancelled) return;
      try {
        const ws = new WebSocket(getOrdersWebSocketUrl());
        wsRef.current = ws;

        ws.onopen = () => {
          attempt = 0;
          setWsConnected(true);
          if (pingTimerRef.current) window.clearInterval(pingTimerRef.current);
          pingTimerRef.current = window.setInterval(() => {
            if (ws.readyState === WebSocket.OPEN) ws.send("ping");
          }, 20000);
        };

        ws.onmessage = (ev) => {
          if (ev.data === "pong") return;
          try {
            const msg = JSON.parse(ev.data);
            if (msg?.type === "order_status" && msg.data?.order_id) {
              const d = msg.data;
              fireNotification({
                id: `ws_${d.order_id}_${d.status}_${Date.now()}`,
                order_id: d.order_id,
                restaurant_name: d.restaurant_name || "Restaurant",
                status: d.status,
                message: d.message || `Order is now ${d.status}`,
                eta_minutes: d.eta_minutes,
                rider_name: d.rider_name ?? null,
                rider_phone: d.rider_phone ?? null,
                created_at: d.created_at || new Date().toISOString(),
                read: false,
              });
            }
          } catch {
            // ignore non-json
          }
        };

        ws.onclose = () => {
          setWsConnected(false);
          if (pingTimerRef.current) window.clearInterval(pingTimerRef.current);
          if (!cancelled) {
            attempt += 1;
            const delay = Math.min(10000, 1500 * attempt);
            reconnectTimerRef.current = window.setTimeout(connect, delay);
          }
        };

        ws.onerror = () => {
          ws.close();
        };
      } catch {
        setWsConnected(false);
      }
    };

    connect();
    syncOrderStatuses();
    // Resilient 4s fallback sync for mobile background/carrier NAT drops
    const poll = window.setInterval(syncOrderStatuses, 4000);

    return () => {
      cancelled = true;
      if (reconnectTimerRef.current) window.clearTimeout(reconnectTimerRef.current);
      if (pingTimerRef.current) window.clearInterval(pingTimerRef.current);
      window.clearInterval(poll);
      wsRef.current?.close();
    };
  }, [user?.id, token, fireNotification, syncOrderStatuses]);

  const urlBase64ToUint8Array = (base64String: string) => {
    const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
    const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
    const rawData = window.atob(base64);
    return Uint8Array.from([...rawData].map((char) => char.charCodeAt(0)));
  };

  const subscribeBackgroundWebPush = useCallback(async () => {
    if (!user || !("serviceWorker" in navigator) || !("PushManager" in window)) return;
    try {
      const vapid = await apiFetch<{ configured: boolean; public_key: string | null }>(
        "/api/push/vapid-public-key",
      );
      if (!vapid.configured || !vapid.public_key) return;
      const reg = await navigator.serviceWorker.ready;
      let sub = await reg.pushManager.getSubscription();
      if (!sub) {
        sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(vapid.public_key),
        });
      }
      const json = sub.toJSON();
      if (json.endpoint && json.keys?.p256dh && json.keys?.auth) {
        await apiFetch("/api/push/subscribe", {
          method: "POST",
          body: JSON.stringify({
            endpoint: json.endpoint,
            keys: { p256dh: json.keys.p256dh, auth: json.keys.auth },
          }),
        });
      }
    } catch {
      // ignore if user declined or browser unsupported
    }
  }, [user]);

  useEffect(() => {
    if (user && browserPermission === "granted") {
      subscribeBackgroundWebPush();
    }
  }, [user, browserPermission, subscribeBackgroundWebPush]);

  const requestBrowserPermission = async () => {
    if (typeof window === "undefined" || !("Notification" in window)) {
      setBrowserPermission("unsupported");
      return;
    }
    const perm = await Notification.requestPermission();
    setBrowserPermission(perm);
    if (perm === "granted") {
      await subscribeBackgroundWebPush();
    }
  };

  const markAllRead = () => {
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
  };

  const unreadCount = notifications.filter((n) => !n.read).length;

  return (
    <OrderNotificationContext.Provider
      value={{
        notifications,
        unreadCount,
        wsConnected,
        latestOrderEvent,
        browserPermission,
        requestBrowserPermission,
        markAllRead,
        watchOrdersNow: syncOrderStatuses,
      }}
    >
      {children}

      {/* Global Swiggy-Style Live Status Banner Toast */}
      {banner &&
        (() => {
          const meta = statusMeta(banner.status);
          const Icon = meta.Icon;
          return (
            <div className="fixed top-4 inset-x-3 sm:left-auto sm:right-5 sm:w-96 z-[110]">
              <div className="bg-white rounded-2xl shadow-2xl border border-gray-200 overflow-hidden flex items-start gap-3 p-3.5">
                <div
                  className={`w-10 h-10 rounded-xl ${meta.color} text-white flex items-center justify-center shrink-0`}
                >
                  <Icon className="w-5 h-5" />
                </div>
                <div
                  className="flex-1 min-w-0 cursor-pointer"
                  onClick={() => {
                    setBanner(null);
                    navigate("/orders");
                  }}
                >
                  <div className="font-extrabold text-sm text-[#02060C] flex items-center gap-1.5">
                    <Bell className="w-3.5 h-3.5 text-[#FC8019]" />
                    <span>{meta.title}</span>
                  </div>
                  <div className="text-xs font-bold text-[#FC8019] truncate">
                    {banner.restaurant_name} • {banner.order_id}
                  </div>
                  <div className="text-xs text-gray-600 line-clamp-2 mt-0.5">{banner.message}</div>
                  <div className="text-[11px] font-extrabold text-[#1BA672] mt-1">
                    Tap to track live →
                  </div>
                </div>
                <button
                  onClick={() => setBanner(null)}
                  className="p-1 text-gray-400 hover:text-gray-700"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
          );
        })()}
    </OrderNotificationContext.Provider>
  );
};

export function useOrderNotifications() {
  const ctx = useContext(OrderNotificationContext);
  if (!ctx) throw new Error("useOrderNotifications must be used inside OrderNotificationProvider");
  return ctx;
}
