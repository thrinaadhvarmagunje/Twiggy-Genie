import React, { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import {
  ArrowLeft,
  Clock,
  MapPin,
  Search,
  ShieldCheck,
  ShoppingBag,
  Star,
  Users,
} from "lucide-react";
import { DishRow } from "../components/DishRow";
import { GroupOrderModal } from "../components/GroupOrderModal";
import { Navbar } from "../components/Navbar";
import { useAuth } from "../context/AuthContext";
import { useCart } from "../context/CartContext";
import { apiFetch } from "../lib/api";
import { getCuisineTheme } from "../lib/cuisineArt";
import type { Dish, Restaurant } from "../lib/types";

interface MenuData {
  restaurant: Restaurant;
  dishes: Dish[];
  total_dishes: number;
  safe_dishes_count: number;
  safety_notice?: string | null;
}

export const RestaurantPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const { user } = useAuth();
  const { cart, addToCart, updateQuantity, setCartOpen } = useCart();

  const [menu, setMenu] = useState<MenuData | null>(null);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [vegOnly, setVegOnly] = useState(false);
  const [jainOnly, setJainOnly] = useState(false);
  const [safeOnly, setSafeOnly] = useState(false);
  const [groupOpen, setGroupOpen] = useState(false);
  const [reviews, setReviews] = useState<Array<{ id: string; author: string; rating: number; tags: string[]; comment: string; created_at: string }>>([]);

  useEffect(() => {
    if (!id) return;
    apiFetch<{ reviews: Array<{ id: string; author: string; rating: number; tags: string[]; comment: string; created_at: string }> }>(
      `/api/restaurants/${id}/reviews`,
    )
      .then((res) => setReviews(res.reviews || []))
      .catch(() => setReviews([]));
  }, [id]);

  useEffect(() => {
    if (!id) return;
    setLoading(true);
    const params = new URLSearchParams();
    if (vegOnly) params.set("veg_type", "veg");
    if (jainOnly) params.set("jain_only", "true");
    if (safeOnly) params.set("safe_only", "true");
    if (search.trim()) params.set("query", search.trim());

    apiFetch<MenuData>(`/api/restaurants/${id}/menu?${params.toString()}`)
      .then(setMenu)
      .catch(() => setMenu(null))
      .finally(() => setLoading(false));
  }, [id, vegOnly, jainOnly, safeOnly, search, user?.diet, user?.allergens?.join(",")]);

  const qtyForDish = (dishId: string) =>
    cart?.items.find((i) => i.dish_id === dishId)?.quantity || 0;

  if (loading && !menu) {
    return (
      <div className="min-h-screen bg-[#F8F8FA]">
        <Navbar />
        <div className="max-w-4xl mx-auto px-4 py-12">
          <div className="h-44 rounded-3xl bg-white animate-pulse mb-6" />
          <div className="h-96 rounded-3xl bg-white animate-pulse" />
        </div>
      </div>
    );
  }

  if (!menu) {
    return (
      <div className="min-h-screen bg-[#F8F8FA]">
        <Navbar />
        <div className="max-w-4xl mx-auto px-4 py-16 text-center">
          <h2 className="font-extrabold text-2xl">Restaurant not found</h2>
          <Link to="/" className="text-[#FC8019] font-bold mt-3 inline-block">
            ← Back to Home
          </Link>
        </div>
      </div>
    );
  }

  const r = menu.restaurant;
  const theme = getCuisineTheme(r.cuisine);

  return (
    <div className="min-h-screen bg-[#F8F8FA] pb-28">
      <Navbar />

      <main className="max-w-4xl mx-auto px-4 sm:px-6 pt-6 space-y-6">
        <Link
          to="/"
          className="inline-flex items-center gap-1.5 text-sm font-bold text-gray-600 hover:text-[#FC8019]"
        >
          <ArrowLeft className="w-4 h-4" /> Back to restaurants
        </Link>

        {/* Restaurant Hero Info Card */}
        <section className="bg-white rounded-3xl shadow-card border border-gray-100 overflow-hidden">
          <div className={`h-32 bg-gradient-to-r ${theme.gradient} relative flex items-center justify-between px-6 sm:px-8 text-white`}>
            <div>
              <div className="text-xs font-bold uppercase tracking-wider bg-black/20 inline-block px-2.5 py-0.5 rounded-full mb-1">
                {r.id} • {r.cuisine}
              </div>
              <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">{r.name}</h1>
            </div>
            <span className="text-6xl drop-shadow hidden sm:block">{theme.emoji}</span>
          </div>

          <div className="p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1.5">
              <div className="flex items-center gap-2 text-sm font-bold">
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-[#1BA672] text-white text-xs">
                  <Star className="w-3.5 h-3.5 fill-white" />
                  {r.rating.toFixed(1)}
                </span>
                <span className="text-gray-300">•</span>
                <span className="inline-flex items-center gap-1 text-gray-800">
                  <Clock className="w-4 h-4 text-[#FC8019]" />
                  {r.eta_minutes} mins
                </span>
                <span className="text-gray-300">•</span>
                <span className="inline-flex items-center gap-1 text-gray-500 font-medium">
                  <MapPin className="w-4 h-4" />
                  {r.city} ({r.distance_km.toFixed(1)} km)
                </span>
              </div>
              <p className="text-xs text-gray-500 max-w-xl">{r.description}</p>
              <div className="text-xs font-semibold">
                {r.is_open ? (
                  <span className="text-[#1BA672]">● Open Now ({r.open_hours})</span>
                ) : (
                  <span className="text-red-600">● Closed — cannot accept orders</span>
                )}
              </div>
            </div>

            {r.is_open && (
              <button
                onClick={() => setGroupOpen(true)}
                className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-purple-50 text-purple-700 border border-purple-200 font-extrabold text-xs hover:bg-purple-100 transition shrink-0"
              >
                <Users className="w-4 h-4" /> Group Order
              </button>
            )}
          </div>

          {menu.safety_notice && (
            <div className="mx-6 mb-5 px-4 py-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-bold text-emerald-800 flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-[#1BA672] shrink-0" />
              <span>{menu.safety_notice}</span>
            </div>
          )}
        </section>

        {/* Menu Search & Safety Filters */}
        <section className="bg-white rounded-3xl shadow-card border border-gray-100 p-5 sm:p-6">
          <div className="flex flex-col sm:flex-row gap-3 mb-4">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-gray-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search in menu..."
                className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-gray-100 text-sm font-medium focus:bg-white focus:border-[#FC8019] border border-transparent focus:outline-none"
              />
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              {[
                { label: "Pure Veg", active: vegOnly, toggle: () => setVegOnly(!vegOnly) },
                { label: "Jain", active: jainOnly, toggle: () => setJainOnly(!jainOnly) },
                {
                  label: `Safe for Me (${menu.safe_dishes_count})`,
                  active: safeOnly,
                  toggle: () => setSafeOnly(!safeOnly),
                },
              ].map((c) => (
                <button
                  key={c.label}
                  onClick={c.toggle}
                  className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition ${
                    c.active
                      ? "bg-[#1BA672] text-white border-[#1BA672]"
                      : "bg-white text-gray-700 border-gray-200 hover:border-gray-400"
                  }`}
                >
                  {c.label}
                </button>
              ))}
            </div>
          </div>

          <div className="text-xs font-bold uppercase tracking-wider text-gray-400 pb-2 border-b border-gray-100">
            Recommended ({menu.total_dishes})
          </div>

          <div>
            {menu.dishes.map((d) => (
              <DishRow
                key={d.id}
                dish={d}
                cartQuantity={qtyForDish(d.id)}
                restaurantOpen={r.is_open}
                onAdd={() => addToCart(d.id, 1)}
                onDecrement={() => updateQuantity(d.id, Math.max(0, qtyForDish(d.id) - 1))}
              />
            ))}
          </div>
        </section>

        {/* Verified Customer Reviews (#3) */}
        {reviews.length > 0 && (
          <section className="bg-white rounded-3xl shadow-card border border-gray-100 p-5 sm:p-6 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-extrabold text-base text-[#02060C] flex items-center gap-2">
                <Star className="w-4 h-4 fill-amber-400 text-amber-400" />
                Customer Reviews ({reviews.length})
              </h2>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {reviews.map((rev) => (
                <div key={rev.id} className="p-3.5 rounded-2xl bg-gray-50 border border-gray-100 space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-extrabold text-[#02060C]">{rev.author}</span>
                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#1BA672] text-white font-extrabold text-[10px]">
                      <Star className="w-2.5 h-2.5 fill-white" /> {rev.rating}.0
                    </span>
                  </div>
                  {rev.tags.length > 0 && (
                    <div className="flex gap-1 flex-wrap">
                      {rev.tags.map((t) => (
                        <span key={t} className="px-2 py-0.5 rounded-full bg-white text-[10px] font-bold text-gray-600 border border-gray-200">
                          {t}
                        </span>
                      ))}
                    </div>
                  )}
                  {rev.comment && <p className="text-xs text-gray-600">{rev.comment}</p>}
                </div>
              ))}
            </div>
          </section>
        )}
      </main>

      {/* Swiggy-style floating bottom cart bar (lifted above MobileBottomNav on phones) */}
      {cart && cart.item_count > 0 && (
        <div className="fixed bottom-20 md:bottom-4 inset-x-4 max-w-3xl mx-auto z-30">
          <button
            onClick={() => setCartOpen(true)}
            className="w-full py-3.5 px-5 rounded-2xl bg-[#1BA672] text-white shadow-2xl flex items-center justify-between font-extrabold text-sm hover:bg-[#158A5E] transition"
          >
            <span>
              {cart.item_count} item{cart.item_count === 1 ? "" : "s"} | ₹{cart.total}
            </span>
            <span className="inline-flex items-center gap-2 uppercase tracking-wide">
              View Cart <ShoppingBag className="w-4 h-4" />
            </span>
          </button>
        </div>
      )}

      <GroupOrderModal
        open={groupOpen}
        onClose={() => setGroupOpen(false)}
        restaurantId={r.id}
        restaurantName={r.name}
      />
    </div>
  );
};
