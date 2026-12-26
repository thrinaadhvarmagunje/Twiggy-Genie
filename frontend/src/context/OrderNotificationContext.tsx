import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Bell, CheckCircle2, ChefHat, Bike, Clock, X, XCircle } from "lucide-react";
import { apiFetch, getOrderSseUrl } from "../lib/api";
import type { Order } from "../lib/types";
import { useAuth } from "./AuthContext";

export interface LiveNotification {
  id: string;
  order_id: string;
  restaurant_name: string;
  status: string;
  message: string;
  created_at: string;
  read: boolean;
}

interface OrderNotificationContextValue {
  notifications: LiveNotification[];
  unreadCount: number;
  browserPermission: NotificationPermission | "unsupported";
  requestBrowserPermission: () => Promise<void>;
  markAllRead: () => void;
  watchOrdersNow: () => void;
}

const OrderNotificationContext = createContext<OrderNotificationContextValue | null>(null);

function playChime() {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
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
  const { user } = useAuth();
  const navigate = useNavigate();

  const [notifications, setNotifications] = useState<LiveNotification[]>([]);
  const [banner, setBanner] = useState<LiveNotification | null>(null);
  const [browserPermission, setBrowserPermission] = useState<NotificationPermission | "unsupported">(
    typeof window !== "undefined" && "Notification" in window
      ? Notification.permission
      : "unsupported",
  );

  const streamsRef = useRef<Map<string, EventSource>>(new Map());
  const seenKeysRef = useRef<Set<string>>(new Set());

  const fireNotification = useCallback((notif: LiveNotification) => {
    const dedupeKey = `${notif.order_id}:${notif.status}:${notif.created_at}`;
    if (seenKeysRef.current.has(dedupeKey)) return;
    seenKeysRef.current.add(dedupeKey);

    setNotifications((prev) => [notif, ...prev].slice(0, 20));
    setBanner(notif);
    playChime();

    // Native Browser / Mobile Push Notification when allowed
    if (typeof window !== "undefined" && "Notification" in window && Notification.permission === "granted") {
      try {
        const meta = statusMeta(notif.status);
        const n = new Notification(`${meta.title} (${notif.order_id})`, {
          body: `${notif.restaurant_name}: ${notif.message}`,
          icon: "/icon.svg",
          tag: `${notif.order_id}-${notif.status}`,
        });
        n.onclick = () => {
          window.focus();
          navigate("/orders");
          n.close();
        };
      } catch {
        // ignore mobile browsers requiring SW for Notification constructor
      }
    }

    setTimeout(() => {
      setBanner((prev) => (prev?.id === notif.id ? null : prev));
    }, 6000);
  }, [navigate]);

  const attachStreamsForActiveOrders = useCallback(async () => {
    if (!user) {
      streamsRef.current.forEach((es) => es.close());
      streamsRef.current.clear();
      return;
    }
    try {
      const res = await apiFetch<{ orders: Order[] }>("/api/orders");
      const active = res.orders.filter(
        (o) => !["DELIVERED", "CANCELLED"].includes(o.status),
      );
      const activeIds = new Set(active.map((o) => o.order_id));

      // Close finished order streams
      streamsRef.current.forEach((es, oid) => {
        if (!activeIds.has(oid)) {
          es.close();
          streamsRef.current.delete(oid);
        }
      });

      // Subscribe to any new active orders
      for (const ord of active) {
        if (streamsRef.current.has(ord.order_id)) continue;
        const es = new EventSource(getOrderSseUrl(ord.order_id));
        es.addEventListener("status", (ev) => {
          try {
            const data = JSON.parse((ev as MessageEvent).data);
            fireNotification({
              id: `notif_${ord.order_id}_${Date.now()}`,
              order_id: ord.order_id,
              restaurant_name: ord.restaurant_name,
              status: data.status,
              message: data.message,
              created_at: data.created_at || new Date().toISOString(),
              read: false,
            });
            if (["DELIVERED", "CANCELLED"].includes(data.status)) {
              es.close();
              streamsRef.current.delete(ord.order_id);
            }
          } catch {
            // ignore malformed event
          }
        });
        es.onerror = () => {
          es.close();
          streamsRef.current.delete(ord.order_id);
        };
        streamsRef.current.set(ord.order_id, es);
      }
    } catch {
      // ignore transient network errors
    }
  }, [user, fireNotification]);

  useEffect(() => {
    attachStreamsForActiveOrders();
    const interval = setInterval(attachStreamsForActiveOrders, 8000);
    return () => {
      clearInterval(interval);
      streamsRef.current.forEach((es) => es.close());
      streamsRef.current.clear();
    };
  }, [attachStreamsForActiveOrders]);

  const requestBrowserPermission = async () => {
    if (typeof window === "undefined" || !("Notification" in window)) {
      setBrowserPermission("unsupported");
      return;
    }
    const perm = await Notification.requestPermission();
    setBrowserPermission(perm);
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
        browserPermission,
        requestBrowserPermission,
        markAllRead,
        watchOrdersNow: attachStreamsForActiveOrders,
      }}
    >
      {children}

      {/* Global Swiggy-Style Live Status Banner Toast */}
      {banner && (() => {
        const meta = statusMeta(banner.status);
        const Icon = meta.Icon;
        return (
          <div className="fixed top-4 inset-x-4 sm:left-auto sm:right-5 sm:w-96 z-[110] animate-bounce-once">
            <div className="bg-white rounded-2xl shadow-2xl border border-gray-200 overflow-hidden flex items-start gap-3 p-3.5">
              <div className={`w-10 h-10 rounded-xl ${meta.color} text-white flex items-center justify-center shrink-0`}>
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
                <div className="text-xs text-gray-600 line-clamp-2 mt-0.5">
                  {banner.message}
                </div>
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
