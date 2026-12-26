import React from "react";
import { Link } from "react-router-dom";
import {
  AlertTriangle,
  ArrowRight,
  Clock,
  Minus,
  Plus,
  ShoppingBag,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { useCart } from "../context/CartContext";
import { VegMark } from "./DishRow";

export const CartDrawer: React.FC = () => {
  const { cart, cartOpen, setCartOpen, setCheckoutOpen, updateQuantity, clearCart } = useCart();

  if (!cartOpen) return null;

  const freeDeliveryRemaining = cart ? Math.max(0, 499 - cart.subtotal) : 499;

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div
        className="absolute inset-0 bg-black/40 backdrop-blur-[2px]"
        onClick={() => setCartOpen(false)}
      />

      <aside className="relative w-full max-w-md bg-white h-full shadow-2xl flex flex-col z-10">
        {/* Header */}
        <div className="px-5 py-4 border-b border-gray-100 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <ShoppingBag className="w-5 h-5 text-[#FC8019]" />
            <div>
              <h2 className="font-extrabold text-lg text-[#02060C] leading-none">Your Cart</h2>
              {cart?.restaurant_name && (
                <p className="text-xs text-gray-500 font-medium mt-0.5">{cart.restaurant_name}</p>
              )}
            </div>
          </div>
          <div className="flex items-center gap-2">
            {cart && cart.items.length > 0 && (
              <button
                onClick={clearCart}
                title="Clear cart"
                className="p-2 rounded-xl text-gray-400 hover:text-red-500 hover:bg-red-50 transition"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}
            <button
              onClick={() => setCartOpen(false)}
              className="p-2 rounded-xl hover:bg-gray-100 transition"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Body */}
        {!cart || cart.items.length === 0 ? (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
            <div className="w-20 h-20 rounded-full bg-orange-50 flex items-center justify-center text-4xl mb-4">
              🛒
            </div>
            <h3 className="font-extrabold text-lg text-[#02060C]">Your cart is empty</h3>
            <p className="text-sm text-gray-500 mt-1 max-w-xs">
              Browse restaurants or just tell Twiggy Genie what you&apos;re craving!
            </p>
            <Link
              to="/genie"
              onClick={() => setCartOpen(false)}
              className="mt-5 inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#FC8019] text-white font-bold text-sm hover:bg-[#E06600] transition shadow-float"
            >
              <Sparkles className="w-4 h-4" /> Ask Genie to Order
            </Link>
          </div>
        ) : (
          <>
            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              {/* Free delivery nudge */}
              <div className="px-3.5 py-2.5 rounded-xl bg-emerald-50 border border-emerald-100 text-xs font-semibold text-emerald-800">
                {freeDeliveryRemaining === 0
                  ? "🎉 You unlocked FREE delivery on this order!"
                  : `Add ₹${freeDeliveryRemaining} more to unlock FREE delivery (above ₹499)`}
              </div>

              {/* Warnings */}
              {cart.warnings.map((w, idx) => (
                <div
                  key={idx}
                  className="px-3.5 py-2.5 rounded-xl bg-amber-50 border border-amber-200 text-xs font-semibold text-amber-900 flex items-start gap-2"
                >
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <span>{w}</span>
                </div>
              ))}

              {/* Items */}
              <div className="divide-y divide-gray-100 bg-gray-50/60 rounded-2xl px-4 border border-gray-100">
                {cart.items.map((item) => (
                  <div key={item.dish_id} className="py-3.5 flex items-center justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <VegMark vegType={item.veg_type} />
                        <span className="font-bold text-sm text-[#02060C] truncate">
                          {item.dish_name}
                        </span>
                      </div>
                      <div className="text-xs text-gray-500 mt-0.5">
                        ₹{item.unit_price} each {item.notes ? `• ${item.notes}` : ""}
                      </div>
                    </div>

                    <div className="flex items-center gap-2.5 shrink-0">
                      <div className="flex items-center border border-[#1BA672] rounded-lg bg-white">
                        <button
                          onClick={() => updateQuantity(item.dish_id, item.quantity - 1)}
                          className="p-1.5 text-[#1BA672] hover:bg-emerald-50 rounded-l-lg"
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                        <span className="w-6 text-center text-xs font-extrabold text-[#1BA672]">
                          {item.quantity}
                        </span>
                        <button
                          onClick={() => updateQuantity(item.dish_id, item.quantity + 1)}
                          className="p-1.5 text-[#1BA672] hover:bg-emerald-50 rounded-r-lg"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <span className="w-12 text-right font-bold text-sm text-[#02060C]">
                        ₹{item.line_total}
                      </span>
                    </div>
                  </div>
                ))}
              </div>

              {/* Nutrition Summary (#4) */}
              {(() => {
                const totals = cart.items.reduce(
                  (acc, it) => ({
                    kcal: acc.kcal + (it.nutrition?.kcal || 0) * it.quantity,
                    protein: acc.protein + (it.nutrition?.protein_g || 0) * it.quantity,
                    carbs: acc.carbs + (it.nutrition?.carbs_g || 0) * it.quantity,
                  }),
                  { kcal: 0, protein: 0, carbs: 0 },
                );
                if (totals.kcal <= 0) return null;
                return (
                  <div className="px-4 py-2.5 rounded-xl bg-blue-50/70 border border-blue-100 flex items-center justify-between text-[11px] font-bold text-blue-900">
                    <span>🥗 Est. Meal Nutrition</span>
                    <span>
                      ~{totals.kcal} kcal • {totals.protein}g P • {totals.carbs}g C
                    </span>
                  </div>
                );
              })()}

              {/* ETA */}
              <div className="flex items-center justify-between px-4 py-3 rounded-xl bg-orange-50/70 text-xs font-semibold text-gray-700">
                <span className="inline-flex items-center gap-1.5">
                  <Clock className="w-4 h-4 text-[#FC8019]" />
                  Estimated delivery in <strong className="text-[#02060C]">{cart.eta_minutes} mins</strong>
                </span>
                <span>{cart.distance_km.toFixed(1)} km away</span>
              </div>

              {/* Swiggy Bill Details */}
              <div className="bg-white rounded-2xl border border-gray-100 p-4 space-y-2 text-sm">
                <div className="font-extrabold text-[#02060C] mb-2">Bill Details</div>
                <div className="flex justify-between text-gray-600">
                  <span>Item Total</span>
                  <span>₹{cart.subtotal}</span>
                </div>
                <div className="flex justify-between text-gray-600">
                  <span>Delivery Fee ({cart.distance_km.toFixed(1)} km)</span>
                  <span className={cart.delivery_fee === 0 ? "text-[#1BA672] font-bold" : ""}>
                    {cart.delivery_fee === 0 ? "FREE" : `₹${cart.delivery_fee}`}
                  </span>
                </div>
                <div className="flex justify-between text-gray-600">
                  <span>Platform Fee</span>
                  <span>₹{cart.platform_fee}</span>
                </div>
                <div className="flex justify-between text-gray-600">
                  <span>GST (5%)</span>
                  <span>₹{cart.tax}</span>
                </div>
                <div className="pt-2.5 mt-2.5 border-t border-gray-200 flex justify-between font-extrabold text-base text-[#02060C]">
                  <span>TO PAY</span>
                  <span>₹{cart.total}</span>
                </div>
              </div>
            </div>

            {/* Footer Checkout CTA */}
            <div className="p-4 border-t border-gray-100 bg-white">
              <button
                onClick={() => {
                  setCartOpen(false);
                  setCheckoutOpen(true);
                }}
                className="w-full py-3.5 rounded-xl bg-gradient-to-r from-[#1BA672] to-[#158A5E] text-white font-extrabold text-sm flex items-center justify-center gap-2 hover:shadow-lg transition"
              >
                <span>Proceed to Pay ₹{cart.total} (UPI / Card / COD)</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </>
        )}
      </aside>
    </div>
  );
};
