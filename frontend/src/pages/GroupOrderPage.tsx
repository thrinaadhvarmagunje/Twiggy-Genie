import React, { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { Check, Copy, Plus, ShoppingBag, Users } from "lucide-react";
import { VegMark } from "../components/DishRow";
import { Navbar } from "../components/Navbar";
import { useAuth } from "../context/AuthContext";
import { useCart } from "../context/CartContext";
import { apiFetch } from "../lib/api";
import type { Cart, GroupOrderData } from "../lib/types";

export const GroupOrderPage: React.FC = () => {
  const { code } = useParams<{ code: string }>();
  const { user, openAuthModal } = useAuth();
  const { setCartDirect, setCartOpen, showToast } = useCart();
  const navigate = useNavigate();

  const [group, setGroup] = useState<GroupOrderData | null>(null);
  const [participant, setParticipant] = useState(user?.name.split(" ")[0] || "");
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);

  const loadGroup = async () => {
    if (!code) return;
    try {
      const data = await apiFetch<GroupOrderData>(`/api/groups/${code}`);
      setGroup(data);
    } catch {
      setGroup(null);
    }
  };

  useEffect(() => {
    loadGroup();
  }, [code]);

  const addDishForFriend = async (dishId: string) => {
    const name = participant.trim();
    if (!name) {
      showToast("Enter your name first so friends know who added what!", "warn");
      return;
    }
    try {
      const updated = await apiFetch<GroupOrderData>(`/api/groups/${code}/items`, {
        method: "POST",
        body: JSON.stringify({ participant_name: name, dish_id: dishId, quantity: 1 }),
      });
      setGroup((prev) => (prev ? { ...prev, ...updated, menu: prev.menu } : updated));
      showToast(`Added for ${name}!`, "ok");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not add item", "error");
    }
  };

  const loadIntoHostCart = async () => {
    if (!user) {
      openAuthModal();
      return;
    }
    setBusy(true);
    try {
      const res = await apiFetch<{
        cart: Cart;
        skipped_by_guardrails: Array<{ dish_id: string; participant: string; reason: string }>;
      }>(`/api/groups/${code}/load-to-cart`, { method: "POST" });
      setCartDirect(res.cart);
      if (res.skipped_by_guardrails.length > 0) {
        showToast(
          `Loaded cart (${res.skipped_by_guardrails.length} item(s) blocked by your diet/allergen guardrails)`,
          "warn",
        );
      } else {
        showToast("Group items loaded into your cart!", "ok");
      }
      setCartOpen(true);
      navigate(`/restaurant/${group?.restaurant_id}`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to load group cart", "error");
    } finally {
      setBusy(false);
    }
  };

  if (!group) {
    return (
      <div className="min-h-screen bg-[#F8F8FA]">
        <Navbar />
        <div className="max-w-3xl mx-auto p-12 text-center font-bold text-gray-500">
          Loading group order room...
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F8F8FA] pb-24">
      <Navbar />

      <main className="max-w-6xl mx-auto px-4 sm:px-6 pt-6 grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-8 space-y-5">
          <div className="bg-gradient-to-r from-purple-700 to-indigo-700 rounded-3xl p-6 text-white flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <div className="inline-flex items-center gap-1.5 text-xs font-bold uppercase bg-white/20 px-2.5 py-0.5 rounded-full mb-1">
                <Users className="w-3.5 h-3.5" /> Group Order • {group.code}
              </div>
              <h1 className="text-2xl font-extrabold">{group.title}</h1>
              <p className="text-sm text-purple-100">{group.restaurant_name}</p>
            </div>
            <button
              onClick={() => {
                navigator.clipboard.writeText(window.location.href);
                setCopied(true);
                setTimeout(() => setCopied(false), 2000);
              }}
              className="px-4 py-2 rounded-xl bg-white text-purple-700 font-extrabold text-xs inline-flex items-center gap-1.5 shrink-0"
            >
              {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              {copied ? "Link Copied!" : "Copy Invite Link"}
            </button>
          </div>

          <div className="bg-white rounded-3xl p-5 border border-gray-100 shadow-card">
            <label className="text-xs font-bold uppercase text-gray-500">Your Name</label>
            <input
              type="text"
              value={participant}
              onChange={(e) => setParticipant(e.target.value)}
              placeholder="e.g. Priya, Rahul, Sai..."
              className="w-full mt-1.5 px-4 py-2.5 rounded-xl border border-gray-200 text-sm font-semibold focus:border-purple-500 focus:outline-none"
            />
          </div>

          <div className="bg-white rounded-3xl p-5 border border-gray-100 shadow-card divide-y divide-gray-100">
            <div className="pb-3 font-extrabold text-lg">Add Dishes to Group Cart</div>
            {(group.menu || []).map((d) => (
              <div key={d.id} className="py-3.5 flex items-center justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <VegMark vegType={d.veg_type} />
                    <span className="font-bold text-sm">{d.name}</span>
                    {d.jain_friendly && (
                      <span className="text-[10px] font-bold bg-amber-100 text-amber-800 px-1.5 py-0.5 rounded">
                        Jain
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-gray-500 mt-0.5">
                    ₹{d.price} {d.allergens.length > 0 ? `• Allergens: ${d.allergens.join(", ")}` : ""}
                  </div>
                </div>
                <button
                  onClick={() => addDishForFriend(d.id)}
                  className="px-3.5 py-2 rounded-xl bg-purple-50 text-purple-700 font-extrabold text-xs hover:bg-purple-100 inline-flex items-center gap-1"
                >
                  <Plus className="w-3.5 h-3.5" /> Add
                </button>
              </div>
            ))}
          </div>
        </section>

        <aside className="lg:col-span-4 space-y-4">
          <div className="bg-white rounded-3xl p-5 border border-gray-100 shadow-card sticky top-24 space-y-4">
            <h2 className="font-extrabold text-lg flex items-center gap-2">
              <ShoppingBag className="w-5 h-5 text-purple-600" /> Group Basket ({group.item_count})
            </h2>

            {group.items.length === 0 ? (
              <div className="py-6 text-center text-xs text-gray-400">
                No items yet. Enter your name and add dishes!
              </div>
            ) : (
              <div className="space-y-3">
                <div className="divide-y divide-gray-100 text-xs">
                  {group.items.map((it) => (
                    <div key={it.id} className="py-2 flex justify-between gap-2">
                      <div>
                        <span className="font-bold text-purple-700">{it.participant_name}:</span>{" "}
                        {it.quantity}× {it.dish_name}
                      </div>
                      <span className="font-bold">₹{it.line_total}</span>
                    </div>
                  ))}
                </div>

                <div className="p-3 rounded-xl bg-purple-50 space-y-1 text-xs">
                  <div className="font-bold text-purple-900">Split Summary</div>
                  {Object.entries(group.participant_totals).map(([name, amt]) => (
                    <div key={name} className="flex justify-between text-purple-800">
                      <span>{name}</span>
                      <span className="font-bold">₹{amt}</span>
                    </div>
                  ))}
                </div>

                <div className="pt-2 border-t flex justify-between font-extrabold text-base">
                  <span>Subtotal</span>
                  <span>₹{group.subtotal}</span>
                </div>

                <button
                  onClick={loadIntoHostCart}
                  disabled={busy}
                  className="w-full py-3 rounded-xl bg-[#1BA672] text-white font-extrabold text-xs uppercase hover:bg-[#158A5E] transition"
                >
                  {busy ? "Loading..." : "Load into My Cart & Checkout"}
                </button>
              </div>
            )}
          </div>
        </aside>
      </main>
    </div>
  );
};
