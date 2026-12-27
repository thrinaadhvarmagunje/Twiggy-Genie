import React, { useEffect, useState } from "react";
import {
  Bike,
  CheckCircle2,
  ChefHat,
  Clock,
  Phone,
  Receipt,
  RotateCcw,
  Star,
  XCircle,
} from "lucide-react";
import { useCart } from "../context/CartContext";
import { useOrderNotifications } from "../context/OrderNotificationContext";
import { apiFetch } from "../lib/api";
import type { Order, OrderReview } from "../lib/types";
import { LiveRiderMap } from "./LiveRiderMap";
import { OrderReceiptModal } from "./OrderReceiptModal";

const STAGES = [
  { key: "PLACED", label: "Placed", icon: Clock },
  { key: "ACCEPTED", label: "Accepted", icon: CheckCircle2 },
  { key: "PREPARING", label: "Preparing", icon: ChefHat },
  { key: "OUT_FOR_DELIVERY", label: "On the way", icon: Bike },
  { key: "DELIVERED", label: "Delivered", icon: CheckCircle2 },
];

const REVIEW_TAGS = ["Tasty", "Fast Delivery", "Well Packed", "Fresh", "Value for Money"];

interface Props {
  initialOrder: Order;
  compact?: boolean;
  onUpdated?: (order: Order) => void;
}

