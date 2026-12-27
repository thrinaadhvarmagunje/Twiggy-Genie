import React, { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  Check,
  Copy,
  CreditCard,
  Heart,
  KeyRound,
  LocateFixed,
  LogOut,
  MapPin,
  Plus,
  Settings,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Trash2,
} from "lucide-react";
import { Navbar } from "../components/Navbar";
import { OrderTrackingCard } from "../components/OrderTrackingCard";
import { useAuth } from "../context/AuthContext";
import { useCart } from "../context/CartContext";
import { apiFetch } from "../lib/api";
import { ALL_ALLERGENS, ALL_CITIES } from "../lib/cuisineArt";
import type { Order, UserAddress, UsualPreference } from "../lib/types";

type AccountTab = "orders" | "safety" | "favourites" | "payments" | "addresses" | "settings";

interface McpTokenItem {
  id: string;
  label: string;
  revoked?: boolean;
  created_at: string;
  revoked_at: string | null;
}

interface AccountPageProps {
  defaultTab?: AccountTab;
}

const SwiggyEmptyMascot: React.FC = () => (
  <svg
    width="170"
    height="112"
    viewBox="0 0 170 112"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className="mx-auto my-3"
    aria-hidden="true"
  >
    {/* Subtle tabletop line */}
    <line x1="10" y1="88" x2="160" y2="88" stroke="#D1D5DB" strokeWidth="1.5" strokeLinecap="round" />
    {/* Cute rounded mascot peeking over table */}
    <path
      d="M58 88V58C58 43 68 35 80 35C86 35 90 38 94 42L101 31C104 27 109 30 109 37V88"
      fill="#FFFFFF"
      stroke="#9CA3AF"
      strokeWidth="2"
      strokeLinejoin="round"
    />
    {/* Left ear */}
    <path
      d="M62 47L66 31C68 27 73 29 76 36"
      fill="#FFFFFF"
      stroke="#9CA3AF"
      strokeWidth="2"
      strokeLinejoin="round"
    />
    {/* Cool shades */}
    <path d="M58 59H100" stroke="#4B5563" strokeWidth="2.5" />
    <path
      d="M61 59H75V63C75 67 72 69 68 69C64 69 61 67 61 63V59Z"
      fill="#4B5563"
    />
    <path
      d="M79 59H93V63C93 67 90 69 86 69C82 69 79 67 79 63V59Z"
      fill="#4B5563"
    />
    {/* Glint on sunglasses */}
    <path d="M64 61L68 65" stroke="#FFFFFF" strokeWidth="1.3" strokeLinecap="round" opacity="0.65" />
    <path d="M82 61L86 65" stroke="#FFFFFF" strokeWidth="1.3" strokeLinecap="round" opacity="0.65" />
    {/* Little neutral smirk */}
    <path d="M72 76C74 74 77 74 79 76" stroke="#6B7280" strokeWidth="1.8" strokeLinecap="round" />
    {/* Tiny paw resting on edge */}
    <path
      d="M66 88C66 83 70 81 71 84V93C71 96 66 96 66 92V88Z"
      fill="#FFFFFF"
      stroke="#9CA3AF"
      strokeWidth="1.8"
    />
  </svg>
);

const TABS: { id: AccountTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: "orders", label: "Orders", icon: ShoppingBag },
  { id: "safety", label: "Genie Safety", icon: ShieldCheck },
  { id: "favourites", label: "Favourites", icon: Heart },
  { id: "payments", label: "Payments", icon: CreditCard },
  { id: "addresses", label: "Addresses", icon: MapPin },
  { id: "settings", label: "Settings", icon: Settings },
];

