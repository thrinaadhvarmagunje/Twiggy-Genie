import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Package, Sparkles } from "lucide-react";
import { Navbar } from "../components/Navbar";
import { OrderTrackingCard } from "../components/OrderTrackingCard";
import { useAuth } from "../context/AuthContext";
import { apiFetch } from "../lib/api";
import type { Order } from "../lib/types";

export const OrdersPage: React.FC = () => {
  const { user, openAuthModal } = useAuth();
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!user) {
      setLoading(false);
      return;
    }
    setLoading(true);
    apiFetch<{ orders: Order[] }>("/api/orders")
      .then((res) => setOrders(res.orders))
      .catch(() => setOrders([]))
      .finally(() => setLoading(false));
  }, [user]);

  return (
    <div className="min-h-screen bg-[#F8F8FA] pb-24 md:pb-20">
      <Navbar />

      <main className="max-w-4xl mx-auto px-4 sm:px-6 pt-8 space-y-6">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-extrabold text-[#02060C] flex items-center gap-2">
              <Package className="w-6 h-6 text-[#FC8019]" /> Your Orders
            </h1>
            <p className="text-sm text-gray-500">
              Live status updates via WebSocket &amp; Redis Pub/Sub (PLACED → DELIVERED)
            </p>
          </div>
          <Link
            to="/genie"
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#FC8019] text-white text-xs font-extrabold hover:bg-[#E06600] transition"
          >
            <Sparkles className="w-4 h-4" /> Order Again
          </Link>
        </div>

        {!user ? (
          <div className="bg-white rounded-3xl p-12 text-center border border-gray-100">
            <h3 className="font-extrabold text-lg">Sign in to view your orders</h3>
            <button
              onClick={openAuthModal}
              className="mt-4 px-6 py-2.5 rounded-xl bg-[#FC8019] text-white font-bold text-sm"
            >
              Sign In
            </button>
          </div>
        ) : loading ? (
          <div className="space-y-4">
            <div className="h-44 rounded-3xl bg-white animate-pulse" />
            <div className="h-44 rounded-3xl bg-white animate-pulse" />
          </div>
        ) : orders.length === 0 ? (
          <div className="bg-white rounded-3xl p-12 text-center border border-gray-100">
            <div className="text-5xl mb-3">📦</div>
            <h3 className="font-extrabold text-lg">No orders yet</h3>
            <p className="text-sm text-gray-500 mt-1">
              Place your first order from any restaurant or chat with Twiggy Genie!
            </p>
          </div>
        ) : (
          <div className="space-y-5">
            {orders.map((ord) => (
              <OrderTrackingCard
                key={ord.order_id}
                initialOrder={ord}
                onUpdated={(next) =>
                  setOrders((prev) => prev.map((o) => (o.order_id === next.order_id ? next : o)))
                }
              />
            ))}
          </div>
        )}
      </main>
    </div>
  );
};