export const OrderTrackingCard: React.FC<Props> = ({ initialOrder, compact, onUpdated }) => {
  const [order, setOrder] = useState<Order>(initialOrder);
  const [busy, setBusy] = useState(false);
  const [receiptOpen, setReceiptOpen] = useState(false);
  const [rating, setRating] = useState(0);
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [comment, setComment] = useState("");
  const [reviewBusy, setReviewBusy] = useState(false);
  const { latestOrderEvent } = useOrderNotifications();
  const { refreshCart, setCartOpen, showToast } = useCart();

  useEffect(() => {
    setOrder(initialOrder);
  }, [initialOrder.order_id, initialOrder.status]);

  // Apply real-time WebSocket / Redis Pub/Sub status updates INSTANTLY without page refresh!
  useEffect(() => {
    if (!latestOrderEvent || latestOrderEvent.order_id !== order.order_id) return;
    if (latestOrderEvent.status === order.status) return;
    setOrder((prev) => {
      const updated: Order = {
        ...prev,
        status: latestOrderEvent.status as Order["status"],
        eta_minutes:
          latestOrderEvent.eta_minutes !== undefined
            ? latestOrderEvent.eta_minutes
            : prev.eta_minutes,
        rider_name:
          latestOrderEvent.status === "PLACED" || latestOrderEvent.status === "CANCELLED"
            ? null
            : latestOrderEvent.rider_name ?? prev.rider_name,
        rider_phone:
          latestOrderEvent.status === "PLACED" || latestOrderEvent.status === "CANCELLED"
            ? null
            : latestOrderEvent.rider_phone ?? prev.rider_phone,
        events: [
          ...prev.events,
          {
            status: latestOrderEvent.status,
            message: latestOrderEvent.message,
            created_at: latestOrderEvent.created_at,
          },
        ],
      };
      onUpdated?.(updated);
      return updated;
    });
  }, [latestOrderEvent]);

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
      showToast(err instanceof Error ? err.message : "Could not cancel order", "error");
    } finally {
      setBusy(false);
    }
  };

  const handleReorder = async () => {
    setBusy(true);
    try {
      const res = await apiFetch<{ added: string[]; skipped: string[] }>(
        `/api/orders/${order.order_id}/reorder`,
        { method: "POST" },
      );
      await refreshCart();
      setCartOpen(true);
      showToast(
        res.skipped.length > 0
          ? `Added ${res.added.length} item(s). Skipped ${res.skipped.length} unsafe/unavailable.`
          : `Reordered ${res.added.length} item(s) to cart!`,
        res.skipped.length > 0 ? "warn" : "ok",
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not reorder", "error");
    } finally {
      setBusy(false);
    }
  };

  const handleSubmitReview = async () => {
    if (rating < 1) return;
    setReviewBusy(true);
    try {
      const rev = await apiFetch<OrderReview>(`/api/orders/${order.order_id}/review`, {
        method: "POST",
        body: JSON.stringify({ rating, tags: selectedTags, comment }),
      });
      const updated = { ...order, review: rev };
      setOrder(updated);
      onUpdated?.(updated);
      showToast("Thanks for rating your order! ⭐", "ok");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not submit review", "error");
    } finally {
      setReviewBusy(false);
    }
  };

  const currentIdx = STAGES.findIndex((s) => s.key === order.status);
  const canCancel = order.status === "PLACED" || order.status === "ACCEPTED";
  const isActive = order.status !== "DELIVERED" && order.status !== "CANCELLED";
  const hasRestCoords =
    order.restaurant_lat != null &&
    order.restaurant_lng != null &&
    Number.isFinite(Number(order.restaurant_lat)) &&
    Number.isFinite(Number(order.restaurant_lng));
  const showMap = !compact && isActive && hasRestCoords;
  const mapUserLat =
    order.user_lat != null && Number.isFinite(Number(order.user_lat))
      ? Number(order.user_lat)
      : Number(order.restaurant_lat ?? 17.385) + 0.014;
  const mapUserLng =
    order.user_lng != null && Number.isFinite(Number(order.user_lng))
      ? Number(order.user_lng)
      : Number(order.restaurant_lng ?? 78.486) + 0.016;

  return (
    <div className="bg-white rounded-2xl border border-gray-200 shadow-card overflow-hidden">
      <div className="px-4 py-3 bg-gradient-to-r from-[#02060C] to-[#1F2937] text-white flex items-center justify-between gap-2">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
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
            {order.restaurant_name} • ₹{order.total}
            {order.discount && order.discount > 0 ? ` (Saved ₹${order.discount})` : ""} •{" "}
            {order.payment_method} ({order.payment_status})
          </p>
        </div>
        {isActive && (
          <div className="text-right shrink-0">
            <div className="text-lg font-extrabold text-[#FC8019] leading-none">
              {order.eta_minutes}m
            </div>
            <div className="text-[10px] text-gray-400">ETA</div>
          </div>
        )}
      </div>

      <div className="p-4">
        {order.status === "CANCELLED" ? (
          <div className="flex items-center gap-2 p-3 rounded-xl bg-red-50 text-red-700 text-sm font-semibold mb-3">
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

        {/* Feature #1: Free-Tier Live Rider Map (Leaflet + CartoDB Voyager / OSM) */}
        {showMap && (
          <LiveRiderMap
            restaurantName={order.restaurant_name}
            restaurantLat={Number(order.restaurant_lat)}
            restaurantLng={Number(order.restaurant_lng)}
            userLat={mapUserLat}
            userLng={mapUserLng}
            status={order.status as "PLACED" | "ACCEPTED" | "PREPARING" | "OUT_FOR_DELIVERY"}
            riderName={order.rider_name}
          />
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
            {Boolean(order.discount && order.discount > 0) && (
              <div className="flex justify-between text-[#1BA672] font-bold">
                <span>Coupon ({order.coupon_code})</span>
                <span>− ₹{order.discount}</span>
              </div>
            )}
            <div className="pt-1.5 mt-1.5 border-t border-gray-200 flex justify-between font-bold text-[#02060C]">
              <span className="truncate pr-2">Deliver to: {order.delivery_address}</span>
              <span className="shrink-0">₹{order.total}</span>
            </div>
          </div>
        )}

        {/* Rider / Action Row */}
        <div className="mt-3 flex items-center justify-between gap-2 flex-wrap">
          {isActive ? (
            order.status === "PLACED" || !order.rider_name ? (
              <div className="flex items-center gap-2 text-xs text-amber-700 bg-amber-50 border border-amber-200 px-3 py-1.5 rounded-xl font-semibold">
                <Clock className="w-3.5 h-3.5 shrink-0" />
                <span>Waiting for restaurant to accept — rider assigned once accepted</span>
              </div>
            ) : (
              <div className="flex items-center gap-2 text-xs text-gray-600 flex-wrap">
                <span className="font-bold text-[#02060C]">Rider:</span> {order.rider_name}
                {order.rider_phone && (
                  <a
                    href={`tel:${order.rider_phone}`}
                    className="inline-flex items-center gap-1 text-[#1BA672] font-semibold hover:underline"
                  >
                    <Phone className="w-3 h-3" /> {order.rider_phone}
                  </a>
                )}
              </div>
            )
          ) : (
            <div className="text-xs font-semibold text-gray-500">
              {order.status === "DELIVERED" ? "Delivered cleanly" : "Cancelled"}
            </div>
          )}

          {/* Feature #5: Cancel / Reorder / Receipt buttons */}
          <div className="flex items-center gap-2">
            {canCancel && (
              <button
                onClick={handleCancel}
                disabled={busy}
                className="px-3 py-1.5 rounded-lg bg-red-50 text-red-600 text-xs font-bold hover:bg-red-100 transition"
              >
                Cancel Order
              </button>
            )}
            {!compact && (
              <button
                onClick={() => setReceiptOpen(true)}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-gray-100 text-gray-700 text-xs font-bold hover:bg-gray-200 transition"
              >
                <Receipt className="w-3.5 h-3.5" /> Receipt
              </button>
            )}
            {!isActive && (
              <button
                onClick={handleReorder}
                disabled={busy}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#FC8019] text-white text-xs font-extrabold hover:bg-[#E06600] transition disabled:opacity-60"
              >
                <RotateCcw className="w-3.5 h-3.5" /> Reorder
              </button>
            )}
          </div>
        </div>

        {/* Feature #3: Post-delivery Order Ratings & Reviews */}
        {!compact && order.status === "DELIVERED" && (
          <div className="mt-3 pt-3 border-t border-gray-100">
            {order.review ? (
              <div className="p-3 rounded-xl bg-emerald-50/70 border border-emerald-100 text-xs space-y-1">
                <div className="flex items-center gap-1.5 font-extrabold text-[#1BA672]">
                  <span>Your Rating:</span>
                  <span className="inline-flex items-center gap-0.5">
                    {Array.from({ length: order.review.rating }).map((_, i) => (
                      <Star key={i} className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
                    ))}
                  </span>
                </div>
                {order.review.tags.length > 0 && (
                  <div className="flex gap-1.5 flex-wrap">
                    {order.review.tags.map((t) => (
                      <span
                        key={t}
                        className="px-2 py-0.5 rounded-full bg-white text-[10px] font-bold text-gray-600 border border-emerald-100"
                      >
                        {t}
                      </span>
                    ))}
                  </div>
                )}
                {order.review.comment && (
                  <p className="text-gray-600 italic">&ldquo;{order.review.comment}&rdquo;</p>
                )}
              </div>
            ) : (
              <div className="p-3 rounded-xl bg-orange-50/50 border border-orange-100 space-y-2.5">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="text-xs font-extrabold text-[#02060C]">
                    Rate your order from {order.restaurant_name}
                  </span>
                  <div className="flex items-center gap-1">
                    {[1, 2, 3, 4, 5].map((n) => (
                      <button
                        type="button"
                        key={n}
                        onClick={() => setRating(n)}
                        className="p-0.5 transition hover:scale-110"
                      >
                        <Star
                          className={`w-5 h-5 ${
                            n <= rating
                              ? "fill-amber-400 text-amber-400"
                              : "text-gray-300"
                          }`}
                        />
                      </button>
                    ))}
                  </div>
                </div>
                {rating > 0 && (
                  <>
                    <div className="flex gap-1.5 flex-wrap">
                      {REVIEW_TAGS.map((tag) => {
                        const active = selectedTags.includes(tag);
                        return (
                          <button
                            type="button"
                            key={tag}
                            onClick={() =>
                              setSelectedTags((prev) =>
                                active ? prev.filter((x) => x !== tag) : [...prev, tag],
                              )
                            }
                            className={`px-2.5 py-1 rounded-full text-[10px] font-bold border transition ${
                              active
                                ? "bg-[#02060C] text-white border-[#02060C]"
                                : "bg-white text-gray-600 border-gray-200"
                            }`}
                          >
                            {tag}
                          </button>
                        );
                      })}
                    </div>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={comment}
                        onChange={(e) => setComment(e.target.value)}
                        placeholder="Quick feedback (optional)..."
                        className="flex-1 min-w-0 px-3 py-1.5 rounded-lg bg-white border border-gray-200 text-xs focus:border-[#FC8019] focus:outline-none"
                      />
                      <button
                        type="button"
                        disabled={reviewBusy}
                        onClick={handleSubmitReview}
                        className="px-4 py-1.5 rounded-lg bg-[#1BA672] hover:bg-[#158A5E] text-white text-xs font-extrabold disabled:opacity-50 shrink-0"
                      >
                        {reviewBusy ? "Saving..." : "Submit"}
                      </button>
                    </div>
                  </>
                )}
              </div>
            )}
          </div>
        )}

        {order.events.length > 0 && !compact && (
          <div className="mt-3 pt-2 border-t border-gray-100 text-[11px] text-gray-500">
            Latest update:{" "}
            <strong className="text-gray-700">
              {order.events[order.events.length - 1].message}
            </strong>
          </div>
        )}
      </div>

      {receiptOpen && (
        <OrderReceiptModal order={order} onClose={() => setReceiptOpen(false)} />
      )}
    </div>
  );
};
