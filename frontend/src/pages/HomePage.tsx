import React, { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import {
  Clock,
  Filter,
  Flame,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Star,
  TrendingUp,
} from "lucide-react";
import { Navbar } from "../components/Navbar";
import { RestaurantCard } from "../components/RestaurantCard";
import { useAuth } from "../context/AuthContext";
import { useCart } from "../context/CartContext";
import { apiFetch } from "../lib/api";
import { MIND_CAROUSEL_ITEMS } from "../lib/cuisineArt";
import type { Restaurant, SuggestionResponse, UsualPreference } from "../lib/types";

export const HomePage: React.FC = () => {
  const { user, city, liveCoords } = useAuth();
  const { addToCart } = useCart();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();

  const [restaurants, setRestaurants] = useState<Restaurant[]>([]);
  const [loading, setLoading] = useState(true);
  const [apiError, setApiError] = useState<string | null>(null);
  const [suggestion, setSuggestion] = useState<SuggestionResponse | null>(null);
  const [usuals, setUsuals] = useState<UsualPreference[]>([]);
  const [geniePrompt, setGeniePrompt] = useState("");

  // Filters
  const [query, setQuery] = useState(searchParams.get("q") || "");
  const [cuisine, setCuisine] = useState<string>("");
  const [vegOnly, setVegOnly] = useState(false);
  const [jainOnly, setJainOnly] = useState(false);
  const [fastDelivery, setFastDelivery] = useState(false);
  const [topRated, setTopRated] = useState(false);
  const [under250, setUnder250] = useState(false);
  const [hideClosed, setHideClosed] = useState(false);
  const [sortBy, setSortBy] = useState("relevance");

  useEffect(() => {
    const loadRestaurants = async () => {
      setLoading(true);
      const params = new URLSearchParams();
      params.set("city", city);
      params.set("include_closed", String(!hideClosed));
      params.set("sort_by", sortBy);
      params.set("limit", "40");
      if (liveCoords) {
        params.set("lat", String(liveCoords.lat));
        params.set("lng", String(liveCoords.lng));
      }
      if (query.trim()) params.set("query", query.trim());
      if (cuisine) params.set("cuisine", cuisine);
      if (vegOnly) params.set("veg_only", "true");
      if (jainOnly) params.set("jain_only", "true");
      if (fastDelivery) params.set("max_eta_minutes", "35");
      if (topRated) params.set("min_rating", "4.0");
      if (under250) params.set("max_price", "250");

      try {
        setApiError(null);
        const res = await apiFetch<{ restaurants: Restaurant[] }>(
          `/api/restaurants?${params.toString()}`,
        );
        if (!Array.isArray(res?.restaurants)) {
          throw new Error("Backend API returned an unexpected response.");
        }
        setRestaurants(res.restaurants);
      } catch (err) {
        setRestaurants([]);
        setApiError(
          err instanceof Error
            ? err.message
            : "Could not reach the Twiggy Genie Backend API.",
        );
      } finally {
        setLoading(false);
      }
    };
    loadRestaurants();
  }, [city, liveCoords?.lat, liveCoords?.lng, query, cuisine, vegOnly, jainOnly, fastDelivery, topRated, under250, hideClosed, sortBy, user?.diet, user?.allergens?.join(",")]);

  useEffect(() => {
    apiFetch<SuggestionResponse>(`/api/suggestions?city=${encodeURIComponent(city)}`)
      .then(setSuggestion)
      .catch(() => setSuggestion(null));
  }, [city]);

  useEffect(() => {
    if (!user) {
      setUsuals([]);
      return;
    }
    apiFetch<{ usuals: UsualPreference[] }>("/api/preferences/usual")
      .then((res) => setUsuals(res.usuals))
      .catch(() => setUsuals([]));
  }, [user]);

  const handleGenieLaunch = (e: React.FormEvent) => {
    e.preventDefault();
    const prompt = geniePrompt.trim() || suggestion?.quick_genie_prompt || "";
    navigate(`/genie${prompt ? `?prompt=${encodeURIComponent(prompt)}` : ""}`);
  };

  return (
    <div className="min-h-screen bg-[#F8F8FA] pb-24 md:pb-20">
      <Navbar onSearch={setQuery} />

      <main className="max-w-7xl mx-auto px-4 sm:px-6 pt-4 sm:pt-6 space-y-6 sm:space-y-8">
        {/* Swiggy x Genie AI Hero Banner */}
        <section className="relative overflow-hidden rounded-3xl bg-gradient-to-r from-[#FC8019] via-[#F26B0F] to-[#D94E00] p-6 sm:p-9 text-white shadow-xl">
          <div className="absolute -right-10 -top-10 w-64 h-64 rounded-full bg-white/10 blur-2xl pointer-events-none" />
          <div className="absolute right-8 bottom-2 text-[110px] opacity-15 hidden lg:block select-none">
            🍛
          </div>

          <div className="relative max-w-2xl space-y-4">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/20 backdrop-blur text-xs font-bold">
              <Sparkles className="w-3.5 h-3.5" />
              <span>AI Food Assistant • Guardrails Enforced in Code • Razorpay UPI</span>
            </div>
            <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight leading-tight">
              Order food by just asking{" "}
              <span className="underline decoration-amber-300 decoration-4 underline-offset-4">
                Twiggy Genie
              </span>
            </h1>
            <p className="text-sm sm:text-base text-orange-50 font-medium">
              Try English, Hinglish, or Voice! Strict allergen, diet, ₹2,000 budget &amp; prompt-injection protection on every MCP tool call.
            </p>

            <form onSubmit={handleGenieLaunch} className="flex flex-col sm:flex-row gap-2.5 pt-1">
              <input
                type="text"
                value={geniePrompt}
                onChange={(e) => setGeniePrompt(e.target.value)}
                placeholder='e.g. "Spicy veg under ₹300 in 30 mins, no peanuts"'
                className="flex-1 px-4 py-3.5 rounded-2xl bg-white text-[#02060C] placeholder:text-gray-400 text-base sm:text-sm font-semibold shadow-lg focus:outline-none focus:ring-2 focus:ring-amber-300"
              />
              <button
                type="submit"
                className="px-6 py-3.5 rounded-2xl bg-[#02060C] hover:bg-gray-900 text-white font-extrabold text-sm flex items-center justify-center gap-2 shadow-lg transition shrink-0"
              >
                <Sparkles className="w-4 h-4 text-[#FC8019]" />
                <span>Ask Genie</span>
              </button>
            </form>

            {user && (
              <div className="flex items-center gap-2 flex-wrap text-xs font-semibold text-orange-100">
                <ShieldCheck className="w-4 h-4 text-emerald-300" />
                <span>Active Safety Profile:</span>
                <span className="px-2 py-0.5 rounded-full bg-white/20 uppercase">{user.diet}</span>
                {user.allergens.length > 0 && (
                  <span className="px-2 py-0.5 rounded-full bg-red-900/40">
                    Blocks: {user.allergens.join(", ")}
                  </span>
                )}
                <span className="px-2 py-0.5 rounded-full bg-white/20">
                  Budget ₹{user.default_budget}
                </span>
              </div>
            )}
          </div>
        </section>

        {/* Time-of-day & Weather Suggestion Strip (Bonus) */}
        {suggestion && (
          <section className="rounded-2xl bg-white border border-gray-100 shadow-card p-4 sm:px-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3.5">
              <div className="w-12 h-12 rounded-2xl bg-orange-50 flex items-center justify-center text-2xl shrink-0">
                {suggestion.weather.emoji}
              </div>
              <div>
                <div className="text-[11px] font-bold uppercase tracking-wider text-[#FC8019]">
                  {suggestion.slot} Pick • {suggestion.city} • {suggestion.weather.temp_c}°C{" "}
                  {suggestion.weather.condition}
                </div>
                <div className="font-extrabold text-base text-[#02060C]">
                  {suggestion.headline}
                </div>
              </div>
            </div>
            <button
              onClick={() => navigate(`/genie?prompt=${encodeURIComponent(suggestion.quick_genie_prompt)}`)}
              className="px-4 py-2 rounded-xl bg-orange-50 text-[#FC8019] hover:bg-orange-100 font-bold text-xs shrink-0 transition"
            >
              Order with Genie →
            </button>
          </section>
        )}

        {/* G2: Preference Memory ("Your Usual") */}
        {usuals.length > 0 && (
          <section>
            <div className="flex items-center gap-2 mb-3">
              <RotateCcw className="w-4 h-4 text-[#FC8019]" />
              <h2 className="font-extrabold text-lg text-[#02060C]">Your Usuals (Reorder Fast)</h2>
            </div>
            <div className="flex gap-3 overflow-x-auto hide-scrollbar pb-1">
              {usuals.map((u) => (
                <div
                  key={`${u.restaurant_id}-${u.dish_id}`}
                  className="shrink-0 w-64 bg-white rounded-2xl border border-gray-100 shadow-card p-4 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="text-[10px] font-bold uppercase text-[#FC8019]">
                      Ordered {u.times_ordered}×
                    </div>
                    <div className="font-bold text-sm text-[#02060C] truncate">{u.dish_name}</div>
                    <div className="text-xs text-gray-500 truncate">{u.restaurant_name}</div>
                    <div className="text-xs font-extrabold mt-1">₹{u.unit_price}</div>
                  </div>
                  <button
                    onClick={() => addToCart(u.dish_id, 1)}
                    className="px-3 py-1.5 rounded-xl bg-emerald-50 text-[#1BA672] font-extrabold text-xs hover:bg-emerald-100 shrink-0"
                  >
                    + Add
                  </button>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Swiggy "What's on your mind?" Carousel */}
        <section>
          <h2 className="font-extrabold text-xl text-[#02060C] mb-4">
            What&apos;s on your mind?
          </h2>
          <div className="flex gap-4 overflow-x-auto hide-scrollbar pb-2">
            {MIND_CAROUSEL_ITEMS.map((item) => {
              const active = cuisine === item.cuisine;
              return (
                <button
                  key={item.cuisine}
                  onClick={() => setCuisine(active ? "" : item.cuisine)}
                  className={`shrink-0 flex flex-col items-center gap-2 group transition ${
                    active ? "scale-105" : ""
                  }`}
                >
                  <div
                    className={`w-20 h-20 sm:w-24 sm:h-24 rounded-full flex items-center justify-center text-4xl shadow-card border-2 transition ${
                      active
                        ? "bg-orange-50 border-[#FC8019] ring-4 ring-orange-100"
                        : "bg-white border-gray-100 group-hover:border-orange-200"
                    }`}
                  >
                    {item.emoji}
                  </div>
                  <span
                    className={`text-xs font-bold ${
                      active ? "text-[#FC8019]" : "text-gray-700"
                    }`}
                  >
                    {item.label}
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        {/* Filter Bar + Restaurant Grid */}
        <section>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
            <h2 className="font-extrabold text-2xl text-[#02060C]">
              Restaurants with online food delivery in {city}
            </h2>
            <span className="text-xs font-bold text-gray-500">
              {restaurants.length} restaurant{restaurants.length === 1 ? "" : "s"}
            </span>
          </div>

          <div className="flex items-center gap-2 overflow-x-auto hide-scrollbar pb-3 mb-4">
            <span className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-white border border-gray-200 text-xs font-bold text-gray-700 shrink-0">
              <Filter className="w-3.5 h-3.5" /> Filters
            </span>

            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value)}
              className="px-3 py-1.5 rounded-full bg-white border border-gray-200 text-xs font-bold text-gray-700 shrink-0 focus:outline-none focus:border-[#FC8019]"
            >
              <option value="relevance">Sort: Relevance</option>
              <option value="rating">Sort: Rating</option>
              <option value="eta">Sort: Delivery Time</option>
              <option value="price_low">Sort: Cost Low → High</option>
            </select>

            {[
              { label: "Pure Veg", active: vegOnly, toggle: () => setVegOnly(!vegOnly), icon: null },
              { label: "Jain Friendly", active: jainOnly, toggle: () => setJainOnly(!jainOnly), icon: null },
              { label: "Fast Delivery", active: fastDelivery, toggle: () => setFastDelivery(!fastDelivery), icon: Clock },
              { label: "Ratings 4.0+", active: topRated, toggle: () => setTopRated(!topRated), icon: Star },
              { label: "Under ₹250", active: under250, toggle: () => setUnder250(!under250), icon: TrendingUp },
              { label: "Open Now", active: hideClosed, toggle: () => setHideClosed(!hideClosed), icon: Flame },
            ].map((chip) => {
              const Icon = chip.icon;
              return (
                <button
                  key={chip.label}
                  onClick={chip.toggle}
                  className={`inline-flex items-center gap-1 px-3.5 py-1.5 rounded-full text-xs font-bold border shrink-0 transition ${
                    chip.active
                      ? "bg-[#02060C] text-white border-[#02060C]"
                      : "bg-white text-gray-700 border-gray-200 hover:border-gray-400"
                  }`}
                >
                  {Icon && <Icon className="w-3 h-3" />}
                  {chip.label}
                </button>
              );
            })}

            {(cuisine || query || vegOnly || jainOnly || fastDelivery || topRated || under250 || hideClosed) && (
              <button
                onClick={() => {
                  setCuisine("");
                  setQuery("");
                  setVegOnly(false);
                  setJainOnly(false);
                  setFastDelivery(false);
                  setTopRated(false);
                  setUnder250(false);
                  setHideClosed(false);
                }}
                className="px-3 py-1.5 rounded-full text-xs font-bold text-[#FC8019] hover:bg-orange-50 shrink-0"
              >
                Clear All
              </button>
            )}
          </div>

          {loading ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
              {Array.from({ length: 8 }).map((_, i) => (
                <div key={i} className="bg-white rounded-2xl h-72 animate-pulse border border-gray-100" />
              ))}
            </div>
          ) : apiError ? (
            <div className="bg-amber-50 rounded-3xl p-8 text-center border border-amber-200 space-y-2">
              <div className="text-4xl mb-1">🔌</div>
              <h3 className="font-extrabold text-lg text-amber-950">Backend API Not Connected Yet</h3>
              <p className="text-sm text-amber-900 max-w-xl mx-auto">
                The frontend couldn&apos;t reach the FastAPI + PostgreSQL backend (<code>{import.meta.env.VITE_API_URL || "VITE_API_URL not set"}</code>).
                Deploy the backend (e.g. via Render using <code>render.yaml</code>) and set{" "}
                <strong><code>VITE_API_URL</code></strong> &amp; <strong><code>VITE_AGENT_URL</code></strong> in Vercel Project Settings → Environment Variables, then redeploy.
              </p>
              <p className="text-xs font-mono text-amber-700 pt-1">{apiError}</p>
            </div>
          ) : restaurants.length === 0 ? (
            <div className="bg-white rounded-3xl p-12 text-center border border-gray-100">
              <div className="text-5xl mb-3">🍽️</div>
              <h3 className="font-extrabold text-lg text-[#02060C]">No matching restaurants</h3>
              <p className="text-sm text-gray-500 mt-1">
                Try relaxing a filter or ask Twiggy Genie to discover safe alternatives.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
              {restaurants.map((r) => (
                <RestaurantCard key={r.id} restaurant={r} />
              ))}
            </div>
          )}
        </section>
      </main>
    </div>
  );
};