export const AccountPage: React.FC<AccountPageProps> = ({ defaultTab = "orders" }) => {
  const {
    user,
    token,
    city,
    liveCoords,
    gpsLoading,
    enableLiveLocation,
    updateProfile,
    refreshProfile,
    logout,
    openAuthModal,
  } = useAuth();
  const { addToCart, showToast } = useCart();
  const [searchParams, setSearchParams] = useSearchParams();

  const paramTab = searchParams.get("tab") as AccountTab | null;
  const activeTab: AccountTab =
    paramTab && TABS.some((t) => t.id === paramTab) ? paramTab : defaultTab;

  const setActiveTab = (next: AccountTab) => {
    setSearchParams({ tab: next }, { replace: true });
  };

  // Orders & favourites state
  const [orders, setOrders] = useState<Order[]>([]);
  const [ordersLoading, setOrdersLoading] = useState(true);
  const [usuals, setUsuals] = useState<UsualPreference[]>([]);

  // Profile form state
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [addressLabel, setAddressLabel] = useState<"Home" | "Work" | "Other">("Home");
  const [editCity, setEditCity] = useState(city);
  const [address, setAddress] = useState("");
  const [diet, setDiet] = useState<"veg" | "jain" | "eggetarian" | "nonveg">("veg");
  const [allergens, setAllergens] = useState<string[]>([]);
  const [budget, setBudget] = useState(500);
  const [saving, setSaving] = useState(false);

  // Multiple Saved Addresses state
  const [savedAddresses, setSavedAddresses] = useState<UserAddress[]>([]);
  const [addrLoading, setAddrLoading] = useState(false);
  const [showAddAddr, setShowAddAddr] = useState(false);
  const [newAddrLabel, setNewAddrLabel] = useState<"Home" | "Work" | "Other">("Work");
  const [newAddrName, setNewAddrName] = useState("");
  const [newAddrPhone, setNewAddrPhone] = useState("");
  const [newAddrCity, setNewAddrCity] = useState(city);
  const [newAddrText, setNewAddrText] = useState("");
  const [newAddrDefault, setNewAddrDefault] = useState(false);
  const [addrBusy, setAddrBusy] = useState(false);

  // MCP PAT state
  const [mcpTokens, setMcpTokens] = useState<McpTokenItem[]>([]);
  const [newTokenVal, setNewTokenVal] = useState<string | null>(null);
  const [tokenLabel, setTokenLabel] = useState("Gemini CLI");
  const [tokenBusy, setTokenBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!user) {
      setOrdersLoading(false);
      return;
    }
    setName(user.name);
    setPhone(user.phone || "");
    setAddressLabel(
      user.address_label === "Work" || user.address_label === "Other"
        ? user.address_label
        : "Home",
    );
    setEditCity(user.city);
    setAddress(user.address_text);
    setDiet(user.diet);
    setAllergens(user.allergens || []);
    setBudget(user.default_budget);

    setOrdersLoading(true);
    apiFetch<{ orders: Order[] }>("/api/orders")
      .then((res) => setOrders(res.orders || []))
      .catch(() => setOrders([]))
      .finally(() => setOrdersLoading(false));

    apiFetch<{ usuals: UsualPreference[] }>("/api/preferences/usual")
      .then((res) => setUsuals(res.usuals || []))
      .catch(() => setUsuals([]));
  }, [user]);

  const loadSavedAddresses = () => {
    if (!user) return;
    setAddrLoading(true);
    apiFetch<{ addresses: UserAddress[] }>("/api/addresses")
      .then((res) => setSavedAddresses(res.addresses || []))
      .catch(() => setSavedAddresses([]))
      .finally(() => setAddrLoading(false));
  };

  useEffect(() => {
    if (user && activeTab === "addresses") {
      loadSavedAddresses();
      setNewAddrName((prev) => prev || user.name || "");
      setNewAddrPhone((prev) => prev || user.phone || "");
      setNewAddrCity(user.city || city);
    }
  }, [user, activeTab]);

  const handleAddAddress = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newAddrText.trim() || newAddrText.trim().length < 5) {
      showToast("Please enter a valid full delivery address (min 5 chars).", "warn");
      return;
    }
    setAddrBusy(true);
    try {
      await apiFetch<UserAddress>("/api/addresses", {
        method: "POST",
        body: JSON.stringify({
          label: newAddrLabel,
          recipient_name: newAddrName.trim() || user?.name || "",
          phone: newAddrPhone.trim(),
          city: newAddrCity,
          address_text: newAddrText.trim(),
          lat: liveCoords?.lat,
          lng: liveCoords?.lng,
          is_default: newAddrDefault,
        }),
      });
      setNewAddrText("");
      setNewAddrDefault(false);
      setShowAddAddr(false);
      loadSavedAddresses();
      await refreshProfile();
      showToast(`Saved "${newAddrLabel}" address!`, "ok");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not add address", "error");
    } finally {
      setAddrBusy(false);
    }
  };

  const handleSetDefaultAddress = async (id: string) => {
    try {
      await apiFetch(`/api/addresses/${encodeURIComponent(id)}/default`, { method: "POST" });
      loadSavedAddresses();
      await refreshProfile();
      showToast("Default delivery address updated!", "ok");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not set default", "error");
    }
  };

  const handleDeleteAddress = async (id: string) => {
    try {
      await apiFetch(`/api/addresses/${encodeURIComponent(id)}`, { method: "DELETE" });
      loadSavedAddresses();
      await refreshProfile();
      showToast("Address removed.", "ok");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not delete address", "error");
    }
  };

  const loadTokens = () => {
    if (!user) return;
    apiFetch<{ tokens: McpTokenItem[] }>("/api/auth/mcp-tokens")
      .then((res) => setMcpTokens(res.tokens || []))
      .catch(() => setMcpTokens([]));
  };

  useEffect(() => {
    if (user && activeTab === "settings") {
      loadTokens();
    }
  }, [user, activeTab]);

  const toggleAllergen = (id: string) => {
    setAllergens((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const handleSaveProfile = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setSaving(true);
    try {
      await updateProfile({
        name,
        phone: phone.trim(),
        address_label: addressLabel,
        city: editCity,
        address_text: address,
        diet,
        allergens,
        default_budget: Number(budget),
      });
      showToast("Saved successfully!", "ok");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not save profile", "error");
    } finally {
      setSaving(false);
    }
  };

  const handleCreateMcpToken = async () => {
    setTokenBusy(true);
    try {
      const res = await apiFetch<{ token: string }>("/api/auth/mcp-token", {
        method: "POST",
        body: JSON.stringify({ label: tokenLabel.trim() || "External AI Client" }),
      });
      setNewTokenVal(res.token);
      navigator.clipboard?.writeText(res.token).catch(() => {});
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
      showToast("Permanent revocable MCP token created & copied!", "ok");
      loadTokens();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Token generation failed", "error");
    } finally {
      setTokenBusy(false);
    }
  };

  const handleRevokeToken = async (id: string) => {
    try {
      await apiFetch(`/api/auth/mcp-tokens/${encodeURIComponent(id)}`, { method: "DELETE" });
      showToast("MCP token revoked immediately.", "ok");
      loadTokens();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not revoke token", "error");
    }
  };

  return (
    <div className="min-h-screen bg-[#37718E] pb-24 md:pb-12 flex flex-col">
      <Navbar variant="account" />

      {/* Centered Swiggy My Account White Shell inside deep teal-blue #37718E backdrop */}
      <div className="flex-1 w-full max-w-[1200px] mx-auto px-0 sm:px-6 pt-0 sm:pt-7">
        {/* Optional compact user strip on desktop inside blue header (subtle, matches Swiggy aesthetic) */}
        {user && (
          <div className="hidden sm:flex items-center justify-between text-white pb-5 px-1">
            <div>
              <h1 className="text-[28px] font-extrabold tracking-tight leading-tight">
                {user.name}
              </h1>
              <div className="text-sm text-white/85 font-medium mt-0.5">
                {user.email} • {user.city} • {user.diet.toUpperCase()}
              </div>
            </div>
            <Link
              to="/genie"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-white/50 hover:bg-white/10 text-white text-xs font-extrabold uppercase tracking-wider transition"
            >
              <Sparkles className="w-3.5 h-3.5" /> Order with Genie
            </Link>
          </div>
        )}

        <div className="bg-white sm:shadow-md min-h-[560px] flex flex-col md:flex-row">
          {/* Left Light Gray Sidebar (#EDF1F7) — horizontal strip on mobile */}
          <aside className="bg-[#EDF1F7] md:w-[260px] shrink-0 md:py-7 md:pl-6 overflow-x-auto hide-scrollbar">
            <nav className="flex md:flex-col min-w-max md:min-w-0">
              {TABS.map((t) => {
                const Icon = t.icon;
                const active = activeTab === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setActiveTab(t.id)}
                    className={`flex items-center gap-3.5 px-5 md:px-6 py-4 md:py-5 text-left text-[14px] md:text-[15px] transition whitespace-nowrap ${
                      active
                        ? "bg-white text-[#02060C] font-bold"
                        : "text-[#535665] hover:text-[#02060C] font-semibold"
                    }`}
                  >
                    <span
                      className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 transition ${
                        active ? "bg-[#282C3F] text-white" : "bg-[#7E808C] text-white"
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                    </span>
                    <span>{t.label}</span>
                  </button>
                );
              })}
            </nav>
          </aside>

          {/* Right White Content Panel */}
          <main className="flex-1 p-6 sm:p-10 md:p-12 min-w-0">
            {!user ? (
              <div className="max-w-md mx-auto text-center py-14 space-y-4">
                <div className="font-handwriting text-2xl sm:text-[26px] text-[#FC8019]">
                  Sign in to access your Twiggy Genie account.
                </div>
                <SwiggyEmptyMascot />
                <h2 className="font-extrabold text-xl text-[#282C3F]">Not Signed In</h2>
                <p className="text-sm text-[#686B78]">
                  View live order tracking, diet &amp; allergen guardrails, saved addresses, and
                  revocable MCP tokens.
                </p>
                <button
                  onClick={openAuthModal}
                  className="mt-2 px-7 py-3 rounded-lg bg-[#FC8019] hover:bg-[#E06600] text-white font-extrabold text-sm uppercase tracking-wide transition"
                >
                  Sign In / Sign Up
                </button>
              </div>
            ) : activeTab === "orders" ? (
              ordersLoading ? (
                <div className="space-y-4">
                  <div className="h-44 rounded-2xl bg-gray-100 animate-pulse" />
                  <div className="h-44 rounded-2xl bg-gray-100 animate-pulse" />
                </div>
              ) : orders.length === 0 ? (
                /* Exact Swiggy My Account Empty Orders Screen */
                <div className="flex flex-col items-center justify-center text-center py-12 sm:py-16">
                  <p className="font-handwriting text-[26px] sm:text-[30px] text-[#FC8019] leading-snug">
                    Your orders with Twiggy will be listed here.
                  </p>
                  <SwiggyEmptyMascot />
                  <p className="font-handwriting text-[22px] sm:text-[25px] text-[#FC8019] mt-1">
                    Go ahead and find some awesome restaurants near you...
                  </p>
                  <h2 className="font-extrabold text-[19px] text-[#282C3F] mt-4">No Orders</h2>
                  <p className="text-sm text-[#686B78] mt-1">
                    You haven&apos;t placed any order yet.
                  </p>
                  <Link
                    to="/"
                    className="mt-6 px-6 py-2.5 rounded-lg bg-[#FC8019] hover:bg-[#E06600] text-white font-extrabold text-xs uppercase tracking-wider transition"
                  >
                    Browse Restaurants
                  </Link>
                </div>
              ) : (
                <div className="space-y-5">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <h2 className="font-extrabold text-xl text-[#282C3F]">Past &amp; Live Orders</h2>
                      <p className="text-xs text-[#686B78] mt-0.5">
                        Real-time WebSocket &amp; Redis Pub/Sub tracking (rider appears once restaurant accepts)
                      </p>
                    </div>
                    <Link
                      to="/genie"
                      className="px-4 py-2 rounded-lg bg-[#FC8019] text-white text-xs font-extrabold hover:bg-[#E06600] shrink-0"
                    >
                      Order Again
                    </Link>
                  </div>
                  {orders.map((ord) => (
                    <OrderTrackingCard
                      key={ord.order_id}
                      initialOrder={ord}
                      onUpdated={(next) =>
                        setOrders((prev) =>
                          prev.map((o) => (o.order_id === next.order_id ? next : o)),
                        )
                      }
                    />
                  ))}
                </div>
              )
            ) : activeTab === "safety" ? (
              <form onSubmit={handleSaveProfile} className="max-w-xl space-y-5">
                <div>
                  <h2 className="font-extrabold text-xl text-[#282C3F]">
                    Genie Safety &amp; Diet Guardrails
                  </h2>
                  <p className="text-xs text-[#686B78] mt-1">
                    Enforced strictly in backend code on every REST API &amp; MCP tool call — never
                    relying on prompt wording alone.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-bold text-[#535665] mb-1.5">
                      Diet Preference
                    </label>
                    <select
                      value={diet}
                      onChange={(e) =>
                        setDiet(e.target.value as "veg" | "jain" | "eggetarian" | "nonveg")
                      }
                      className="w-full px-3.5 py-2.5 rounded-lg border border-gray-300 text-sm font-semibold focus:border-[#FC8019] focus:outline-none"
                    >
                      <option value="veg">Pure Veg</option>
                      <option value="jain">Jain</option>
                      <option value="eggetarian">Eggetarian</option>
                      <option value="nonveg">Non-Veg</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-[#535665] mb-1.5">
                      Default Budget (₹)
                    </label>
                    <input
                      type="number"
                      min={50}
                      max={50000}
                      value={budget}
                      onChange={(e) => setBudget(Number(e.target.value))}
                      className="w-full px-3.5 py-2.5 rounded-lg border border-gray-300 text-sm font-bold focus:border-[#FC8019] focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#535665] mb-2">
                    Blocked Allergens (Strictly Filtered)
                  </label>
                  <div className="flex flex-wrap gap-2">
                    {ALL_ALLERGENS.map((a) => (
                      <button
                        type="button"
                        key={a.id}
                        onClick={() => toggleAllergen(a.id)}
                        className={`px-3.5 py-1.5 rounded-full text-xs font-bold border transition ${
                          allergens.includes(a.id)
                            ? "bg-red-600 text-white border-red-600"
                            : "bg-white text-[#535665] border-gray-300 hover:border-gray-500"
                        }`}
                      >
                        {a.label}
                      </button>
                    ))}
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={saving}
                  className="px-6 py-2.5 rounded-lg bg-[#1BA672] hover:bg-[#158A5E] text-white font-extrabold text-sm transition"
                >
                  {saving ? "Saving..." : "Save Safety Profile"}
                </button>
              </form>
            ) : activeTab === "favourites" ? (
              <div className="space-y-4">
                <div>
                  <h2 className="font-extrabold text-xl text-[#282C3F]">
                    Your Usuals &amp; Favourites
                  </h2>
                  <p className="text-xs text-[#686B78] mt-1">
                    Automatically learned from your past Twiggy Genie orders for 1-tap reordering.
                  </p>
                </div>
                {usuals.length === 0 ? (
                  <div className="text-center py-12 border border-dashed border-gray-200 rounded-xl">
                    <Heart className="w-8 h-8 text-gray-300 mx-auto mb-2" />
                    <p className="font-handwriting text-2xl text-[#FC8019]">
                      Your favourite dishes will appear here after your first order!
                    </p>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    {usuals.map((u) => (
                      <div
                        key={`${u.restaurant_id}-${u.dish_id}`}
                        className="border border-gray-200 rounded-xl p-4 flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <div className="text-[10px] font-bold uppercase text-[#FC8019]">
                            Ordered {u.times_ordered}×
                          </div>
                          <div className="font-bold text-sm text-[#282C3F] truncate">
                            {u.dish_name}
                          </div>
                          <div className="text-xs text-[#686B78] truncate">
                            {u.restaurant_name}
                          </div>
                          <div className="text-xs font-extrabold mt-1">₹{u.unit_price}</div>
                        </div>
                        <button
                          onClick={() => addToCart(u.dish_id, 1)}
                          className="px-3.5 py-2 rounded-lg border border-[#1BA672] text-[#1BA672] hover:bg-emerald-50 font-extrabold text-xs shrink-0"
                        >
                          ADD
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ) : activeTab === "payments" ? (
              <div className="max-w-lg space-y-4">
                <h2 className="font-extrabold text-xl text-[#282C3F]">Payments</h2>
                <div className="border border-gray-200 rounded-xl p-5 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-extrabold text-sm text-[#282C3F]">Razorpay UPI</span>
                    <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-[#1BA672] text-[10px] font-extrabold uppercase">
                      Supported
                    </span>
                  </div>
                  <p className="text-xs text-[#686B78]">
                    Instant UPI Checkout (Google Pay, PhonePe, Paytm, BHIM) verified server-side
                    with HMAC-SHA256 signatures, with zero-config Sandbox fallback.
                  </p>
                </div>
                <div className="border border-gray-200 rounded-xl p-5 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-extrabold text-sm text-[#282C3F]">
                      Cash / Pay on Delivery (COD)
                    </span>
                    <span className="px-2 py-0.5 rounded-full bg-orange-50 text-[#FC8019] text-[10px] font-extrabold uppercase">
                      Always Available
                    </span>
                  </div>
                  <p className="text-xs text-[#686B78]">
                    Twiggy Genie always asks whether you prefer UPI or Pay on Delivery before
                    confirming any order.
                  </p>
                </div>
              </div>
            ) : activeTab === "addresses" ? (
              <div className="max-w-2xl space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="font-extrabold text-xl text-[#282C3F]">Manage Addresses</h2>
                    <p className="text-xs text-[#686B78] mt-1">
                      Save multiple addresses (Home, Work, Hostel, etc.) and choose one before placing orders.
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={gpsLoading}
                      onClick={async () => {
                        const err = await enableLiveLocation();
                        if (err) showToast(err, "warn");
                        else showToast("Live GPS updated!", "ok");
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-50 text-[#1BA672] border border-emerald-200 text-xs font-extrabold hover:bg-emerald-100 shrink-0"
                    >
                      <LocateFixed className={`w-3.5 h-3.5 ${gpsLoading ? "animate-spin" : ""}`} />
                      {gpsLoading ? "Detecting..." : "Use Live GPS"}
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowAddAddr((v) => !v)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#FC8019] hover:bg-[#E06600] text-white text-xs font-extrabold shrink-0 transition"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      {showAddAddr ? "Close Form" : "Add New Address"}
                    </button>
                  </div>
                </div>

                {liveCoords && (
                  <div className="text-xs font-semibold text-[#1BA672] bg-emerald-50 px-3.5 py-2 rounded-lg">
                    Live coordinates active: {liveCoords.lat.toFixed(4)}, {liveCoords.lng.toFixed(4)}
                  </div>
                )}

                {/* Saved Addresses Cards */}
                {addrLoading ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="h-32 rounded-xl bg-gray-100 animate-pulse" />
                    <div className="h-32 rounded-xl bg-gray-100 animate-pulse" />
                  </div>
                ) : savedAddresses.length > 0 ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    {savedAddresses.map((addr) => {
                      const icon =
                        addr.label === "Home" ? "🏠" : addr.label === "Work" ? "💼" : "📍";
                      return (
                        <div
                          key={addr.id}
                          className={`rounded-xl border-2 p-4 space-y-2 transition ${
                            addr.is_default
                              ? "border-[#1BA672] bg-emerald-50/40"
                              : "border-gray-200 bg-white hover:border-gray-300"
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-extrabold text-sm text-[#282C3F]">
                              {icon} {addr.label}
                            </span>
                            {addr.is_default && (
                              <span className="px-2 py-0.5 rounded-full bg-[#1BA672] text-white text-[10px] font-extrabold uppercase">
                                Default
                              </span>
                            )}
                          </div>
                          <div className="text-xs text-[#535665] leading-relaxed">
                            {addr.address_text}
                          </div>
                          <div className="text-[11px] font-semibold text-[#686B78]">
                            {addr.city}
                            {addr.recipient_name ? ` • ${addr.recipient_name}` : ""}
                            {addr.phone ? ` • ${addr.phone}` : ""}
                          </div>
                          <div className="flex items-center gap-2 pt-1.5 border-t border-gray-100">
                            {!addr.is_default && (
                              <button
                                type="button"
                                onClick={() => handleSetDefaultAddress(addr.id)}
                                className="px-3 py-1 rounded-md bg-[#282C3F] hover:bg-[#02060C] text-white text-[11px] font-extrabold transition"
                              >
                                Set Default
                              </button>
                            )}
                            {savedAddresses.length > 1 && (
                              <button
                                type="button"
                                onClick={() => handleDeleteAddress(addr.id)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-red-600 hover:bg-red-50 text-[11px] font-bold transition ml-auto"
                              >
                                <Trash2 className="w-3 h-3" /> Delete
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="text-center py-8 border border-dashed border-gray-200 rounded-xl text-xs text-[#686B78]">
                    No saved addresses yet. Click <strong>Add New Address</strong> to save your Home or Work location!
                  </div>
                )}

                {/* + Add New Address Form */}
                {showAddAddr && (
                  <form
                    onSubmit={handleAddAddress}
                    className="rounded-2xl border-2 border-orange-200 bg-orange-50/40 p-5 space-y-4"
                  >
                    <h3 className="font-extrabold text-sm text-[#282C3F]">
                      Add a New Delivery Address
                    </h3>
                    <div>
                      <label className="block text-xs font-bold text-[#535665] mb-1.5">
                        Save As
                      </label>
                      <div className="flex gap-2">
                        {(["Home", "Work", "Other"] as const).map((lbl) => (
                          <button
                            type="button"
                            key={lbl}
                            onClick={() => setNewAddrLabel(lbl)}
                            className={`px-4 py-1.5 rounded-full text-xs font-extrabold border transition ${
                              newAddrLabel === lbl
                                ? "bg-[#282C3F] text-white border-[#282C3F]"
                                : "bg-white text-[#535665] border-gray-300 hover:border-gray-500"
                            }`}
                          >
                            {lbl === "Home" ? "🏠 Home" : lbl === "Work" ? "💼 Work" : "📍 Other"}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                      <div>
                        <label className="block text-xs font-bold text-[#535665] mb-1">
                          Recipient Name
                        </label>
                        <input
                          type="text"
                          required
                          value={newAddrName}
                          onChange={(e) => setNewAddrName(e.target.value)}
                          placeholder="Full name for delivery"
                          className="w-full px-3.5 py-2 rounded-lg bg-white border border-gray-300 text-sm font-medium focus:border-[#FC8019] focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-[#535665] mb-1">
                          Mobile Number
                        </label>
                        <input
                          type="tel"
                          value={newAddrPhone}
                          onChange={(e) => setNewAddrPhone(e.target.value)}
                          placeholder="+91 98765 43210"
                          className="w-full px-3.5 py-2 rounded-lg bg-white border border-gray-300 text-sm font-medium focus:border-[#FC8019] focus:outline-none"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-[#535665] mb-1">City</label>
                      <select
                        value={newAddrCity}
                        onChange={(e) => setNewAddrCity(e.target.value)}
                        className="w-full px-3.5 py-2 rounded-lg bg-white border border-gray-300 text-sm font-semibold"
                      >
                        {ALL_CITIES.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-[#535665] mb-1">
                        Full Delivery Address
                      </label>
                      <textarea
                        rows={2}
                        required
                        value={newAddrText}
                        onChange={(e) => setNewAddrText(e.target.value)}
                        placeholder="Flat / Door No, Street, Area, Landmark..."
                        className="w-full px-3.5 py-2 rounded-lg bg-white border border-gray-300 text-sm focus:border-[#FC8019] focus:outline-none"
                      />
                    </div>

                    <label className="flex items-center gap-2 text-xs font-bold text-[#535665] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={newAddrDefault}
                        onChange={(e) => setNewAddrDefault(e.target.checked)}
                        className="rounded border-gray-300 accent-[#FC8019]"
                      />
                      Set as my default delivery address
                    </label>

                    <div className="flex gap-2">
                      <button
                        type="submit"
                        disabled={addrBusy}
                        className="px-6 py-2.5 rounded-lg bg-[#FC8019] hover:bg-[#E06600] text-white font-extrabold text-xs uppercase tracking-wide transition disabled:opacity-60"
                      >
                        {addrBusy ? "Saving..." : "Save New Address"}
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowAddAddr(false)}
                        className="px-4 py-2.5 rounded-lg bg-white border border-gray-300 text-[#535665] font-bold text-xs"
                      >
                        Cancel
                      </button>
                    </div>
                  </form>
                )}

                {/* Quick Edit Current Default Profile Address */}
                <form
                  onSubmit={handleSaveProfile}
                  className="pt-4 border-t border-gray-200 space-y-4"
                >
                  <div className="text-xs font-extrabold uppercase tracking-wide text-[#686B78]">
                    Update Default Contact &amp; Primary Address
                  </div>
                  <div className="flex gap-2">
                    {(["Home", "Work", "Other"] as const).map((lbl) => (
                      <button
                        type="button"
                        key={lbl}
                        onClick={() => setAddressLabel(lbl)}
                        className={`px-3.5 py-1 rounded-full text-xs font-extrabold border transition ${
                          addressLabel === lbl
                            ? "bg-[#282C3F] text-white border-[#282C3F]"
                            : "bg-white text-[#535665] border-gray-300 hover:border-gray-500"
                        }`}
                      >
                        {lbl === "Home" ? "🏠 Home" : lbl === "Work" ? "💼 Work" : "📍 Other"}
                      </button>
                    ))}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <input
                      type="text"
                      required
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Recipient Name"
                      className="w-full px-3.5 py-2 rounded-lg border border-gray-300 text-sm font-medium focus:border-[#FC8019] focus:outline-none"
                    />
                    <input
                      type="tel"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="Mobile Number (+91 ...)"
                      className="w-full px-3.5 py-2 rounded-lg border border-gray-300 text-sm font-medium focus:border-[#FC8019] focus:outline-none"
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                    <select
                      value={editCity}
                      onChange={(e) => setEditCity(e.target.value)}
                      className="px-3.5 py-2 rounded-lg border border-gray-300 text-sm font-semibold"
                    >
                      {ALL_CITIES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                    <input
                      type="text"
                      value={address}
                      onChange={(e) => setAddress(e.target.value)}
                      placeholder="Primary delivery address"
                      className="sm:col-span-2 px-3.5 py-2 rounded-lg border border-gray-300 text-sm focus:border-[#FC8019] focus:outline-none"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={saving}
                    className="px-5 py-2 rounded-lg bg-[#282C3F] hover:bg-[#02060C] text-white font-extrabold text-xs transition"
                  >
                    {saving ? "Saving..." : "Update Primary Address"}
                  </button>
                </form>
              </div>
            ) : (
              /* Settings tab: Revocable Permanent MCP Tokens + Session */
              <div className="max-w-xl space-y-6">
                <div>
                  <h2 className="font-extrabold text-xl text-[#282C3F]">Account Settings</h2>
                  <p className="text-xs text-[#686B78] mt-1">
                    Manage external AI client tokens (Gemini CLI, Claude Desktop, Cursor) and
                    account access.
                  </p>
                </div>

                <div className="border border-gray-200 rounded-xl p-5 space-y-3">
                  <div className="flex items-center gap-2 font-extrabold text-sm text-[#282C3F]">
                    <KeyRound className="w-4 h-4 text-[#FC8019]" />
                    <span>Permanent Revocable MCP Tokens</span>
                  </div>
                  <p className="text-xs text-[#686B78]">
                    <strong>Optional:</strong> Only needed if you want to connect an external AI
                    client (Gemini CLI, Claude Desktop, or Cursor) to <code>/mcp</code>. Normal app
                    users can safely skip this! Tokens are stored as SHA-256 hashes and never expire
                    until revoked.
                  </p>

                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="text"
                      value={tokenLabel}
                      onChange={(e) => setTokenLabel(e.target.value)}
                      placeholder="Label (e.g. Gemini CLI)"
                      className="flex-1 px-3 py-2 rounded-lg border border-gray-300 text-sm"
                    />
                    <button
                      type="button"
                      disabled={tokenBusy}
                      onClick={handleCreateMcpToken}
                      className="px-4 py-2 rounded-lg bg-[#282C3F] hover:bg-[#02060C] text-white text-xs font-extrabold transition shrink-0"
                    >
                      {tokenBusy ? "Creating..." : "Generate Token"}
                    </button>
                  </div>

                  {newTokenVal && (
                    <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 space-y-1.5">
                      <div className="flex items-center justify-between text-[11px] font-bold text-[#1BA672]">
                        <span>New token generated (copy now — shown once!)</span>
                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard?.writeText(newTokenVal);
                            setCopied(true);
                            setTimeout(() => setCopied(false), 2000);
                          }}
                          className="inline-flex items-center gap-1 hover:underline"
                        >
                          {copied ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                          {copied ? "Copied!" : "Copy"}
                        </button>
                      </div>
                      <div className="font-mono text-[10px] break-all text-emerald-950">
                        {newTokenVal}
                      </div>
                    </div>
                  )}

                  {mcpTokens.length > 0 && (
                    <div className="divide-y divide-gray-100 border-t border-gray-100 pt-2">
                      {mcpTokens.map((tok) => (
                        <div
                          key={tok.id}
                          className="py-2 flex items-center justify-between gap-2 text-xs"
                        >
                          <div>
                            <div className="font-bold text-[#282C3F]">{tok.label}</div>
                            <div className="text-[11px] text-[#686B78]">
                              {tok.revoked_at ? (
                                <span className="text-red-600 font-semibold">Revoked</span>
                              ) : (
                                <span className="text-[#1BA672] font-semibold">Active</span>
                              )}
                            </div>
                          </div>
                          {!tok.revoked_at && (
                            <button
                              type="button"
                              onClick={() => handleRevokeToken(tok.id)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-red-600 hover:bg-red-50 font-bold"
                            >
                              <Trash2 className="w-3.5 h-3.5" /> Revoke
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}

                  {token && (
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(token);
                        showToast("Session JWT copied!", "ok");
                      }}
                      className="text-[11px] font-bold text-[#FC8019] hover:underline"
                    >
                      Copy current session JWT instead
                    </button>
                  )}
                </div>

                <div className="pt-2 border-t border-gray-200">
                  <button
                    type="button"
                    onClick={logout}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-red-50 hover:bg-red-100 text-red-700 font-extrabold text-sm transition"
                  >
                    <LogOut className="w-4 h-4" /> Log Out
                  </button>
                </div>
              </div>
            )}
          </main>
        </div>
      </div>
    </div>
  );
};
