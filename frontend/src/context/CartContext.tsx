import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import { ApiError, apiFetch } from "../lib/api";
import type { Cart } from "../lib/types";
import { useAuth } from "./AuthContext";

interface CartContextValue {
  cart: Cart | null;
  cartOpen: boolean;
  setCartOpen: (open: boolean) => void;
  checkoutOpen: boolean;
  setCheckoutOpen: (open: boolean) => void;
  toast: { message: string; type: "ok" | "error" | "warn" } | null;
  showToast: (message: string, type?: "ok" | "error" | "warn") => void;
  refreshCart: () => Promise<void>;
  setCartDirect: (cart: Cart | null) => void;
  addToCart: (dishId: string, quantity?: number, replaceCart?: boolean) => Promise<boolean>;
  updateQuantity: (dishId: string, quantity: number) => Promise<void>;
  clearCart: () => Promise<void>;
}

const CartContext = createContext<CartContextValue | null>(null);

export const CartProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, openAuthModal } = useAuth();
  const [cart, setCart] = useState<Cart | null>(null);
  const [cartOpen, setCartOpen] = useState(false);
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [toast, setToast] = useState<{ message: string; type: "ok" | "error" | "warn" } | null>(
    null,
  );

  const showToast = useCallback((message: string, type: "ok" | "error" | "warn" = "ok") => {
    setToast({ message, type });
    setTimeout(() => setToast((prev) => (prev?.message === message ? null : prev)), 4000);
  }, []);

  const refreshCart = useCallback(async () => {
    if (!user) {
      setCart(null);
      return;
    }
    try {
      const data = await apiFetch<Cart>("/api/cart");
      setCart(data);
    } catch {
      // ignore if logged out
    }
  }, [user]);

  useEffect(() => {
    refreshCart();
  }, [refreshCart]);

  const addToCart = async (dishId: string, quantity = 1, replaceCart = false) => {
    if (!user) {
      showToast("Please sign in to add items to your cart.", "warn");
      openAuthModal();
      return false;
    }
    try {
      const next = await apiFetch<Cart>("/api/cart/items", {
        method: "POST",
        body: JSON.stringify({ dish_id: dishId, quantity, replace_cart: replaceCart }),
      });
      setCart(next);
      showToast("Added to cart!", "ok");
      return true;
    } catch (err) {
      if (err instanceof ApiError && err.code === "DIFFERENT_RESTAURANT") {
        const confirmSwitch = window.confirm(
          `${err.message}\n\nReplace your existing cart items with this restaurant?`,
        );
        if (confirmSwitch) {
          return addToCart(dishId, quantity, true);
        }
        return false;
      }
      showToast(err instanceof Error ? err.message : "Could not add item", "error");
      return false;
    }
  };

  const updateQuantity = async (dishId: string, quantity: number) => {
    if (!user) return;
    try {
      const next = await apiFetch<Cart>(`/api/cart/items/${dishId}`, {
        method: "PUT",
        body: JSON.stringify({ quantity }),
      });
      setCart(next);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Update failed", "error");
    }
  };

  const clearCart = async () => {
    if (!user) return;
    const next = await apiFetch<Cart>("/api/cart/clear", { method: "POST" });
    setCart(next);
    showToast("Cart cleared", "ok");
  };

  return (
    <CartContext.Provider
      value={{
        cart,
        cartOpen,
        setCartOpen,
        checkoutOpen,
        setCheckoutOpen,
        toast,
        showToast,
        refreshCart,
        setCartDirect: setCart,
        addToCart,
        updateQuantity,
        clearCart,
      }}
    >
      {children}
      {toast && (
        <div
          className={`fixed bottom-6 left-1/2 -translate-x-1/2 z-[100] px-5 py-3 rounded-xl shadow-xl text-sm font-semibold flex items-center gap-2 transition-all ${
            toast.type === "error"
              ? "bg-red-600 text-white"
              : toast.type === "warn"
                ? "bg-amber-500 text-white"
                : "bg-[#1BA672] text-white"
          }`}
        >
          <span>{toast.message}</span>
        </div>
      )}
    </CartContext.Provider>
  );
};

export function useCart() {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error("useCart must be used inside CartProvider");
  return ctx;
}
