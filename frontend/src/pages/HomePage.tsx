import React, { useEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import {
  ArrowLeft,
  ArrowRight,
  Clock,
  Filter,
  Flame,
  Mic,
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
import { useWakeWord } from "../context/WakeWordContext";
import { apiFetch } from "../lib/api";
import { MIND_CAROUSEL_ITEMS } from "../lib/cuisineArt";
import type { Restaurant, SuggestionResponse, UsualPreference } from "../lib/types";

export const HomePage: React.FC = () => {
  const { user, city, liveCoords } = useAuth();
  const { addToCart } = useCart();
  const { wakeSupported, wakeEnabled, wakeListening, toggleWakeWord } = useWakeWord();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();

  const [restaurants, setRestaurants] = useState<Restaurant[]>([]);
  const [loading, setLoading] = useState(true);
  const [apiError, setApiError] = useState<string | null>(null);
  const [suggestion, setSuggestion] = useState<SuggestionResponse | null>(null);
  const [usuals, setUsuals] = useState<UsualPreference[]>([]);
  const [geniePrompt, setGeniePrompt] = useState("");
  const [mindImgFailed, setMindImgFailed] = useState<Record<string, boolean>>({});
  const [carouselProgress, setCarouselProgress] = useState(0);

  const carouselRef = useRef<HTMLDivElement>(null);
  const mindRef = useRef<HTMLDivElement>(null);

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
  }, [
    city,
    liveCoords?.lat,
    liveCoords?.lng,
    query,
    cuisine,
    vegOnly,
    jainOnly,
    fastDelivery,
    topRated,
    under250,
    hideClosed,
    sortBy,
    user?.diet,
    user?.allergens?.join(","),
  ]);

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

  const scrollContainer = (ref: React.RefObject<HTMLDivElement | null>, dir: "left" | "right") => {
    const el = ref.current;
    if (!el) return;
    el.scrollBy({ left: dir === "left" ? -560 : 560, behavior: "smooth" });
  };

  const updateCarouselProgress = () => {
    const el = carouselRef.current;
    if (!el) return;
    const max = el.scrollWidth - el.clientWidth;
    if (max <= 0) {
      setCarouselProgress(0);
      return;
    }
    setCarouselProgress(Math.min(1, Math.max(0, el.scrollLeft / max)));
  };

  const topChains = [...restaurants]
    .filter((r) => r.is_open)
    .sort((a, b) => b.rating - a.rating)
    .slice(0, 10);

  const scrollToOffers = () => {
    setSortBy("price_low");
    const el = document.getElementById("restaurants-grid");
    if (el) el.scrollIntoView({ behavior: "smooth" });
  };

  return (
    <div className="min-h-screen bg-white pb-24 md:pb-16">
      <Navbar onSearch={setQuery} onOffersClick={scrollToOffers} />

      <main className="max-w-[1160px] mx-auto px-4 sm:px-6 pt-5 sm:pt-7">
        {/* Swiggy "What's on your mind?" realistic circular plate row */}
        <section className="pb-8 sm:pb-10 border-b border-gray-200/80">
          <div className="flex items-center justify-between mb-4 sm:mb-5">
            <h2 className="font-extrabold text-[20px] sm:text-[24px] tracking-[-0.02em] text-[#02060C]">
              What&apos;s on your mind?
            </h2>
            <div className="hidden sm:flex items-center gap-2">
              <button
                type="button"
                onClick={() => scrollContainer(mindRef, "left")}
                aria-label="Scroll categories left"
                className="w-8 h-8 rounded-full bg-gray-100 hover:bg-gray-200 flex items-center justify-center text-[#02060C]/70 transition"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => scrollContainer(mindRef, "right")}
                aria-label="Scroll categories right"
                className="w-8 h-8 rounded-full bg-gray-100 hover:bg-gray-200 flex items-center justify-center text-[#02060C]/70 transition"
              >
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div
            ref={mindRef}
            className="flex gap-5 sm:gap-8 overflow-x-auto hide-scrollbar pb-2 scroll-smooth"
          >
            {MIND_CAROUSEL_ITEMS.map((item) => {
              const active = cuisine === item.cuisine;
              const failed = mindImgFailed[item.cuisine];
              return (
                <button
                  key={item.cuisine}
                  type="button"
                  onClick={() => {
                    setCuisine(active ? "" : item.cuisine);
                    const grid = document.getElementById("restaurants-grid");
                    if (grid && !active) {
                      setTimeout(() => grid.scrollIntoView({ behavior: "smooth", block: "start" }), 120);
                    }
                  }}
                  className="shrink-0 flex flex-col items-center gap-2 group w-[88px] sm:w-[118px] transition"
                >
                  <div
                    className={`w-[84px] h-[84px] sm:w-[112px] sm:h-[112px] rounded-full overflow-hidden flex items-center justify-center bg-white transition duration-200 ${
                      active
                        ? "ring-[3px] ring-[#FC8019] ring-offset-2 scale-[1.03]"
                        : "group-hover:scale-105"
                    }`}
                  >
                    {!failed ? (
                      <img
                        src={item.image}
                        alt={item.label}
                        onError={() =>
                          setMindImgFailed((prev) => ({ ...prev, [item.cuisine]: true }))
                        }
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <span className="text-5xl select-none">{item.emoji}</span>
                    )}
                  </div>
                  <span
                    className={`text-[14px] sm:text-[16px] tracking-[-0.01em] whitespace-nowrap transition ${
                      active
                        ? "font-extrabold text-[#FC8019]"
                        : "font-semibold text-[#3D4152] group-hover:text-[#02060C]"
                    }`}
                  >
                    {item.label}
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        {/* Swiggy "Top restaurant chains in <City>" Horizontal Carousel */}
        {!loading && topChains.length > 0 && (
          <section className="py-8 sm:py-10 border-b border-gray-200/80">
            <div className="flex items-center justify-between mb-5">
              <h2 className="font-extrabold text-[20px] sm:text-[24px] tracking-[-0.02em] text-[#02060C]">
                Top restaurant chains in {city}
              </h2>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => scrollContainer(carouselRef, "left")}
                  aria-label="Scroll restaurants left"
                  className="w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-gray-100 hover:bg-gray-200 flex items-center justify-center text-[#02060C]/70 transition"
                >
                  <ArrowLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => scrollContainer(carouselRef, "right")}
                  aria-label="Scroll restaurants right"
                  className="w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-gray-100 hover:bg-gray-200 flex items-center justify-center text-[#02060C]/70 transition"
                >
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div
              ref={carouselRef}
              onScroll={updateCarouselProgress}
              className="flex gap-6 sm:gap-8 overflow-x-auto hide-scrollbar snap-x snap-mandatory pb-2"
            >
              {topChains.map((r) => (
                <RestaurantCard key={r.id} restaurant={r} variant="carousel" />
              ))}
            </div>

            {/* Swiggy thin orange scroll indicator bar */}
            <div className="flex justify-center mt-6">
              <div className="relative w-14 h-[4px] rounded-full bg-gray-200 overflow-hidden">
                <div
                  className="absolute top-0 h-full w-4 rounded-full bg-[#FC8019] transition-all duration-150"
                  style={{ left: `${carouselProgress * 71}%` }}
                />
              </div>
            </div>
          </section>
        )}

        {/* Compact Twiggy Genie AI Assistant Strip (keeps signature AI + voice feature prominent without clutter) */}
        <section className="pt-8">
          <div className="rounded-2xl bg-gradient-to-r from-[#FFF5EC] via-[#FFF9F4] to-[#FFFFFF] border border-orange-200/70 p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center gap-4">
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 flex-wrap text-[11px] font-extrabold uppercase tracking-wider text-[#FC8019]">
                <Sparkles className="w-3.5 h-3.5" />
                <span>Twiggy Genie Voice &amp; MCP Assistant</span>
                {wakeSupported && (
                  <button
                    type="button"
                    onClick={toggleWakeWord}
                    className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] normal-case tracking-normal border transition ${
                      wakeListening
                        ? "bg-emerald-50 text-[#1BA672] border-emerald-300"
                        : wakeEnabled
                          ? "bg-orange-100 text-[#FC8019] border-orange-300"
                          : "bg-gray-100 text-gray-500 border-gray-200"
                    }`}
                    title='Hands-free wake word: say "Hey Twiggy" to wake up voice ordering!'
                  >
                    <Mic className={`w-3 h-3 ${wakeListening ? "animate-pulse" : ""}`} />
                    <span>
                      {wakeListening
                        ? 'Listening: Say "Hey Twiggy"'
                        : wakeEnabled
                          ? 'Voice Wake: Say "Hey Twiggy"'
                          : 'Enable "Hey Twiggy"'}
                    </span>
                  </button>
                )}
                {user && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-[#1BA672] text-[10px] normal-case tracking-normal border border-emerald-200">
                    <ShieldCheck className="w-3 h-3" />
                    {user.diet.toUpperCase()}
                    {user.allergens.length > 0 ? ` • No ${user.allergens.join(", ")}` : ""}
                  </span>
                )}
              </div>
              <p className="text-xs sm:text-sm text-[#3D4152] font-medium mt-1">
                {suggestion
                  ? `${suggestion.weather.emoji} ${suggestion.headline} — or type/speak any order in English, Hinglish, or Tenglish.`
                  : "Ask Genie to compare prices, check allergens, and place UPI / COD orders."}
              </p>
            </div>

            <form onSubmit={handleGenieLaunch} className="flex gap-2 w-full lg:w-[440px] shrink-0">
              <input
                type="text"
                value={geniePrompt}
                onChange={(e) => setGeniePrompt(e.target.value)}
                placeholder='e.g. "Spicy veg under ₹300, no peanuts"'
                className="flex-1 min-w-0 px-3.5 py-2.5 rounded-xl bg-white border border-gray-200 text-sm font-medium focus:border-[#FC8019] focus:outline-none"
              />
              <button
                type="submit"
                className="px-4 py-2.5 rounded-xl bg-[#FC8019] hover:bg-[#E06600] text-white font-extrabold text-sm flex items-center gap-1.5 shadow-sm transition shrink-0"
              >
                <Sparkles className="w-4 h-4" />
                <span>Ask Genie</span>
              </button>
            </form>
          </div>
        </section>

        {/* G2: Preference Memory ("Your Usuals") */}
        {usuals.length > 0 && (
          <section className="pt-8">
            <div className="flex items-center gap-2 mb-3">
              <RotateCcw className="w-4 h-4 text-[#FC8019]" />
              <h2 className="font-extrabold text-lg text-[#02060C]">Your Usuals (Reorder Fast)</h2>
            </div>
            <div className="flex gap-3 overflow-x-auto hide-scrollbar pb-1">
              {usuals.map((u) => (
                <div
                  key={`${u.restaurant_id}-${u.dish_id}`}
                  className="shrink-0 w-64 bg-white rounded-2xl border border-gray-200/80 p-3.5 flex items-center justify-between gap-3 hover:border-orange-200 transition"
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

        {/* Filter Bar + Swiggy 4-column Restaurant Grid */}
        <section id="restaurants-grid" className="pt-9 scroll-mt-24">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4">
            <h2 className="font-extrabold text-[20px] sm:text-[24px] tracking-[-0.02em] text-[#02060C]">
              Restaurants with online food delivery in {city}
            </h2>
            <span className="text-xs font-bold text-gray-500">
              {restaurants.length} restaurant{restaurants.length === 1 ? "" : "s"}
            </span>
          </div>

          <div className="flex items-center gap-2.5 overflow-x-auto hide-scrollbar pb-3 mb-5">
            <span className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-white border border-gray-200 text-xs font-bold text-[#3D4152] shadow-sm shrink-0">
              <Filter className="w-3.5 h-3.5" /> Filter
            </span>

            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value)}
              className="px-3.5 py-2 rounded-full bg-white border border-gray-200 text-xs font-bold text-[#3D4152] shadow-sm shrink-0 focus:outline-none focus:border-[#FC8019]"
            >
              <option value="relevance">Sort By</option>
              <option value="rating">Rating</option>
              <option value="eta">Delivery Time</option>
              <option value="price_low">Cost: Low to High</option>
            </select>

            {[
              { label: "Fast Delivery", active: fastDelivery, toggle: () => setFastDelivery(!fastDelivery), icon: Clock },
              { label: "Ratings 4.0+", active: topRated, toggle: () => setTopRated(!topRated), icon: Star },
              { label: "Pure Veg", active: vegOnly, toggle: () => setVegOnly(!vegOnly), icon: null },
              { label: "Jain Friendly", active: jainOnly, toggle: () => setJainOnly(!jainOnly), icon: null },
              { label: "Less than ₹250", active: under250, toggle: () => setUnder250(!under250), icon: TrendingUp },
              { label: "Open Now", active: hideClosed, toggle: () => setHideClosed(!hideClosed), icon: Flame },
            ].map((chip) => {
              const Icon = chip.icon;
              return (
                <button
                  key={chip.label}
                  onClick={chip.toggle}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-bold border shadow-sm shrink-0 transition ${
                    chip.active
                      ? "bg-[#02060C] text-white border-[#02060C]"
                      : "bg-white text-[#3D4152] border-gray-200 hover:border-gray-400"
                  }`}
                >
                  {Icon && <Icon className="w-3 h-3" />}
                  {chip.label}
                </button>
              );
            })}

            {(cuisine ||
              query ||
              vegOnly ||
              jainOnly ||
              fastDelivery ||
              topRated ||
              under250 ||
              hideClosed) && (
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
                className="px-3 py-2 rounded-full text-xs font-extrabold text-[#FC8019] hover:bg-orange-50 shrink-0"
              >
                Clear All
              </button>
            )}
          </div>

          {loading ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-x-7 gap-y-9">
              {Array.from({ length: 8 }).map((_, i) => (
                <div key={i} className="space-y-3">
                  <div className="h-[180px] rounded-2xl bg-gray-100 animate-pulse" />
                  <div className="h-4 w-3/4 rounded bg-gray-100 animate-pulse" />
                  <div className="h-3.5 w-1/2 rounded bg-gray-100 animate-pulse" />
                </div>
              ))}
            </div>
          ) : apiError ? (
            <div className="bg-amber-50 rounded-3xl p-8 text-center border border-amber-200 space-y-2">
              <div className="text-4xl mb-1">🔌</div>
              <h3 className="font-extrabold text-lg text-amber-950">
                Backend API Not Connected Yet
              </h3>
              <p className="text-sm text-amber-900 max-w-xl mx-auto">
                The frontend couldn&apos;t reach the FastAPI + PostgreSQL backend (
                <code>{import.meta.env.VITE_API_URL || "VITE_API_URL not set"}</code>).
              </p>
              <p className="text-xs font-mono text-amber-700 pt-1">{apiError}</p>
            </div>
          ) : restaurants.length === 0 ? (
            <div className="bg-gray-50 rounded-3xl p-12 text-center border border-gray-200">
              <div className="text-5xl mb-3">🍽️</div>
              <h3 className="font-extrabold text-lg text-[#02060C]">No matching restaurants</h3>
              <p className="text-sm text-gray-500 mt-1">
                Try relaxing a filter or ask Twiggy Genie to discover safe alternatives.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-x-7 gap-y-9">
              {restaurants.map((r) => (
                <RestaurantCard key={r.id} restaurant={r} variant="grid" />
              ))}
            </div>
          )}
        </section>
      </main>
    </div>
  );
};
