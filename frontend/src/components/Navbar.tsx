import React, { useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import {
  Bell,
  ChevronDown,
  LocateFixed,
  MapPin,
  Package,
  Search,
  ShoppingBag,
  Sparkles,
  User,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { useCart } from "../context/CartContext";
import { useOrderNotifications } from "../context/OrderNotificationContext";
import { ALL_CITIES } from "../lib/cuisineArt";

export const Navbar: React.FC<{ onSearch?: (q: string) => void }> = ({ onSearch }) => {
  const { user, city, setCity, liveCoords, gpsLoading, enableLiveLocation, openAuthModal } = useAuth();
  const { cart, setCartOpen, showToast } = useCart();
  const {
    notifications,
    unreadCount,
    wsConnected,
    browserPermission,
    requestBrowserPermission,
    markAllRead,
  } = useOrderNotifications();
  const [cityDropdown, setCityDropdown] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [searchInput, setSearchInput] = useState("");
  const location = useLocation();
  const navigate = useNavigate();

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (onSearch) {
      onSearch(searchInput);
    } else {
      navigate(`/?q=${encodeURIComponent(searchInput)}`);
    }
  };

  return (
    <header className="sticky top-0 z-40 bg-white/95 backdrop-blur border-b border-gray-100 shadow-nav pt-safe">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 sm:h-20 flex items-center justify-between gap-3 sm:gap-4">
        {/* Brand + City Selector */}
        <div className="flex items-center gap-5 min-w-0">
          <Link to="/" className="flex items-center gap-2 shrink-0 group">
            <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-gradient-to-br from-[#FC8019] to-[#E05300] flex items-center justify-center shadow-md group-hover:scale-105 transition shrink-0">
              <span className="text-white font-extrabold text-lg sm:text-xl">T</span>
            </div>
            <div className="leading-tight min-w-0">
              <div className="font-extrabold text-[15px] sm:text-lg tracking-tight text-[#02060C] whitespace-nowrap">
                Twiggy <span className="text-[#FC8019]">Genie</span>
              </div>
              <div className="hidden sm:block text-[10px] font-semibold uppercase tracking-wider text-gray-400">
                Powered by MCP
              </div>
            </div>
          </Link>

          <div className="relative hidden md:block">
            <button
              onClick={() => setCityDropdown((v) => !v)}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl hover:bg-orange-50 transition text-sm"
            >
              <MapPin className="w-4 h-4 text-[#FC8019]" />
              <span className="font-bold text-[#02060C] underline decoration-2 decoration-[#FC8019] underline-offset-4">
                {city}
              </span>
              {liveCoords && (
                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-emerald-50 text-[#1BA672] text-[9px] font-extrabold uppercase border border-emerald-200">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#1BA672] pulse-dot" />
                  LIVE
                </span>
              )}
              <span className="text-gray-500 text-xs truncate max-w-[120px]">
                {user ? user.address_text.split(",")[0] : "India"}
              </span>
              <ChevronDown className="w-4 h-4 text-[#FC8019]" />
            </button>
            {cityDropdown && (
              <div
                onMouseLeave={() => setCityDropdown(false)}
                className="absolute top-12 left-0 w-64 bg-white rounded-2xl shadow-xl border border-gray-100 p-2 z-50"
              >
                <button
                  onClick={async () => {
                    const err = await enableLiveLocation();
                    setCityDropdown(false);
                    if (err) showToast(err, "warn");
                    else showToast("Live GPS enabled! Showing nearest restaurants.", "ok");
                  }}
                  disabled={gpsLoading}
                  className="w-full mb-1.5 px-3 py-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-[#1BA672] text-xs font-extrabold flex items-center gap-2 transition"
                >
                  <LocateFixed className={`w-4 h-4 ${gpsLoading ? "animate-spin" : ""}`} />
                  <span>{gpsLoading ? "Detecting GPS..." : "Use My Live GPS Location"}</span>
                </button>
                <div className="px-3 py-1.5 text-[11px] font-bold uppercase text-gray-400">
                  Or Select City
                </div>
                {ALL_CITIES.map((c) => (
                  <button
                    key={c}
                    onClick={() => {
                      setCity(c);
                      setCityDropdown(false);
                    }}
                    className={`w-full text-left px-3 py-2 rounded-xl text-sm font-semibold flex items-center justify-between transition ${
                      c === city
                        ? "bg-orange-50 text-[#FC8019]"
                        : "text-gray-700 hover:bg-gray-50"
                    }`}
                  >
                    <span>{c}</span>
                    {c === city && <span className="text-xs">●</span>}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Center search bar (desktop) */}
        <form
          onSubmit={handleSearchSubmit}
          className="hidden lg:flex items-center flex-1 max-w-md relative"
        >
          <Search className="w-4 h-4 text-gray-400 absolute left-3.5" />
          <input
            type="text"
            value={searchInput}
            onChange={(e) => {
              setSearchInput(e.target.value);
              if (onSearch) onSearch(e.target.value);
            }}
            placeholder="Search biryani, dosa, restaurants..."
            className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-gray-100/80 border border-transparent focus:border-[#FC8019] focus:bg-white focus:outline-none text-sm font-medium transition"
          />
        </form>

        {/* Right Nav Actions (compact on mobile since MobileBottomNav handles tabs!) */}
        <nav className="flex items-center gap-2 sm:gap-3 shrink-0">
          {/* Mobile quick Live GPS pill (clean non-overlapping width on narrow phones!) */}
          <button
            onClick={async () => {
              const err = await enableLiveLocation();
              if (err) showToast(err, "warn");
              else showToast("Live GPS updated!", "ok");
            }}
            disabled={gpsLoading}
            className={`md:hidden inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full text-[11px] font-bold border transition max-w-[105px] shrink-0 ${
              liveCoords
                ? "bg-emerald-50 text-[#1BA672] border-emerald-200"
                : "bg-orange-50 text-[#FC8019] border-orange-200"
            }`}
          >
            <LocateFixed className={`w-3 h-3 shrink-0 ${gpsLoading ? "animate-spin" : ""}`} />
            <span className="truncate">{gpsLoading ? "..." : city}</span>
          </button>

          <Link
            to="/genie"
            className={`hidden md:flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-sm font-bold transition ${
              location.pathname === "/genie"
                ? "bg-[#FC8019] text-white shadow-float"
                : "bg-gradient-to-r from-[#FC8019] to-[#FF6B00] text-white hover:shadow-float"
            }`}
          >
            <Sparkles className="w-4 h-4" />
            <span>Genie AI</span>
          </Link>

          <Link
            to="/partner"
            className={`hidden md:flex items-center gap-1.5 px-3 py-2 rounded-xl text-sm font-semibold transition ${
              location.pathname === "/partner"
                ? "bg-purple-50 text-purple-700"
                : "text-gray-700 hover:bg-gray-100"
            }`}
          >
            <span>Partner</span>
          </Link>

          <Link
            to="/orders"
            className={`hidden md:flex items-center gap-1.5 px-3 py-2 rounded-xl text-sm font-semibold transition ${
              location.pathname === "/orders"
                ? "bg-orange-50 text-[#FC8019]"
                : "text-gray-700 hover:bg-gray-100"
            }`}
          >
            <Package className="w-4 h-4" />
            <span>Orders</span>
          </Link>

          <button
            onClick={openAuthModal}
            className="hidden md:flex items-center gap-1.5 px-3 py-2 rounded-xl text-sm font-semibold text-gray-700 hover:bg-gray-100 transition"
          >
            <User className="w-4 h-4" />
            <span className="hidden md:inline max-w-[110px] truncate">
              {user ? user.name.split(" ")[0] : "Sign In"}
            </span>
          </button>

          {/* Live Order Notification Bell */}
          <div className="relative">
            <button
              onClick={() => {
                setNotifOpen((v) => !v);
                if (!notifOpen && unreadCount > 0) markAllRead();
              }}
              aria-label="Live Order Notifications"
              className="relative p-2 rounded-xl text-gray-700 hover:bg-orange-50 border border-gray-200 transition"
            >
              <Bell className="w-4 h-4" />
              {unreadCount > 0 && (
                <span className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-[#FC8019] text-white text-[10px] font-extrabold flex items-center justify-center shadow pulse-dot">
                  {unreadCount}
                </span>
              )}
            </button>
            {notifOpen && (
              <div
                onMouseLeave={() => setNotifOpen(false)}
                className="fixed sm:absolute right-3 sm:right-0 top-16 sm:top-12 w-[calc(100vw-24px)] sm:w-80 bg-white rounded-2xl shadow-2xl border border-gray-100 z-50 overflow-hidden"
              >
                <div className="px-4 py-3 border-b border-gray-100 flex items-center justify-between gap-2">
                  <span className="font-extrabold text-xs text-[#02060C] flex items-center gap-1.5">
                    <span>Live Order Updates</span>
                    <span
                      className={`px-1.5 py-0.5 rounded-full text-[9px] font-bold ${
                        wsConnected
                          ? "bg-emerald-50 text-[#1BA672]"
                          : "bg-amber-50 text-amber-700"
                      }`}
                    >
                      {wsConnected ? "● WS Live" : "● Syncing"}
                    </span>
                  </span>
                  {browserPermission === "default" && (
                    <button
                      onClick={requestBrowserPermission}
                      className="text-[11px] font-bold text-[#FC8019] hover:underline"
                    >
                      Enable Push Alerts
                    </button>
                  )}
                  {browserPermission === "granted" && (
                    <span className="text-[10px] font-bold text-[#1BA672]">● Push On</span>
                  )}
                </div>
                <div className="max-h-72 overflow-y-auto divide-y divide-gray-100">
                  {notifications.length === 0 ? (
                    <div className="p-6 text-center text-xs text-gray-400 font-medium">
                      Live updates appear here when a restaurant accepts, prepares, or delivers your order!
                    </div>
                  ) : (
                    notifications.map((n) => (
                      <button
                        key={n.id}
                        onClick={() => {
                          setNotifOpen(false);
                          navigate("/orders");
                        }}
                        className="w-full text-left px-4 py-3 hover:bg-orange-50/50 transition"
                      >
                        <div className="flex items-center justify-between text-[11px] font-extrabold">
                          <span className="text-[#02060C]">{n.status.replace(/_/g, " ")}</span>
                          <span className="text-[#FC8019]">{n.order_id}</span>
                        </div>
                        <div className="text-xs text-gray-600 mt-0.5 line-clamp-2">
                          {n.restaurant_name}: {n.message}
                        </div>
                      </button>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>

          <button
            onClick={() => setCartOpen(true)}
            className="relative flex items-center gap-2 px-3 py-2 rounded-xl text-sm font-bold text-[#02060C] hover:bg-orange-50 border border-gray-200 transition"
          >
            <ShoppingBag className="w-4 h-4 text-[#1BA672]" />
            <span className="hidden sm:inline">Cart</span>
            {cart && cart.item_count > 0 && (
              <span className="absolute -top-2 -right-2 min-w-[22px] h-[22px] px-1.5 rounded-full bg-[#1BA672] text-white text-xs font-extrabold flex items-center justify-center shadow">
                {cart.item_count}
              </span>
            )}
          </button>
        </nav>
      </div>

      {/* Mobile Search Bar (shown on phone home page below header) */}
      {location.pathname === "/" && onSearch && (
        <div className="lg:hidden px-4 pb-3">
          <form onSubmit={handleSearchSubmit} className="relative flex items-center">
            <Search className="w-4 h-4 text-gray-400 absolute left-3.5" />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => {
                setSearchInput(e.target.value);
                onSearch(e.target.value);
              }}
              placeholder="Search biryani, dosa, restaurants..."
              className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-gray-100 text-base sm:text-sm font-medium focus:bg-white focus:border-[#FC8019] border border-transparent focus:outline-none"
            />
          </form>
        </div>
      )}
    </header>
  );
};
