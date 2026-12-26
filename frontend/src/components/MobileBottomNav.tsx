import React from "react";
import { Link, useLocation } from "react-router-dom";
import { Home, Package, ShoppingBag, Sparkles, User } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { useCart } from "../context/CartContext";

/**
 * Swiggy-style sticky mobile bottom navigation bar (shown below `md` breakpoint).
 * Respects iOS/Android safe-area insets for native-app feel when added to Home Screen.
 */
export const MobileBottomNav: React.FC = () => {
  const location = useLocation();
  const { cart, setCartOpen } = useCart();
  const { user, openAuthModal } = useAuth();

  const itemCount = cart?.item_count || 0;
  const isActive = (path: string) => location.pathname === path;

  return (
    <nav
      className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-white/95 backdrop-blur-lg border-t border-gray-200/80 shadow-[0_-4px_20px_rgba(2,6,12,0.06)] pb-safe"
      aria-label="Mobile Navigation"
    >
      <div className="grid grid-cols-5 items-center h-16 px-1">
        <Link
          to="/"
          className={`flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-xl transition ${
            isActive("/") ? "text-[#FC8019]" : "text-gray-500"
          }`}
        >
          <Home className="w-5 h-5" />
          <span className="text-[10px] font-bold">Home</span>
        </Link>

        <Link
          to="/orders"
          className={`flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-xl transition ${
            isActive("/orders") ? "text-[#FC8019]" : "text-gray-500"
          }`}
        >
          <Package className="w-5 h-5" />
          <span className="text-[10px] font-bold">Orders</span>
        </Link>

        {/* Center elevated Genie AI button */}
        <Link
          to="/genie"
          className="flex flex-col items-center justify-center -mt-4"
        >
          <div
            className={`w-12 h-12 rounded-2xl flex items-center justify-center shadow-lg transition active:scale-95 ${
              isActive("/genie")
                ? "bg-[#02060C] text-[#FC8019] ring-4 ring-orange-100"
                : "bg-gradient-to-br from-[#FC8019] to-[#E05300] text-white"
            }`}
          >
            <Sparkles className="w-6 h-6" />
          </div>
          <span
            className={`text-[10px] font-extrabold mt-0.5 ${
              isActive("/genie") ? "text-[#02060C]" : "text-[#FC8019]"
            }`}
          >
            Genie AI
          </span>
        </Link>

        <button
          onClick={() => setCartOpen(true)}
          className="relative flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-xl text-gray-500 active:scale-95 transition"
        >
          <div className="relative">
            <ShoppingBag className="w-5 h-5" />
            {itemCount > 0 && (
              <span className="absolute -top-1.5 -right-2.5 min-w-[18px] h-[18px] px-1 rounded-full bg-[#1BA672] text-white text-[10px] font-extrabold flex items-center justify-center shadow">
                {itemCount}
              </span>
            )}
          </div>
          <span className="text-[10px] font-bold">Cart</span>
        </button>

        {user ? (
          <Link
            to="/account"
            className={`flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-xl active:scale-95 transition ${
              isActive("/account") ? "text-[#FC8019]" : "text-gray-500"
            }`}
          >
            <User className="w-5 h-5" />
            <span className="text-[10px] font-bold truncate max-w-[56px]">
              {user.name.split(" ")[0]}
            </span>
          </Link>
        ) : (
          <button
            onClick={openAuthModal}
            className="flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-xl text-gray-500 active:scale-95 transition"
          >
            <User className="w-5 h-5" />
            <span className="text-[10px] font-bold">Profile</span>
          </button>
        )}
      </div>
    </nav>
  );
};
