import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  AlertTriangle,
  Banknote,
  CheckCircle2,
  CreditCard,
  Loader2,
  MapPin,
  ShieldCheck,
  Smartphone,
  Tag,
  X,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { useCart } from "../context/CartContext";
import { useOrderNotifications } from "../context/OrderNotificationContext";
import { apiFetch } from "../lib/api";
import type { CouponInfo, Order, OrderPreview, UserAddress } from "../lib/types";

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => {
      open: () => void;
    };
  }
}

export const CheckoutModal: React.FC = () => {
  const { user } = useAuth();
  const { cart, checkoutOpen, setCheckoutOpen, refreshCart, showToast } = useCart();
  const { watchOrdersNow } = useOrderNotifications();
  const navigate = useNavigate();

  const [paymentMethod, setPaymentMethod] = useState<"UPI" | "CARD" | "COD">("UPI");
  const [upiId, setUpiId] = useState("vaishnavi@okicici");
  const [upiApp, setUpiApp] = useState<"GPay" | "PhonePe" | "Paytm" | "UPI ID">("GPay");
  const [address, setAddress] = useState(user?.address_text || "");
  const [preview, setPreview] = useState<OrderPreview | null>(null);
  const [confirmHighValue, setConfirmHighValue] = useState(false);
  const [busy, setBusy] = useState(false);
  const [rzpMode, setRzpMode] = useState<"live" | "sandbox">("sandbox");
  const [error, setError] = useState<string | null>(null);
  const [coupons, setCoupons] = useState<CouponInfo[]>([]);
  const [savedAddresses, setSavedAddresses] = useState<UserAddress[]>([]);
  const [couponInput, setCouponInput] = useState("");
  const [appliedCoupon, setAppliedCoupon] = useState<string | null>(null);
  const [couponBusy, setCouponBusy] = useState(false);

  useEffect(() => {
    if (!checkoutOpen) return;
    setAddress(user?.address_text || "");
    setConfirmHighValue(false);
    setError(null);
    setPreview(null);
    setAppliedCoupon(null);
    setCouponInput("");

    const loadPreviewAndRzp = async () => {
      try {
        const [p, rzp, cRes, aRes] = await Promise.all([
          apiFetch<OrderPreview>("/api/orders/preview", {
            method: "POST",
            body: JSON.stringify({ payment_method: paymentMethod }),
          }),
          apiFetch<{ mode: "live" | "sandbox" }>("/api/payments/razorpay/status"),
          apiFetch<{ coupons: CouponInfo[] }>("/api/coupons"),
          apiFetch<{ addresses: UserAddress[] }>("/api/addresses").catch(() => ({
            addresses: [] as UserAddress[],
          })),
        ]);
        setPreview(p);
        setRzpMode(rzp.mode);
        setCoupons(cRes.coupons || []);
        const addrs = aRes.addresses || [];
        setSavedAddresses(addrs);
        const def = addrs.find((a) => a.is_default);
        if (def) setAddress(def.address_text);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Unable to preview order");
      }
    };
    loadPreviewAndRzp();
  }, [checkoutOpen]);

  if (!checkoutOpen || !cart) return null;

  const refreshPreview = async (codeOverride?: string | null, addressOverride?: string) => {
    setError(null);
    setCouponBusy(true);
    try {
      const codeToUse = codeOverride !== undefined ? codeOverride : appliedCoupon;
      const addrToUse = addressOverride !== undefined ? addressOverride : address;
      const p = await apiFetch<OrderPreview>("/api/orders/preview", {
        method: "POST",
        body: JSON.stringify({
          delivery_address: addrToUse,
          payment_method: paymentMethod,
          coupon_code: codeToUse || undefined,
        }),
      });
      setPreview(p);
      setAppliedCoupon(p.coupon_code || null);
      if (codeOverride && p.coupon_code) {
        showToast(`Coupon ${p.coupon_code} applied! Saved ₹${p.discount || 0}`, "ok");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to refresh preview");
    } finally {
      setCouponBusy(false);
    }
  };

  const handlePayAndPlace = async () => {
    if (!preview) {
      await refreshPreview();
      return;
    }
    if (preview.requires_high_value_confirm && !confirmHighValue) {
      setError("Please check the confirmation box because this order exceeds ₹2,000.");
      return;
    }
    setBusy(true);
    setError(null);

    try {
      let rzpOrderId: string | undefined;
      let rzpPaymentId: string | undefined;

      if (paymentMethod === "UPI" || paymentMethod === "CARD") {
        // 1. Create Razorpay Order on backend
        const rzpOrder = await apiFetch<{
          razorpay_order_id: string;
          key_id: string;
          amount: number;
          amount_inr: number;
          currency: string;
          mode: "live" | "sandbox";
          prefill: { name: string; email: string };
        }>("/api/payments/razorpay/create-order", {
          method: "POST",
          body: JSON.stringify({
            confirmation_id: preview.confirmation_id,
            method: paymentMethod,
          }),
        });

        rzpOrderId = rzpOrder.razorpay_order_id;

        if (rzpOrder.mode === "live" && window.Razorpay) {
          // Real Razorpay Checkout.js modal!
          const proof = await new Promise<{
            razorpay_payment_id: string;
            razorpay_signature: string;
          }>((resolve, reject) => {
            const rzp = new window.Razorpay!({
              key: rzpOrder.key_id,
              amount: rzpOrder.amount,
              currency: rzpOrder.currency,
              name: "Twiggy Genie",
              description: `Food Order from ${preview.restaurant_name}`,
              order_id: rzpOrder.razorpay_order_id,
              prefill: rzpOrder.prefill,
              theme: { color: "#FC8019" },
              handler: (resp: {
                razorpay_payment_id: string;
                razorpay_signature: string;
              }) => resolve(resp),
              modal: { ondismiss: () => reject(new Error("Payment cancelled")) },
            });
            rzp.open();
          });

          await apiFetch("/api/payments/razorpay/verify", {
            method: "POST",
            body: JSON.stringify({
              razorpay_order_id: rzpOrder.razorpay_order_id,
              razorpay_payment_id: proof.razorpay_payment_id,
              razorpay_signature: proof.razorpay_signature,
              upi_id: upiId,
            }),
          });
          rzpPaymentId = proof.razorpay_payment_id;
        } else {
          // Sandbox mode: real HMAC-SHA256 verification server-side!
          const sim = await apiFetch<{
            razorpay_payment_id: string;
            verified: boolean;
          }>("/api/payments/razorpay/simulate-pay", {
            method: "POST",
            body: JSON.stringify({
              razorpay_order_id: rzpOrder.razorpay_order_id,
              upi_id: upiId,
              app: upiApp,
            }),
          });
          if (!sim.verified) {
            throw new Error("Razorpay signature verification failed.");
          }
          rzpPaymentId = sim.razorpay_payment_id;
        }
      }

      // 2. Place order strictly using preview confirmation_id
      const order = await apiFetch<Order>("/api/orders/place", {
        method: "POST",
        body: JSON.stringify({
          confirmation_id: preview.confirmation_id,
          confirm_high_value: confirmHighValue,
          payment_method: paymentMethod,
          razorpay_order_id: rzpOrderId,
          razorpay_payment_id: rzpPaymentId,
        }),
      });

      await refreshCart();
      watchOrdersNow();
      setCheckoutOpen(false);
      showToast(`🎉 Order ${order.order_id} placed! Tracking live...`, "ok");
      navigate("/orders");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Payment or order placement failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4">
      <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" onClick={() => setCheckoutOpen(false)} />

      <div className="relative bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl w-full max-w-lg max-h-[92dvh] overflow-y-auto z-10 pb-safe">
        {/* Header */}
        <div className="sticky top-0 bg-white px-6 py-4 border-b border-gray-100 flex items-center justify-between z-10">
          <div>
            <h2 className="font-extrabold text-xl text-[#02060C]">Secure Checkout</h2>
            <p className="text-xs text-gray-500">
              Confirmation ID verified in code • Powered by Razorpay UPI
            </p>
          </div>
          <button onClick={() => setCheckoutOpen(false)} className="p-2 rounded-xl hover:bg-gray-100">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          {/* Delivery Address */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <label className="text-xs font-bold uppercase text-gray-500 flex items-center gap-1.5">
                <MapPin className="w-3.5 h-3.5 text-[#FC8019]" /> Delivery Address
              </label>
              <button
                type="button"
                onClick={() => {
                  setCheckoutOpen(false);
                  navigate("/account?tab=addresses");
                }}
                className="text-[11px] font-bold text-[#FC8019] hover:underline"
              >
                + Add / Manage
              </button>
            </div>

            {savedAddresses.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {savedAddresses.map((addr) => {
                  const selected = address.trim() === addr.address_text.trim();
                  const icon =
                    addr.label === "Home" ? "🏠" : addr.label === "Work" ? "💼" : "📍";
                  return (
                    <button
                      type="button"
                      key={addr.id}
                      onClick={() => {
                        setAddress(addr.address_text);
                        refreshPreview(appliedCoupon, addr.address_text);
                      }}
                      className={`p-2.5 rounded-xl border-2 text-left transition ${
                        selected
                          ? "border-[#FC8019] bg-orange-50/70"
                          : "border-gray-200 hover:border-gray-300 bg-white"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-xs font-extrabold text-[#02060C]">
                          {icon} {addr.label}
                        </span>
                        {selected && (
                          <CheckCircle2 className="w-3.5 h-3.5 text-[#FC8019] shrink-0" />
                        )}
                      </div>
                      <div className="text-[11px] text-gray-600 line-clamp-1 mt-0.5">
                        {addr.address_text}
                      </div>
                      <div className="text-[10px] text-gray-400 mt-0.5">
                        {addr.city}
                        {addr.phone ? ` • ${addr.phone}` : ""}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}

            <div className="flex gap-2">
              <input
                type="text"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="Or enter a custom delivery address..."
                className="flex-1 px-3.5 py-2.5 rounded-xl border border-gray-200 text-sm font-medium focus:border-[#FC8019] focus:outline-none"
              />
              <button
                onClick={() => refreshPreview()}
                className="px-3 py-2 rounded-xl bg-gray-100 hover:bg-gray-200 text-xs font-bold text-gray-700"
              >
                Update
              </button>
            </div>
          </div>

          {/* Preview Summary */}
          {preview && (
            <div className="rounded-2xl bg-gray-50 border border-gray-200 p-4 space-y-2">
              <div className="flex items-center justify-between text-xs font-bold text-gray-500">
                <span>{preview.restaurant_name} • ETA ~{preview.eta_minutes} min</span>
                <span className="font-mono bg-white px-2 py-0.5 rounded border text-[10px]">
                  {preview.confirmation_id.slice(0, 14)}…
                </span>
              </div>
              <div className="flex justify-between items-baseline pt-1">
                <span className="text-sm font-semibold text-gray-700">
                  {preview.items.reduce((a, b) => a + b.quantity, 0)} item(s) incl. GST & delivery
                </span>
                <span className="text-2xl font-extrabold text-[#02060C]">₹{preview.total}</span>
              </div>
              {preview.warnings.map((w, i) => (
                <div key={i} className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-2 flex items-start gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-600" />
                  <span>{w}</span>
                </div>
              ))}
            </div>
          )}

          {/* Payment Method Picker */}
          <div>
            <div className="flex items-center justify-between mb-2.5">
              <span className="text-xs font-bold uppercase text-gray-500">Payment Method</span>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-50 text-blue-700 border border-blue-200">
                Razorpay {rzpMode === "live" ? "Live Test Mode" : "Sandbox Ready"}
              </span>
            </div>

            <div className="grid grid-cols-3 gap-2.5">
              {(
                [
                  { id: "UPI", label: "Razorpay UPI", icon: Smartphone, sub: "GPay / PhonePe" },
                  { id: "CARD", label: "Card", icon: CreditCard, sub: "Debit / Credit" },
                  { id: "COD", label: "Cash", icon: Banknote, sub: "On Delivery" },
                ] as const
              ).map((m) => {
                const Icon = m.icon;
                const active = paymentMethod === m.id;
                return (
                  <button
                    key={m.id}
                    onClick={() => setPaymentMethod(m.id)}
                    className={`p-3 rounded-2xl border-2 text-left transition ${
                      active
                        ? "border-[#FC8019] bg-orange-50"
                        : "border-gray-200 hover:border-gray-300"
                    }`}
                  >
                    <Icon className={`w-5 h-5 mb-1 ${active ? "text-[#FC8019]" : "text-gray-500"}`} />
                    <div className="font-bold text-xs text-[#02060C]">{m.label}</div>
                    <div className="text-[10px] text-gray-500">{m.sub}</div>
                  </button>
                );
              })}
            </div>

            {/* UPI App Picker */}
            {paymentMethod === "UPI" && (
              <div className="mt-3 p-4 rounded-2xl bg-gradient-to-br from-blue-50 to-indigo-50/60 border border-blue-100 space-y-3">
                <div className="flex items-center gap-2 text-xs font-extrabold text-blue-900">
                  <ShieldCheck className="w-4 h-4 text-blue-600" />
                  <span>Instant UPI Payment via Razorpay Gateway</span>
                </div>
                <div className="flex gap-2 flex-wrap">
                  {(["GPay", "PhonePe", "Paytm", "UPI ID"] as const).map((app) => (
                    <button
                      key={app}
                      onClick={() => setUpiApp(app)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-bold transition ${
                        upiApp === app
                          ? "bg-blue-600 text-white shadow"
                          : "bg-white text-gray-700 border border-blue-200 hover:bg-blue-50"
                      }`}
                    >
                      {app}
                    </button>
                  ))}
                </div>
                <input
                  type="text"
                  value={upiId}
                  onChange={(e) => setUpiId(e.target.value)}
                  placeholder="yourname@okaxis / @ybl / @paytm"
                  className="w-full px-3 py-2 rounded-xl bg-white border border-blue-200 text-sm font-medium focus:border-blue-500 focus:outline-none"
                />
                {rzpMode === "sandbox" && (
                  <p className="text-[11px] text-blue-700">
                    ℹ️ Running in <strong>Razorpay Sandbox Simulation</strong> (HMAC-SHA256 verified server-side). Add <code>RAZORPAY_KEY_ID</code> & <code>RAZORPAY_KEY_SECRET</code> in <code>.env</code> for live Razorpay Checkout popup.
                  </p>
                )}
              </div>
            )}
          </div>

          {/* Smart Coupon & Promo Engine (#2) */}
          <div className="p-3.5 rounded-2xl bg-orange-50/50 border border-orange-200/70 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-[#02060C]">
                <Tag className="w-3.5 h-3.5 text-[#FC8019]" /> Apply Coupon
              </span>
              {appliedCoupon && (
                <button
                  type="button"
                  onClick={() => {
                    setCouponInput("");
                    refreshPreview(null);
                  }}
                  className="text-[11px] font-bold text-red-600 hover:underline"
                >
                  Remove {appliedCoupon}
                </button>
              )}
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                value={couponInput}
                onChange={(e) => setCouponInput(e.target.value.toUpperCase())}
                placeholder="Enter TWIGGY50, GENIE100, FREEDEL"
                className="flex-1 min-w-0 px-3 py-2 rounded-xl bg-white border border-gray-200 text-xs font-bold uppercase focus:border-[#FC8019] focus:outline-none"
              />
              <button
                type="button"
                disabled={couponBusy || !couponInput.trim()}
                onClick={() => refreshPreview(couponInput.trim())}
                className="px-4 py-2 rounded-xl bg-[#FC8019] hover:bg-[#E06600] text-white text-xs font-extrabold disabled:opacity-50 shrink-0"
              >
                {couponBusy ? "..." : "Apply"}
              </button>
            </div>
            {coupons.length > 0 && (
              <div className="flex gap-1.5 overflow-x-auto hide-scrollbar pb-0.5">
                {coupons.map((c) => (
                  <button
                    type="button"
                    key={c.code}
                    disabled={!c.eligible || couponBusy}
                    onClick={() => {
                      setCouponInput(c.code);
                      refreshPreview(c.code);
                    }}
                    className={`shrink-0 px-2.5 py-1.5 rounded-xl border text-left transition ${
                      appliedCoupon === c.code
                        ? "bg-[#1BA672] text-white border-[#1BA672]"
                        : c.eligible
                          ? "bg-white border-orange-200 hover:border-[#FC8019] text-[#02060C]"
                          : "bg-gray-100 border-gray-200 text-gray-400 cursor-not-allowed"
                    }`}
                  >
                    <div className="text-[10px] font-extrabold">{c.code}</div>
                    <div className="text-[9px] opacity-85">
                      {c.eligible ? `Save ₹${c.estimated_savings}` : `Min ₹${c.min_subtotal}`}
                    </div>
                  </button>
                ))}
              </div>
            )}
            {Boolean(preview?.discount && preview.discount > 0) && (
              <div className="text-xs font-extrabold text-[#1BA672]">
                🎉 Saved ₹{preview!.discount} with {preview!.coupon_code}!
              </div>
            )}
          </div>

          {/* High-Value (>₹2,000) Mandatory Double Confirmation */}
          {preview?.requires_high_value_confirm && (
            <label className="flex items-start gap-3 p-3.5 rounded-2xl bg-red-50 border-2 border-red-200 cursor-pointer">
              <input
                type="checkbox"
                checked={confirmHighValue}
                onChange={(e) => setConfirmHighValue(e.target.checked)}
                className="mt-0.5 w-4 h-4 accent-red-600"
              />
              <span className="text-xs font-bold text-red-900">
                High-value order confirmation: I explicitly confirm placing this order for{" "}
                <strong>₹{preview.total}</strong> (above ₹2,000 safety limit).
              </span>
            </label>
          )}

          {error && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs font-semibold text-red-700">
              {error}
            </div>
          )}

          <button
            onClick={handlePayAndPlace}
            disabled={busy || !preview}
            className="w-full py-3.5 rounded-2xl bg-gradient-to-r from-[#1BA672] to-[#158A5E] text-white font-extrabold text-sm flex items-center justify-center gap-2 hover:shadow-lg transition disabled:opacity-60"
          >
            {busy ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Verifying & Placing Order...</span>
              </>
            ) : (
              <>
                <CheckCircle2 className="w-4 h-4" />
                <span>
                  {paymentMethod === "COD"
                    ? `Place Order • ₹${preview?.total ?? cart.total} (COD)`
                    : `Pay ₹${preview?.total ?? cart.total} via Razorpay ${paymentMethod}`}
                </span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};
