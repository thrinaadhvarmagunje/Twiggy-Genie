import React, { useEffect, useState } from "react";
import {
  Bike,
  CheckCircle2,
  ChefHat,
  Clock,
  FastForward,
  Phone,
  XCircle,
} from "lucide-react";
import { apiFetch, getOrderSseUrl } from "../lib/api";
import type { Order } from "../lib/types";

const STAGES = [
  { key: "PLACED", label: "Placed", icon: Clock },
  { key: "ACCEPTED", label: "Accepted", icon: CheckCircle2 },
  { key: "PREPARING", label: "Preparing", icon: ChefHat },
  { key: "OUT_FOR_DELIVERY", label: "On the way", icon: Bike },
  { key: "DELIVERED", label: "Delivered", icon: CheckCircle2 },
];

interface Props {
  initialOrder: Order;
  compact?: boolean;
  onUpdated?: (order: Order) => void;
}

export const OrderTrackingCard: React.FC<Props> = ({ initialOrder, compact, onUpdated }) => {
  const [order, setOrder] = useState<Order>(initialOrder);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setOrder(initialOrder);
  }, [initialOrder.order_id]);

  // G3: Subscribe to real-time SSE updates for active orders
  useEffect(() => {
    if (order.status === "DELIVERED" || order.status === "CANCELLED") return;
    const sse = new EventSource(getOrderSseUrl(order.order_id));
    sse.addEventListener("status", (ev) => {
      try {
        const data = JSON.parse((ev as MessageEvent).data);
        setOrder((prev) => {
          const updated: Order = {
            ...prev,
            status: data.status,
            eta_minutes: data.eta_minutes ?? prev.eta_minutes,
            events: [
              ...prev.events,
              { status: data.status, message: data.message, created_at: data.created_at },
            ],
          };
          onUpdated?.(updated);
          return updated;
        });
      } catch {
        // ignore malformed event
      }
    });
    sse.onerror = () => {
      sse.close();
    };
    return () => sse.close();
  }, [order.order_id, order.status]);

  const handleCancel = async () => {
    setBusy(true);
    try {
      const updated = await apiFetch<Order>(`/api/orders/${order.order_id}/cancel`, {
        method: "POST",
        body: JSON.stringify({ reason: "Cancelled by user" }),
      });
      setOrder(updated);
      onUpdated?.(updated);
    } catch (err) {
      alert(err instanceof Error ? err.message : "Could not cancel order");
    } finally {
      setBusy(false);
    }
  };

  const handleAdvance = async () => {
    setBusy(true);
    try {
      const updated = await apiFetch<Order>(`/api/orders/${order.order_id}/advance`, {
        method: "POST",
      });
      setOrder(updated);
      onUpdated?.(updated);
    } finally {
      setBusy(false);
    }
  };

  const currentIdx = STAGES.findIndex((s) => s.key === order.status);
  const canCancel = order.status === "PLACED" || order.status === "ACCEPTED";
  const isActive = order.status !== "DELIVERED" && order.status !== "CANCELLED";

  return (
    <div className="bg-white rounded-2xl border border-gray-200 shadow-card overflow-hidden">
      <div className="px-4 py-3 bg-gradient-to-r from-[#02060C] to-[#1F2937] text-white flex items-center justify-between gap-2">
        <div>
          <div className="flex items-center gap-2">
            {isActive && <span className="w-2 h-2 rounded-full bg-[#1BA672] pulse-dot" />}
            <span className="font-extrabold text-sm">{order.order_id}</span>
            <span
              className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                order.status === "CANCELLED"
                  ? "bg-red-500/20 text-red-200"
                  : order.status === "DELIVERED"
                    ? "bg-emerald-500/20 text-emerald-200"
                    : "bg-[#FC8019]/20 text-orange-200"
              }`}
            >
              {order.status.replace(/_/g, " ")}
            </span>
          </div>
          <p className="text-xs text-gray-300 mt-0.5">
            {order.restaurant_name} • ₹{order.total} • {order.payment_method} ({order.payment_status})
          </p>
        </div>
        {isActive && (
          <div className="text-right">
            <div className="text-lg font-extrabold text-[#FC8019] leading-none">
              {order.eta_minutes}m
            </div>
            <div className="text-[10px] text-gray-400">ETA</div>
          </div>
        )}
      </div>

      <div className="p-4">
        {order.status === "CANCELLED" ? (
          <div className="flex items-center gap-2 p-3 rounded-xl bg-red-50 text-red-700 text-sm font-semibold">
            <XCircle className="w-5 h-5 shrink-0" />
            <div>
              <div>Order Cancelled</div>
              <div className="text-xs font-normal text-red-600">{order.cancel_reason}</div>
            </div>
          </div>
        ) : (
          <div className="flex items-center justify-between relative mb-4">
            <div className="absolute left-4 right-4 top-4 h-0.5 bg-gray-200 -z-0" />
            <div
              className="absolute left-4 top-4 h-0.5 bg-[#1BA672] transition-all duration-500 -z-0"
              style={{
                width: `${Math.max(0, (currentIdx / (STAGES.length - 1)) * 100)}%`,
                maxWidth: "calc(100% - 2rem)",
              }}
            />
            {STAGES.map((st, idx) => {
              const Icon = st.icon;
              const done = idx <= currentIdx;
              return (
                <div key={st.key} className="flex flex-col items-center z-10 bg-white px-1">
                  <div
                    className={`w-8 h-8 rounded-full flex items-center justify-center border-2 transition-all ${
                      done
                        ? "bg-[#1BA672] border-[#1BA672] text-white shadow"
                        : "bg-white border-gray-200 text-gray-400"
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                  </div>
                  <span
                    className={`text-[10px] font-bold mt-1.5 ${
                      done ? "text-[#02060C]" : "text-gray-400"
                    }`}
                  >
                    {st.label}
                  </span>
                </div>
              );
            })}
          </div>
        )}

        {!compact && (
          <div className="text-xs text-gray-600 bg-gray-50 rounded-xl p-3 space-y-1">
            {order.items.map((it) => (
              <div key={it.dish_id} className="flex justify-between">
                <span>
                  {it.quantity}× {it.dish_name}
                </span>
                <span className="font-semibold">₹{it.line_total}</span>
              </div>
            ))}
            <div className="pt-1.5 mt-1.5 border-t border-gray-200 flex justify-between font-bold text-[#02060C]">
              <span>Deliver to: {order.delivery_address}</span>
              <span>₹{order.total}</span>
            </div>
          </div>
        )}

        {isActive && (
          <div className="mt-3 flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2 text-xs text-gray-600">
              <span className="font-bold text-[#02060C]">Rider:</span> {order.rider_name}
              <span className="inline-flex items-center gap-1 text-[#1BA672] font-semibold">
                <Phone className="w-3 h-3" /> {order.rider_phone}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={handleAdvance}
                disabled={busy}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-orange-50 text-[#FC8019] text-xs font-bold hover:bg-orange-100 transition"
                title="Fast-forward simulator status for demo"
              >
                <FastForward className="w-3 h-3" /> Next Stage
              </button>
              {canCancel && (
                <button
                  onClick={handleCancel}
                  disabled={busy}
                  className="px-2.5 py-1.5 rounded-lg bg-red-50 text-red-600 text-xs font-bold hover:bg-red-100 transition"
                >
                  Cancel
                </button>
              )}
            </div>
          </div>
        )}

        {order.events.length > 0 && !compact && (
          <div className="mt-3 pt-2 border-t border-gray-100 text-[11px] text-gray-500">
            Latest update: <strong className="text-gray-700">{order.events[order.events.length - 1].message}</strong>
          </div>
        )}
      </div>
    </div>
  );
};
