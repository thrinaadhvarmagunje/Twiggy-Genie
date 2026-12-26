import React, { useEffect, useState } from "react";
import {
  Bike,
  CheckCircle2,
  ChefHat,
  LocateFixed,
  Lock,
  LogOut,
  Plus,
  RefreshCw,
  Store,
  UtensilsCrossed,
  XCircle,
} from "lucide-react";
import { Navbar } from "../components/Navbar";
import { useCart } from "../context/CartContext";
import { ALL_ALLERGENS, ALL_CITIES } from "../lib/cuisineArt";
import type { Order } from "../lib/types";

const API_BASE = import.meta.env.VITE_API_URL || "";
const PARTNER_TOKEN_KEY = "twiggy_partner_token";

interface PartnerInfo {
  id: string;
  name: string;
  email: string;
  city?: string;
  role: string;
}

interface PartnerRestaurant {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  is_open: boolean;
  open_hours: string;
  rating: number;
  price_band: number;
  lat: number;
  lng: number;
  dish_count: number;
  active_orders: number;
}

const CUISINES = [
  "Biryani",
  "South Indian",
  "North Indian",
  "Chinese",
  "Desserts",
  "Street Food",
  "Seafood",
  "Healthy",
];

async function partnerFetch<T>(path: string, token: string | null, options: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(options.headers as Record<string, string> | undefined),
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${API_BASE}${path}`, { ...options, headers });
  if (!res.ok) {
    let msg = `Request failed (${res.status})`;
    try {
      const data = await res.json();
      msg = typeof data?.detail === "string" ? data.detail : data?.detail?.message || msg;
    } catch {
      // ignore
    }
    throw new Error(msg);
  }
  return (await res.json()) as T;
}

export const PartnerPage: React.FC = () => {
  const { showToast } = useCart();

  // Dedicated Partner Auth state (independent from customer login!)
  const [partnerToken, setPartnerToken] = useState<string | null>(() =>
    localStorage.getItem(PARTNER_TOKEN_KEY),
  );
  const [partner, setPartner] = useState<PartnerInfo | null>(null);
  const [authChecking, setAuthChecking] = useState(true);
  const [authMode, setAuthMode] = useState<"login" | "register">("login");
  const [authName, setAuthName] = useState("");
  const [authEmail, setAuthEmail] = useState("");
  const [authPassword, setAuthPassword] = useState("");
  const [authCity, setAuthCity] = useState("Hyderabad");
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [tab, setTab] = useState<"orders" | "restaurants">("orders");
  const [myOnly, setMyOnly] = useState<boolean>(true);
  const [restaurants, setRestaurants] = useState<PartnerRestaurant[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [selectedRestId, setSelectedRestId] = useState<string>("ALL");
  const [busyOrder, setBusyOrder] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  // Register restaurant form
  const [rName, setRName] = useState("");
  const [rCity, setRCity] = useState("Hyderabad");
  const [rCuisine, setRCuisine] = useState("Biryani");
  const [rDesc, setRDesc] = useState("Authentic homestyle dishes cooked fresh.");
  const [rHours, setRHours] = useState("10:00-23:00");
  const [rBand, setRBand] = useState(2);
  const [rLat, setRLat] = useState<string>("");
  const [rLng, setRLng] = useState<string>("");
  const [regBusy, setRegBusy] = useState(false);

  // Add dish form
  const [dRestId, setDRestId] = useState("");
  const [dName, setDName] = useState("");
  const [dPrice, setDPrice] = useState(220);
  const [dVeg, setDVeg] = useState<"veg" | "egg" | "nonveg">("veg");
  const [dJain, setDJain] = useState(false);
  const [dSpice, setDSpice] = useState(2);
  const [dPrep, setDPrep] = useState(15);
  const [dAllergens, setDAllergens] = useState<string[]>([]);
  const [dishBusy, setDishBusy] = useState(false);

  // Verify stored partner session on mount
  useEffect(() => {
    const t = localStorage.getItem(PARTNER_TOKEN_KEY);
    if (!t) {
      setAuthChecking(false);
      return;
    }
    partnerFetch<PartnerInfo>("/api/partner/auth/me", t)
      .then((info) => {
        setPartner(info);
        setPartnerToken(t);
      })
      .catch(() => {
        localStorage.removeItem(PARTNER_TOKEN_KEY);
        setPartnerToken(null);
        setPartner(null);
      })
      .finally(() => setAuthChecking(false));
  }, []);

  const loadAll = async () => {
    if (!partnerToken) return;
    try {
      const rParams = new URLSearchParams();
      if (myOnly) rParams.set("mine", "true");
      const oParams = new URLSearchParams();
      if (myOnly) oParams.set("mine", "true");
      if (selectedRestId !== "ALL") oParams.set("restaurant_id", selectedRestId);

      const [rRes, oRes] = await Promise.all([
        partnerFetch<{ restaurants: PartnerRestaurant[] }>(
          `/api/partner/restaurants?${rParams.toString()}`,
          partnerToken,
        ),
        partnerFetch<{ orders: Order[] }>(
          `/api/partner/orders?${oParams.toString()}`,
          partnerToken,
        ),
      ]);
      setRestaurants(rRes.restaurants);
      setOrders(oRes.orders);
      if (rRes.restaurants.length > 0 && !rRes.restaurants.some((x) => x.id === dRestId)) {
        setDRestId(rRes.restaurants[0].id);
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to load partner dashboard", "error");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!partner) return;
    loadAll();
    const timer = setInterval(loadAll, 5000);
    return () => clearInterval(timer);
  }, [partner, selectedRestId, myOnly]);

  const handlePartnerAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthBusy(true);
    setAuthError(null);
    try {
      const endpoint = authMode === "login" ? "/api/partner/auth/login" : "/api/partner/auth/register";
      const body =
        authMode === "login"
          ? { email: authEmail, password: authPassword }
          : { owner_name: authName, email: authEmail, password: authPassword, city: authCity };
      const res = await partnerFetch<{ token: string; partner: PartnerInfo }>(endpoint, null, {
        method: "POST",
        body: JSON.stringify(body),
      });
      localStorage.setItem(PARTNER_TOKEN_KEY, res.token);
      setPartnerToken(res.token);
      setPartner(res.partner);
      showToast(`Welcome, ${res.partner.name}!`, "ok");
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : "Partner login failed");
    } finally {
      setAuthBusy(false);
    }
  };

  const handleDemoPartnerLogin = async () => {
    setAuthBusy(true);
    setAuthError(null);
    try {
      const res = await partnerFetch<{ token: string; partner: PartnerInfo }>(
        "/api/partner/auth/login",
        null,
        {
          method: "POST",
          body: JSON.stringify({ email: "partner@twiggy.in", password: "Partner@123" }),
        },
      );
      localStorage.setItem(PARTNER_TOKEN_KEY, res.token);
      setPartnerToken(res.token);
      setPartner(res.partner);
      showToast("Signed in as Demo Restaurant Partner!", "ok");
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : "Demo login failed");
    } finally {
      setAuthBusy(false);
    }
  };

  const handlePartnerLogout = () => {
    localStorage.removeItem(PARTNER_TOKEN_KEY);
    setPartnerToken(null);
    setPartner(null);
    setOrders([]);
    setRestaurants([]);
    showToast("Signed out of Partner Hub", "ok");
  };

  const handleOrderAction = async (
    orderId: string,
    action: "accept" | "preparing" | "out_for_delivery" | "delivered" | "reject",
  ) => {
    setBusyOrder(orderId);
    try {
      const updated = await partnerFetch<Order>(
        `/api/partner/orders/${orderId}/action`,
        partnerToken,
        {
          method: "POST",
          body: JSON.stringify({
            action,
            ...(action === "reject" ? { reason: "Rejected by restaurant partner" } : {}),
          }),
        },
      );
      setOrders((prev) => prev.map((o) => (o.order_id === orderId ? updated : o)));
      showToast(`Order ${orderId} → ${updated.status} (pushed live to customer!)`, "ok");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Action failed", "error");
    } finally {
      setBusyOrder(null);
    }
  };

  const handleUseGpsForRest = () => {
    if (!("geolocation" in navigator)) {
      showToast("Geolocation not supported", "warn");
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setRLat(pos.coords.latitude.toFixed(5));
        setRLng(pos.coords.longitude.toFixed(5));
        showToast("Captured live restaurant GPS coordinates!", "ok");
      },
      () => showToast("Could not get GPS permission", "warn"),
    );
  };

  const handleRegisterRestaurant = async (e: React.FormEvent) => {
    e.preventDefault();
    setRegBusy(true);
    try {
      const created = await partnerFetch<PartnerRestaurant>(
        "/api/partner/restaurants",
        partnerToken,
        {
          method: "POST",
          body: JSON.stringify({
            name: rName,
            city: rCity,
            cuisine: rCuisine,
            description: rDesc,
            open_hours: rHours,
            price_band: Number(rBand),
            lat: rLat ? Number(rLat) : undefined,
            lng: rLng ? Number(rLng) : undefined,
            is_open: true,
          }),
        },
      );
      setRestaurants((prev) => [created, ...prev]);
      setDRestId(created.id);
      setRName("");
      showToast(`Restaurant ${created.name} (${created.id}) registered in database!`, "ok");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not register restaurant", "error");
    } finally {
      setRegBusy(false);
    }
  };

  const handleToggleOpen = async (r: PartnerRestaurant) => {
    try {
      const res = await partnerFetch<{ is_open: boolean }>(
        `/api/partner/restaurants/${r.id}/status`,
        partnerToken,
        {
          method: "PATCH",
          body: JSON.stringify({ is_open: !r.is_open }),
        },
      );
      setRestaurants((prev) =>
        prev.map((item) => (item.id === r.id ? { ...item, is_open: res.is_open } : item)),
      );
      showToast(`${r.name} is now ${res.is_open ? "OPEN" : "CLOSED"}`, "ok");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Update failed", "error");
    }
  };

  const handleAddDish = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!dRestId) return;
    setDishBusy(true);
    try {
      const created = await partnerFetch<{ id: string; name: string }>(
        `/api/partner/restaurants/${dRestId}/dishes`,
        partnerToken,
        {
          method: "POST",
          body: JSON.stringify({
            name: dName,
            price: Number(dPrice),
            veg_type: dVeg,
            jain_friendly: dVeg === "veg" ? dJain : false,
            spice_level: Number(dSpice),
            prep_minutes: Number(dPrep),
            allergens: dAllergens,
          }),
        },
      );
      setDName("");
      setDAllergens([]);
      showToast(`Dish ${created.name} (${created.id}) added to menu!`, "ok");
      loadAll();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not add dish", "error");
    } finally {
      setDishBusy(false);
    }
  };

  // Show sleek Partner Login / Register Gate if unauthenticated
  if (authChecking) {
    return (
      <div className="min-h-screen bg-[#F8F8FA]">
        <Navbar />
        <div className="max-w-md mx-auto pt-20 px-4 text-center text-sm font-bold text-gray-500">
          Checking Partner session...
        </div>
      </div>
    );
  }

  if (!partner) {
    return (
      <div className="min-h-screen bg-[#F8F8FA] pb-24">
        <Navbar />
        <main className="max-w-md mx-auto px-4 pt-10">
          <div className="bg-white rounded-3xl shadow-xl border border-gray-100 p-6 sm:p-8 space-y-5">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-[#4C1D95] to-[#6D28D9] text-white flex items-center justify-center shadow-lg">
                <Store className="w-6 h-6" />
              </div>
              <div>
                <h1 className="font-extrabold text-xl text-[#02060C]">Partner Hub Login</h1>
                <p className="text-xs text-gray-500">
                  Manage restaurants, menus &amp; live orders
                </p>
              </div>
            </div>

            <button
              onClick={handleDemoPartnerLogin}
              disabled={authBusy}
              className="w-full py-3 rounded-2xl bg-purple-50 border border-purple-200 text-purple-800 font-extrabold text-sm hover:bg-purple-100 transition disabled:opacity-60"
            >
              ⚡ Quick 1-Click Demo Partner Login (partner@twiggy.in)
            </button>

            <div className="grid grid-cols-2 gap-1 p-1 bg-gray-100 rounded-xl">
              <button
                onClick={() => setAuthMode("login")}
                className={`py-2 rounded-lg text-sm font-bold transition ${
                  authMode === "login" ? "bg-white shadow text-[#02060C]" : "text-gray-500"
                }`}
              >
                Sign In
              </button>
              <button
                onClick={() => setAuthMode("register")}
                className={`py-2 rounded-lg text-sm font-bold transition ${
                  authMode === "register" ? "bg-white shadow text-[#02060C]" : "text-gray-500"
                }`}
              >
                Register Partner
              </button>
            </div>

            <form onSubmit={handlePartnerAuth} className="space-y-3">
              {authMode === "register" && (
                <input
                  required
                  type="text"
                  placeholder="Owner / Manager Name"
                  value={authName}
                  onChange={(e) => setAuthName(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-gray-200 text-base sm:text-sm focus:border-purple-600 focus:outline-none"
                />
              )}
              <input
                required
                type="email"
                placeholder="Partner Email"
                value={authEmail}
                onChange={(e) => setAuthEmail(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-gray-200 text-base sm:text-sm focus:border-purple-600 focus:outline-none"
              />
              <input
                required
                type="password"
                placeholder="Password (min 6 chars)"
                value={authPassword}
                onChange={(e) => setAuthPassword(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-gray-200 text-base sm:text-sm focus:border-purple-600 focus:outline-none"
              />
              {authMode === "register" && (
                <select
                  value={authCity}
                  onChange={(e) => setAuthCity(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl border border-gray-200 text-sm font-semibold"
                >
                  {ALL_CITIES.map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              )}

              {authError && (
                <div className="p-2.5 rounded-xl bg-red-50 border border-red-200 text-xs font-semibold text-red-700">
                  {authError}
                </div>
              )}

              <button
                type="submit"
                disabled={authBusy}
                className="w-full py-3 rounded-xl bg-purple-700 hover:bg-purple-800 text-white font-extrabold text-sm flex items-center justify-center gap-2 transition disabled:opacity-60"
              >
                <Lock className="w-4 h-4" />
                <span>
                  {authBusy
                    ? "Please wait..."
                    : authMode === "login"
                      ? "Sign In to Partner Hub"
                      : "Create Partner Account"}
                </span>
              </button>
            </form>

            <p className="text-[11px] text-center text-gray-400">
              Demo credentials: <strong>partner@twiggy.in</strong> / <strong>Partner@123</strong>
            </p>
          </div>
        </main>
      </div>
    );
  }

  const activeOrdersCount = orders.filter(
    (o) => !["DELIVERED", "CANCELLED"].includes(o.status),
  ).length;

  return (
    <div className="min-h-screen bg-[#F8F8FA] pb-24 md:pb-16">
      <Navbar />

      <main className="max-w-7xl mx-auto px-4 sm:px-6 pt-5 space-y-6">
        {/* Partner Header */}
        <section className="rounded-3xl bg-gradient-to-r from-[#2D1B69] via-[#4C1D95] to-[#6D28D9] text-white p-6 sm:p-8 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-xl">
          <div>
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/15 text-xs font-bold mb-2">
              <Store className="w-3.5 h-3.5" /> Signed in: {partner.name} ({partner.email})
            </div>
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">
              Twiggy Genie <span className="text-amber-300">Partner Dashboard</span>
            </h1>
            <p className="text-sm text-purple-100 mt-1">
              Accept / Reject incoming orders (live SSE updates pushed straight to customer phones) &amp; register new restaurants + menus in PostgreSQL.
            </p>
          </div>
          <div className="flex items-center gap-3 shrink-0 flex-wrap">
            <div className="bg-white/15 rounded-2xl px-4 py-3 text-center">
              <div className="text-2xl font-extrabold text-amber-300">{activeOrdersCount}</div>
              <div className="text-[11px] font-semibold">Live Orders</div>
            </div>
            <div className="bg-white/15 rounded-2xl px-4 py-3 text-center">
              <div className="text-2xl font-extrabold">{restaurants.length}</div>
              <div className="text-[11px] font-semibold">Restaurants</div>
            </div>
            <button
              onClick={handlePartnerLogout}
              className="px-3.5 py-2.5 rounded-xl bg-white/15 hover:bg-red-500/80 text-white text-xs font-bold inline-flex items-center gap-1.5 transition"
            >
              <LogOut className="w-4 h-4" /> Logout
            </button>
          </div>
        </section>

        {/* Tab Bar */}
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="inline-flex p-1 bg-white rounded-2xl border border-gray-200 shadow-sm">
            <button
              onClick={() => setTab("orders")}
              className={`px-4 py-2 rounded-xl text-sm font-extrabold transition ${
                tab === "orders" ? "bg-[#02060C] text-white" : "text-gray-600 hover:bg-gray-50"
              }`}
            >
              Incoming Orders ({orders.length})
            </button>
            <button
              onClick={() => setTab("restaurants")}
              className={`px-4 py-2 rounded-xl text-sm font-extrabold transition ${
                tab === "restaurants" ? "bg-[#02060C] text-white" : "text-gray-600 hover:bg-gray-50"
              }`}
            >
              Register Restaurant &amp; Menu
            </button>
          </div>

          <button
            onClick={loadAll}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white border border-gray-200 text-xs font-bold text-gray-700 hover:bg-gray-50"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Refresh Live
          </button>
        </div>

        {/* TAB 1: Incoming Orders */}
        {tab === "orders" && (
          <section className="space-y-4">
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <div className="flex items-center gap-3 flex-wrap">
                <div className="inline-flex p-1 bg-white rounded-xl border border-gray-200 text-xs font-bold">
                  <button
                    onClick={() => {
                      setMyOnly(true);
                      setSelectedRestId("ALL");
                    }}
                    className={`px-3 py-1.5 rounded-lg transition ${
                      myOnly ? "bg-purple-700 text-white" : "text-gray-600"
                    }`}
                  >
                    My Restaurants Only
                  </button>
                  <button
                    onClick={() => {
                      setMyOnly(false);
                      setSelectedRestId("ALL");
                    }}
                    className={`px-3 py-1.5 rounded-lg transition ${
                      !myOnly ? "bg-purple-700 text-white" : "text-gray-600"
                    }`}
                  >
                    All (Demo)
                  </button>
                </div>

                <select
                  value={selectedRestId}
                  onChange={(e) => setSelectedRestId(e.target.value)}
                  className="px-3.5 py-2 rounded-xl bg-white border border-gray-200 text-sm font-bold"
                >
                  <option value="ALL">
                    {myOnly ? "All My Restaurants" : "All Restaurants"} ({restaurants.length})
                  </option>
                  {restaurants.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.id} — {r.name} ({r.city})
                    </option>
                  ))}
                </select>
              </div>
              <span className="text-xs font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-3 py-1.5 rounded-full">
                ● Auto-refreshing every 5s
              </span>
            </div>

            {loading ? (
              <div className="h-44 rounded-3xl bg-white animate-pulse" />
            ) : myOnly && restaurants.length === 0 ? (
              <div className="bg-white rounded-3xl p-10 text-center border border-purple-200 space-y-3">
                <div className="text-5xl">🏪</div>
                <h3 className="font-extrabold text-lg">No restaurant linked to your account yet</h3>
                <p className="text-sm text-gray-500 max-w-md mx-auto">
                  Register your restaurant first to receive incoming customer orders and manage Accept / Preparing / Delivered status live!
                </p>
                <button
                  onClick={() => setTab("restaurants")}
                  className="px-5 py-2.5 rounded-xl bg-purple-700 text-white font-extrabold text-sm hover:bg-purple-800"
                >
                  + Register My Restaurant
                </button>
              </div>
            ) : orders.length === 0 ? (
              <div className="bg-white rounded-3xl p-12 text-center border border-gray-100">
                <div className="text-5xl mb-3">🧾</div>
                <h3 className="font-extrabold text-lg">No incoming orders yet</h3>
                <p className="text-sm text-gray-500 mt-1">
                  Place an order via the Web App, Genie AI, or Gemini CLI MCP — it will pop in here automatically!
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {orders.map((ord) => {
                  const busy = busyOrder === ord.order_id;
                  return (
                    <div
                      key={ord.order_id}
                      className="bg-white rounded-2xl border border-gray-200 shadow-card p-5 space-y-3"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-extrabold text-base text-[#02060C]">
                              {ord.order_id}
                            </span>
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase ${
                                ord.status === "PLACED"
                                  ? "bg-amber-100 text-amber-800"
                                  : ord.status === "CANCELLED"
                                    ? "bg-red-100 text-red-700"
                                    : ord.status === "DELIVERED"
                                      ? "bg-emerald-100 text-emerald-700"
                                      : "bg-blue-100 text-blue-700"
                              }`}
                            >
                              {ord.status.replace(/_/g, " ")}
                            </span>
                          </div>
                          <div className="text-xs font-bold text-[#FC8019] mt-0.5">
                            {ord.restaurant_name} ({ord.restaurant_id})
                          </div>
                        </div>
                        <div className="text-right">
                          <div className="font-extrabold text-lg text-[#02060C]">₹{ord.total}</div>
                          <div className="text-[10px] font-bold text-gray-500">
                            {ord.payment_method} • {ord.payment_status}
                          </div>
                        </div>
                      </div>

                      <div className="bg-gray-50 rounded-xl p-3 text-xs space-y-1">
                        {ord.items.map((it) => (
                          <div key={it.dish_id} className="flex justify-between">
                            <span className="font-semibold">
                              {it.quantity}× {it.dish_name}
                            </span>
                            <span>₹{it.line_total}</span>
                          </div>
                        ))}
                        <div className="pt-1.5 border-t border-gray-200 text-gray-500">
                          📍 {ord.delivery_address}
                        </div>
                      </div>

                      <div className="flex gap-2 flex-wrap pt-1">
                        {ord.status === "PLACED" && (
                          <>
                            <button
                              disabled={busy}
                              onClick={() => handleOrderAction(ord.order_id, "accept")}
                              className="flex-1 py-2.5 px-3 rounded-xl bg-[#1BA672] text-white text-xs font-extrabold flex items-center justify-center gap-1.5 hover:bg-[#158A5E] disabled:opacity-50"
                            >
                              <CheckCircle2 className="w-4 h-4" /> Accept Order
                            </button>
                            <button
                              disabled={busy}
                              onClick={() => handleOrderAction(ord.order_id, "reject")}
                              className="py-2.5 px-3.5 rounded-xl bg-red-50 text-red-600 border border-red-200 text-xs font-extrabold flex items-center justify-center gap-1 hover:bg-red-100 disabled:opacity-50"
                            >
                              <XCircle className="w-4 h-4" /> Reject
                            </button>
                          </>
                        )}
                        {ord.status === "ACCEPTED" && (
                          <>
                            <button
                              disabled={busy}
                              onClick={() => handleOrderAction(ord.order_id, "preparing")}
                              className="flex-1 py-2.5 px-3 rounded-xl bg-[#FC8019] text-white text-xs font-extrabold flex items-center justify-center gap-1.5 hover:bg-[#E06600] disabled:opacity-50"
                            >
                              <ChefHat className="w-4 h-4" /> Start Preparing
                            </button>
                            <button
                              disabled={busy}
                              onClick={() => handleOrderAction(ord.order_id, "reject")}
                              className="py-2.5 px-3.5 rounded-xl bg-red-50 text-red-600 border border-red-200 text-xs font-extrabold hover:bg-red-100"
                            >
                              Reject
                            </button>
                          </>
                        )}
                        {ord.status === "PREPARING" && (
                          <button
                            disabled={busy}
                            onClick={() => handleOrderAction(ord.order_id, "out_for_delivery")}
                            className="flex-1 py-2.5 px-3 rounded-xl bg-blue-600 text-white text-xs font-extrabold flex items-center justify-center gap-1.5 hover:bg-blue-700 disabled:opacity-50"
                          >
                            <Bike className="w-4 h-4" /> Dispatch (Out for Delivery)
                          </button>
                        )}
                        {ord.status === "OUT_FOR_DELIVERY" && (
                          <button
                            disabled={busy}
                            onClick={() => handleOrderAction(ord.order_id, "delivered")}
                            className="flex-1 py-2.5 px-3 rounded-xl bg-[#1BA672] text-white text-xs font-extrabold flex items-center justify-center gap-1.5 hover:bg-[#158A5E] disabled:opacity-50"
                          >
                            <CheckCircle2 className="w-4 h-4" /> Mark Delivered
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* TAB 2: Register Restaurant & Add Menu Dishes */}
        {tab === "restaurants" && (
          <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <form
              onSubmit={handleRegisterRestaurant}
              className="bg-white rounded-3xl p-6 border border-gray-200 shadow-card space-y-4"
            >
              <div className="flex items-center gap-2 font-extrabold text-lg text-[#02060C]">
                <Store className="w-5 h-5 text-purple-600" /> Register New Restaurant
              </div>

              <input
                required
                type="text"
                placeholder="Restaurant Name (e.g. Bawarchi Kitchen)"
                value={rName}
                onChange={(e) => setRName(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-gray-200 text-base sm:text-sm"
              />

              <div className="grid grid-cols-2 gap-3">
                <select
                  value={rCity}
                  onChange={(e) => setRCity(e.target.value)}
                  className="px-3 py-2.5 rounded-xl border border-gray-200 text-sm font-semibold"
                >
                  {ALL_CITIES.map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
                <select
                  value={rCuisine}
                  onChange={(e) => setRCuisine(e.target.value)}
                  className="px-3 py-2.5 rounded-xl border border-gray-200 text-sm font-semibold"
                >
                  {CUISINES.map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              </div>

              <input
                type="text"
                placeholder="Description"
                value={rDesc}
                onChange={(e) => setRDesc(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-gray-200 text-sm"
              />

              <div className="grid grid-cols-2 gap-3">
                <input
                  type="text"
                  placeholder="Open Hours (10:00-23:00)"
                  value={rHours}
                  onChange={(e) => setRHours(e.target.value)}
                  className="px-3 py-2.5 rounded-xl border border-gray-200 text-sm"
                />
                <select
                  value={rBand}
                  onChange={(e) => setRBand(Number(e.target.value))}
                  className="px-3 py-2.5 rounded-xl border border-gray-200 text-sm"
                >
                  <option value={1}>₹ Budget</option>
                  <option value={2}>₹₹ Mid-Range</option>
                  <option value={3}>₹₹₹ Premium</option>
                  <option value={4}>₹₹₹₹ Fine Dining</option>
                </select>
              </div>

              <div className="flex items-center gap-2">
                <input
                  type="text"
                  placeholder="Lat (optional)"
                  value={rLat}
                  onChange={(e) => setRLat(e.target.value)}
                  className="flex-1 px-3 py-2 rounded-xl border border-gray-200 text-xs font-mono"
                />
                <input
                  type="text"
                  placeholder="Lng (optional)"
                  value={rLng}
                  onChange={(e) => setRLng(e.target.value)}
                  className="flex-1 px-3 py-2 rounded-xl border border-gray-200 text-xs font-mono"
                />
                <button
                  type="button"
                  onClick={handleUseGpsForRest}
                  className="px-3 py-2 rounded-xl bg-emerald-50 text-[#1BA672] text-xs font-bold inline-flex items-center gap-1 shrink-0"
                >
                  <LocateFixed className="w-3.5 h-3.5" /> GPS
                </button>
              </div>

              <button
                type="submit"
                disabled={regBusy}
                className="w-full py-3 rounded-xl bg-purple-700 hover:bg-purple-800 text-white font-extrabold text-sm transition"
              >
                {regBusy ? "Registering..." : "+ Register Restaurant in Database"}
              </button>
            </form>

            <form
              onSubmit={handleAddDish}
              className="bg-white rounded-3xl p-6 border border-gray-200 shadow-card space-y-4"
            >
              <div className="flex items-center gap-2 font-extrabold text-lg text-[#02060C]">
                <UtensilsCrossed className="w-5 h-5 text-[#FC8019]" /> Add Dish to Restaurant Menu
              </div>

              <select
                value={dRestId}
                onChange={(e) => setDRestId(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl border border-gray-200 text-sm font-semibold"
              >
                {restaurants.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.id} — {r.name} ({r.city})
                  </option>
                ))}
              </select>

              <input
                required
                type="text"
                placeholder="Dish Name (e.g. Hyderabadi Dum Biryani)"
                value={dName}
                onChange={(e) => setDName(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-gray-200 text-base sm:text-sm"
              />

              <div className="grid grid-cols-3 gap-2">
                <input
                  required
                  type="number"
                  min={10}
                  value={dPrice}
                  onChange={(e) => setDPrice(Number(e.target.value))}
                  placeholder="Price ₹"
                  className="px-3 py-2 rounded-xl border border-gray-200 text-sm font-bold"
                />
                <select
                  value={dVeg}
                  onChange={(e) => setDVeg(e.target.value as "veg" | "egg" | "nonveg")}
                  className="px-2.5 py-2 rounded-xl border border-gray-200 text-sm font-semibold"
                >
                  <option value="veg">Veg</option>
                  <option value="egg">Egg</option>
                  <option value="nonveg">Non-Veg</option>
                </select>
                <input
                  type="number"
                  min={5}
                  max={90}
                  value={dPrep}
                  onChange={(e) => setDPrep(Number(e.target.value))}
                  placeholder="Prep mins"
                  className="px-3 py-2 rounded-xl border border-gray-200 text-sm"
                />
              </div>

              <div className="flex items-center justify-between gap-3 text-xs font-bold text-gray-600">
                <label className="inline-flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={dJain}
                    disabled={dVeg !== "veg"}
                    onChange={(e) => setDJain(e.target.checked)}
                  />
                  Jain Friendly
                </label>
                <label className="inline-flex items-center gap-2">
                  Spice ({dSpice}/5):
                  <input
                    type="range"
                    min={0}
                    max={5}
                    value={dSpice}
                    onChange={(e) => setDSpice(Number(e.target.value))}
                  />
                </label>
              </div>

              <div>
                <div className="text-xs font-bold text-gray-500 mb-1.5">Allergens (if any)</div>
                <div className="flex flex-wrap gap-1.5">
                  {ALL_ALLERGENS.map((a) => {
                    const active = dAllergens.includes(a.id);
                    return (
                      <button
                        type="button"
                        key={a.id}
                        onClick={() =>
                          setDAllergens((prev) =>
                            active ? prev.filter((x) => x !== a.id) : [...prev, a.id],
                          )
                        }
                        className={`px-2.5 py-1 rounded-full text-xs font-bold border ${
                          active
                            ? "bg-red-600 text-white border-red-600"
                            : "bg-white text-gray-600 border-gray-200"
                        }`}
                      >
                        {a.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <button
                type="submit"
                disabled={dishBusy}
                className="w-full py-3 rounded-xl bg-[#FC8019] hover:bg-[#E06600] text-white font-extrabold text-sm flex items-center justify-center gap-1.5 transition"
              >
                <Plus className="w-4 h-4" />
                {dishBusy ? "Adding..." : "Add Dish to Menu"}
              </button>
            </form>

            <div className="lg:col-span-2 bg-white rounded-3xl p-6 border border-gray-200 shadow-card">
              <h3 className="font-extrabold text-base mb-3">
                Manage Restaurant Open/Closed Status (Live)
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 max-h-96 overflow-y-auto pr-1">
                {restaurants.slice(0, 30).map((r) => (
                  <div
                    key={r.id}
                    className="p-3 rounded-2xl border border-gray-100 bg-gray-50 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="font-bold text-sm truncate">
                        {r.name} <span className="text-[10px] text-gray-400">({r.id})</span>
                      </div>
                      <div className="text-[11px] text-gray-500">
                        {r.city} • {r.dish_count} dishes • {r.active_orders} live
                      </div>
                    </div>
                    <button
                      onClick={() => handleToggleOpen(r)}
                      className={`px-2.5 py-1 rounded-full text-[10px] font-extrabold uppercase shrink-0 ${
                        r.is_open
                          ? "bg-emerald-100 text-emerald-700"
                          : "bg-red-100 text-red-700"
                      }`}
                    >
                      {r.is_open ? "OPEN" : "CLOSED"}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </section>
        )}
      </main>
    </div>
  );
};
