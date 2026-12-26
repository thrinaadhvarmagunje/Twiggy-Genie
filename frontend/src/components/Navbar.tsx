import React, { useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import {
  Bell,
  ChevronDown,
  HelpCircle,
  LocateFixed,
  Percent,
  Search,
  Sparkles,
  Store,
  User,
  X,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { useCart } from "../context/CartContext";
import { useOrderNotifications } from "../context/OrderNotificationContext";
import { ALL_CITIES } from "../lib/cuisineArt";

interface NavbarProps {
  onSearch?: (q: string) => void;
  variant?: "default" | "account";
  onOffersClick?: () => void;
}

export const Navbar: React.FC<NavbarProps> = ({
  onSearch,
  variant = "default",
  onOffersClick,
}) => {
  const { user, city, setCity, liveCoords, gpsLoading, enableLiveLocation, openAuthModal } =
    useAuth();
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
  const [searchOpen, setSearchOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [searchInput, setSearchInput] = useState("");
  const location = useLocation();
  const navigate = useNavigate();

  const isAccount = variant === "account" || location.pathname === "/account";
  const addressSnippet = user?.address_text
    ? user.address_text
    : liveCoords
      ? `${city}, India (Live GPS)`
      : `${city}, India`;
  const displayName = user ? user.name.toUpperCase() : "Sign In";
  const cartCount = cart?.item_count || 0;

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (onSearch) {
      onSearch(searchInput);
      const grid = document.getElementById("restaurants-grid");
      if (grid) grid.scrollIntoView({ behavior: "smooth", block: "start" });
    } else {
      navigate(`/?q=${encodeURIComponent(searchInput)}`);
    }
    setSearchOpen(false);
  };

  return (
    <>
      <header className="sticky top-0 z-40 bg-white swiggy-nav-shadow border-b border-gray-100/80 pt-safe">
        <div className="max-w-[1260px] mx-auto px-4 sm:px-6 h-16 sm:h-20 flex items-center justify-between gap-3">
          {/* Left: Orange rounded square T logo + Address Selector (or MY ACCOUNT) */}
          <div className="flex items-center gap-4 sm:gap-7 min-w-0">
            <Link to="/" className="flex items-center gap-2.5 shrink-0 group">
              <div className="w-9 h-9 sm:w-11 sm:h-11 rounded-[14px] bg-[#FC8019] flex items-center justify-center shadow-sm group-hover:scale-105 transition shrink-0">
                <span className="text-white font-extrabold text-xl sm:text-2xl leading-none">
                  T
                </span>
              </div>
              {isAccount ? (
                <span className="text-xs sm:text-[13px] font-extrabold tracking-[0.06em] uppercase text-[#02060C] whitespace-nowrap">
                  My Account
                </span>
              ) : (
                <span className="md:hidden font-extrabold text-[15px] tracking-tight text-[#02060C] whitespace-nowrap">
                  Twiggy <span className="text-[#FC8019]">Genie</span>
                </span>
              )}
            </Link>

            {!isAccount && (
              <div className="relative hidden md:block min-w-0">
                <button
                  onClick={() => setCityDropdown((v) => !v)}
                  className="flex items-center gap-2 py-1.5 text-sm group min-w-0"
                >
                  <span className="font-extrabold text-[#02060C] border-b-2 border-[#02060C] group-hover:text-[#FC8019] group-hover:border-[#FC8019] pb-0.5 transition shrink-0">
                    {liveCoords ? "Live" : user?.address_label || "Location"}
                  </span>
                  <span className="text-[#686B78] text-[13px] font-medium truncate max-w-[190px] lg:max-w-[230px]">
                    {addressSnippet}
                  </span>
                  <ChevronDown className="w-4 h-4 text-[#FC8019] shrink-0 stroke-[2.5]" />
                </button>
                {cityDropdown && (
                  <div
                    onMouseLeave={() => setCityDropdown(false)}
                    className="absolute top-12 left-0 w-72 bg-white rounded-2xl shadow-2xl border border-gray-100 p-2.5 z-50"
                  >
                    <button
                      onClick={async () => {
                        const err = await enableLiveLocation();
                        setCityDropdown(false);
                        if (err) showToast(err, "warn");
                        else showToast("Live GPS enabled! Showing nearest restaurants.", "ok");
                      }}
                      disabled={gpsLoading}
                      className="w-full mb-2 px-3.5 py-2.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-[#1BA672] text-xs font-extrabold flex items-center gap-2 transition"
                    >
                      <LocateFixed className={`w-4 h-4 ${gpsLoading ? "animate-spin" : ""}`} />
                      <span>
                        {gpsLoading ? "Detecting GPS..." : "Use My Live GPS Location"}
                      </span>
                    </button>
                    <div className="px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider text-gray-400">
                      Select City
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
            )}
          </div>

          {/* Right Swiggy-style Navigation Links */}
          <nav className="flex items-center gap-2 md:gap-5 lg:gap-7 shrink-0 text-[15px] font-semibold text-[#3D4152]">
            {/* Mobile quick Live GPS pill */}
            {!isAccount && (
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
            )}

            <button
              type="button"
              onClick={() => {
                if (location.pathname === "/genie") return;
                window.dispatchEvent(new CustomEvent("twiggy:toggle-genie"));
              }}
              className={`hidden md:flex items-center gap-2 hover:text-[#FC8019] transition whitespace-nowrap ${
                location.pathname === "/genie" ? "text-[#FC8019]" : ""
              }`}
            >
              <Sparkles className="w-[18px] h-[18px]" />
              <span>Genie AI</span>
            </button>

            <Link
              to="/partner"
              className={`hidden xl:flex items-center gap-2 hover:text-[#FC8019] transition whitespace-nowrap ${
                location.pathname === "/partner" ? "text-[#FC8019]" : ""
              }`}
            >
              <Store className="w-[18px] h-[18px]" />
              <span>Partner</span>
            </Link>

            <button
              onClick={() => setSearchOpen((v) => !v)}
              className="hidden md:flex items-center gap-2 hover:text-[#FC8019] transition whitespace-nowrap"
            >
              <Search className="w-[18px] h-[18px]" />
              <span>Search</span>
            </button>

            <button
              onClick={() => {
                if (onOffersClick) {
                  onOffersClick();
                } else {
                  navigate("/?offers=1");
                }
              }}
              className="hidden lg:flex items-center gap-2 hover:text-[#FC8019] transition whitespace-nowrap"
            >
              <Percent className="w-[18px] h-[18px]" />
              <span className="relative">
                Offers
                <sup className="ml-0.5 text-[9px] font-extrabold text-[#FC8019] tracking-tight">
                  NEW
                </sup>
              </span>
            </button>

            <button
              onClick={() => setHelpOpen(true)}
              className="hidden lg:flex items-center gap-2 hover:text-[#FC8019] transition whitespace-nowrap"
            >
              <HelpCircle className="w-[18px] h-[18px]" />
              <span>Help</span>
            </button>

            {/* User / Account */}
            {user ? (
              <Link
                to="/account"
                className={`hidden md:flex items-center gap-2 hover:text-[#FC8019] transition whitespace-nowrap ${
                  isAccount || location.pathname === "/orders" ? "text-[#FC8019]" : ""
                }`}
              >
                <User className="w-[18px] h-[18px]" />
                <span className="max-w-[96px] truncate text-[14px] font-bold tracking-tight">
                  {displayName}
                </span>
              </Link>
            ) : (
              <button
                onClick={openAuthModal}
                className="hidden md:flex items-center gap-2 hover:text-[#FC8019] transition whitespace-nowrap"
              >
                <User className="w-[18px] h-[18px]" />
                <span className="text-[14px] font-semibold">Sign In</span>
              </button>
            )}

            {/* Live Order Notification Bell */}
            <div className="relative">
              <button
                onClick={() => {
                  setNotifOpen((v) => !v);
                  if (!notifOpen && unreadCount > 0) markAllRead();
                }}
                aria-label="Live Order Notifications"
                className="relative p-1.5 rounded-lg text-[#3D4152] hover:text-[#FC8019] hover:bg-orange-50 transition"
              >
                <Bell className="w-[18px] h-[18px]" />
                {unreadCount > 0 && (
                  <span className="absolute -top-1 -right-1 min-w-[16px] h-[16px] px-1 rounded-full bg-[#FC8019] text-white text-[9px] font-extrabold flex items-center justify-center shadow pulse-dot">
                    {unreadCount}
                  </span>
                )}
              </button>
              {notifOpen && (
                <div
                  onMouseLeave={() => setNotifOpen(false)}
                  className="fixed sm:absolute right-3 sm:right-0 top-16 sm:top-11 w-[calc(100vw-24px)] sm:w-80 bg-white rounded-2xl shadow-2xl border border-gray-100 z-50 overflow-hidden"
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
                        Enable Push
                      </button>
                    )}
                    {browserPermission === "granted" && (
                      <span className="text-[10px] font-bold text-[#1BA672]">● Push On</span>
                    )}
                  </div>
                  <div className="max-h-72 overflow-y-auto divide-y divide-gray-100">
                    {notifications.length === 0 ? (
                      <div className="p-6 text-center text-xs text-gray-400 font-medium">
                        Live updates appear here when a restaurant accepts, prepares, or delivers
                        your order!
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
                            <span className="text-[#02060C]">
                              {n.status.replace(/_/g, " ")}
                            </span>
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

            {/* Swiggy green square Cart badge */}
            <button
              onClick={() => setCartOpen(true)}
              className="flex items-center gap-2 hover:text-[#1BA672] transition whitespace-nowrap"
            >
              <span
                className={`w-[22px] h-[22px] rounded-[4px] flex items-center justify-center text-[12px] font-extrabold border-2 transition ${
                  cartCount > 0
                    ? "bg-[#1BA672] border-[#1BA672] text-white"
                    : "bg-white border-[#3D4152] text-[#3D4152]"
                }`}
              >
                {cartCount}
              </span>
              <span className="hidden sm:inline text-[15px] font-semibold">Cart</span>
            </button>
          </nav>
        </div>

        {/* Expandable Desktop Search Overlay */}
        {searchOpen && (
          <div className="hidden md:block border-t border-gray-100 bg-white">
            <form
              onSubmit={handleSearchSubmit}
              className="max-w-3xl mx-auto px-6 py-3 flex items-center gap-3"
            >
              <Search className="w-4 h-4 text-gray-400 shrink-0" />
              <input
                autoFocus
                type="text"
                value={searchInput}
                onChange={(e) => {
                  setSearchInput(e.target.value);
                  if (onSearch) onSearch(e.target.value);
                }}
                placeholder="Search for restaurants, biryani, dosa, paneer..."
                className="flex-1 text-sm font-medium text-[#02060C] focus:outline-none py-1.5"
              />
              {searchInput && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchInput("");
                    if (onSearch) onSearch("");
                  }}
                  className="text-xs font-bold text-gray-400 hover:text-gray-700"
                >
                  Clear
                </button>
              )}
              <button
                type="button"
                onClick={() => setSearchOpen(false)}
                className="p-1.5 rounded-lg hover:bg-gray-100 text-gray-500"
              >
                <X className="w-4 h-4" />
              </button>
            </form>
          </div>
        )}

        {/* Mobile Search Bar (shown on phone home page below header) */}
        {location.pathname === "/" && onSearch && (
          <div className="md:hidden px-4 pb-3">
            <form onSubmit={handleSearchSubmit} className="relative flex items-center">
              <Search className="w-4 h-4 text-gray-400 absolute left-3.5" />
              <input
                type="text"
                value={searchInput}
                onChange={(e) => {
                  setSearchInput(e.target.value);
                  onSearch(e.target.value);
                }}
                placeholder="Search for restaurants & dishes..."
                className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-gray-100 text-base sm:text-sm font-medium focus:bg-white focus:border-[#FC8019] border border-transparent focus:outline-none"
              />
            </form>
          </div>
        )}
      </header>

      {/* Help & MCP Quick Info Modal */}
      {helpOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="absolute inset-0 bg-black/45 backdrop-blur-sm"
            onClick={() => setHelpOpen(false)}
          />
          <div className="relative z-10 bg-white rounded-3xl shadow-2xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-extrabold text-lg text-[#02060C]">Twiggy Genie Help</h3>
              <button
                onClick={() => setHelpOpen(false)}
                className="p-1.5 rounded-xl hover:bg-gray-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="space-y-2.5 text-sm text-gray-600">
              <p>
                <strong className="text-[#02060C]">Voice &amp; AI Ordering:</strong> Open{" "}
                <Link
                  to="/genie"
                  onClick={() => setHelpOpen(false)}
                  className="text-[#FC8019] font-bold hover:underline"
                >
                  Genie AI
                </Link>{" "}
                and speak or type in English, Hinglish, or Tenglish.
              </p>
              <p>
                <strong className="text-[#02060C]">Safety Guardrails:</strong> Your diet, allergens
                &amp; ₹2,000 order cap are enforced in backend code on every REST &amp; MCP tool call.
              </p>
              <p>
                <strong className="text-[#02060C]">Partner Hub:</strong> Restaurant owners can
                manage incoming orders at{" "}
                <Link
                  to="/partner"
                  onClick={() => setHelpOpen(false)}
                  className="text-[#FC8019] font-bold hover:underline"
                >
                  /partner
                </Link>
                .
              </p>
              <p>
                <strong className="text-[#02060C]">MCP Tokens:</strong> Generate or revoke
                non-expiring tokens for Gemini CLI / Claude inside{" "}
                <Link
                  to="/account?tab=settings"
                  onClick={() => setHelpOpen(false)}
                  className="text-[#FC8019] font-bold hover:underline"
                >
                  My Account → Settings
                </Link>
                .
              </p>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
