import React, { useEffect, useState } from "react";
import { Check, Copy, LogOut, ShieldCheck, User, X } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { useCart } from "../context/CartContext";
import { apiFetch } from "../lib/api";
import { ALL_ALLERGENS, ALL_CITIES } from "../lib/cuisineArt";

export const ProfileModal: React.FC = () => {
  const {
    user,
    token,
    authModalOpen,
    closeAuthModal,
    login,
    register,
    loginDemo,
    updateProfile,
    logout,
  } = useAuth();
  const { showToast } = useCart();

  const [tab, setTab] = useState<"login" | "register">("login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [city, setCity] = useState("Bengaluru");
  const [address, setAddress] = useState("");
  const [diet, setDiet] = useState<"veg" | "jain" | "eggetarian" | "nonveg">("veg");
  const [allergens, setAllergens] = useState<string[]>([]);
  const [budget, setBudget] = useState(500);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [permToken, setPermToken] = useState<string | null>(null);
  const [permBusy, setPermBusy] = useState(false);

  useEffect(() => {
    if (user) {
      setName(user.name);
      setCity(user.city);
      setAddress(user.address_text);
      setDiet(user.diet);
      setAllergens(user.allergens || []);
      setBudget(user.default_budget);
    }
    setError(null);
  }, [user, authModalOpen]);

  if (!authModalOpen) return null;

  const toggleAllergen = (id: string) => {
    setAllergens((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (tab === "login") {
        await login(email, password);
        showToast("Signed in successfully!", "ok");
      } else {
        await register({
          name,
          email,
          password,
          city,
          address_text: address || undefined,
          diet,
          allergens,
          default_budget: Number(budget),
        });
        showToast("Account created & safety guardrails active!", "ok");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Authentication failed");
    } finally {
      setBusy(false);
    }
  };

  const handleProfileSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await updateProfile({
        name,
        city,
        address_text: address,
        diet,
        allergens,
        default_budget: Number(budget),
      });
      showToast("Profile & diet guardrails updated!", "ok");
      closeAuthModal();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save profile");
    } finally {
      setBusy(false);
    }
  };

  const copyToken = (val?: string | null) => {
    const target = val ?? token;
    if (!target) return;
    navigator.clipboard.writeText(target);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const generatePermanentToken = async () => {
    setPermBusy(true);
    try {
      const res = await apiFetch<{ token: string }>("/api/auth/mcp-token", { method: "POST" });
      setPermToken(res.token);
      copyToken(res.token);
      showToast("Permanent MCP token generated & copied! (Never expires)", "ok");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not generate token", "error");
    } finally {
      setPermBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" onClick={closeAuthModal} />

      <div className="relative bg-white rounded-3xl shadow-2xl w-full max-w-md max-h-[90vh] overflow-y-auto z-10 p-6">
        <button
          onClick={closeAuthModal}
          className="absolute top-4 right-4 p-2 rounded-xl hover:bg-gray-100"
        >
          <X className="w-5 h-5" />
        </button>

        {!user ? (
          <>
            <div className="flex items-center gap-2.5 mb-5">
              <div className="w-10 h-10 rounded-xl bg-orange-100 flex items-center justify-center text-[#FC8019]">
                <User className="w-5 h-5" />
              </div>
              <div>
                <h2 className="font-extrabold text-xl text-[#02060C]">Welcome to Twiggy</h2>
                <p className="text-xs text-gray-500">Sign in for personalized diet & allergen safety</p>
              </div>
            </div>

            <button
              onClick={async () => {
                setBusy(true);
                try {
                  await loginDemo();
                  showToast("Signed in as Demo User (veg, peanut-free)!", "ok");
                } catch (err) {
                  setError(err instanceof Error ? err.message : "Demo login failed");
                } finally {
                  setBusy(false);
                }
              }}
              className="w-full py-2.5 mb-4 rounded-xl bg-orange-50 border border-[#FC8019]/40 text-[#FC8019] font-bold text-sm hover:bg-orange-100 transition"
            >
              ⚡ Quick 1-Click Demo Login (demo@twiggy.in)
            </button>

            <div className="grid grid-cols-2 gap-1 p-1 bg-gray-100 rounded-xl mb-4">
              <button
                onClick={() => setTab("login")}
                className={`py-2 rounded-lg text-sm font-bold transition ${
                  tab === "login" ? "bg-white shadow text-[#02060C]" : "text-gray-500"
                }`}
              >
                Sign In
              </button>
              <button
                onClick={() => setTab("register")}
                className={`py-2 rounded-lg text-sm font-bold transition ${
                  tab === "register" ? "bg-white shadow text-[#02060C]" : "text-gray-500"
                }`}
              >
                Create Account
              </button>
            </div>

            <form onSubmit={handleAuthSubmit} className="space-y-3">
              {tab === "register" && (
                <input
                  required
                  type="text"
                  placeholder="Full Name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-gray-200 text-sm focus:border-[#FC8019] focus:outline-none"
                />
              )}
              <input
                required
                type="email"
                placeholder="Email address"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-gray-200 text-sm focus:border-[#FC8019] focus:outline-none"
              />
              <input
                required
                type="password"
                placeholder="Password (min 6 chars)"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-gray-200 text-sm focus:border-[#FC8019] focus:outline-none"
              />

              {tab === "register" && (
                <>
                  <div className="grid grid-cols-2 gap-2">
                    <select
                      value={city}
                      onChange={(e) => setCity(e.target.value)}
                      className="px-3 py-2.5 rounded-xl border border-gray-200 text-sm font-medium"
                    >
                      {ALL_CITIES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                    <select
                      value={diet}
                      onChange={(e) =>
                        setDiet(e.target.value as "veg" | "jain" | "eggetarian" | "nonveg")
                      }
                      className="px-3 py-2.5 rounded-xl border border-gray-200 text-sm font-medium"
                    >
                      <option value="veg">Pure Veg</option>
                      <option value="jain">Jain</option>
                      <option value="eggetarian">Eggetarian</option>
                      <option value="nonveg">Non-Veg</option>
                    </select>
                  </div>
                  <input
                    type="text"
                    placeholder="Delivery address (optional)"
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-gray-200 text-sm"
                  />
                  <div>
                    <div className="text-xs font-bold text-gray-500 mb-1.5">
                      Blocked Allergens (enforced in code)
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {ALL_ALLERGENS.map((a) => (
                        <button
                          type="button"
                          key={a.id}
                          onClick={() => toggleAllergen(a.id)}
                          className={`px-2.5 py-1 rounded-full text-xs font-bold border transition ${
                            allergens.includes(a.id)
                              ? "bg-red-600 text-white border-red-600"
                              : "bg-white text-gray-600 border-gray-200"
                          }`}
                        >
                          {a.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </>
              )}

              {error && <div className="text-xs text-red-600 font-semibold">{error}</div>}

              <button
                disabled={busy}
                type="submit"
                className="w-full py-3 rounded-xl bg-[#FC8019] hover:bg-[#E06600] text-white font-extrabold text-sm transition"
              >
                {busy ? "Please wait..." : tab === "login" ? "Sign In" : "Create Account"}
              </button>
            </form>
          </>
        ) : (
          <form onSubmit={handleProfileSave} className="space-y-4">
            <div className="flex items-center gap-2.5">
              <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-[#FC8019] to-[#E05300] text-white font-extrabold text-lg flex items-center justify-center">
                {user.name[0]?.toUpperCase()}
              </div>
              <div>
                <h2 className="font-extrabold text-lg text-[#02060C] leading-none">{user.name}</h2>
                <p className="text-xs text-gray-500 mt-1">{user.email}</p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-bold text-gray-500">City</label>
                <select
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  className="w-full mt-1 px-3 py-2 rounded-xl border border-gray-200 text-sm font-medium"
                >
                  {ALL_CITIES.map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-xs font-bold text-gray-500">Diet Preference</label>
                <select
                  value={diet}
                  onChange={(e) =>
                    setDiet(e.target.value as "veg" | "jain" | "eggetarian" | "nonveg")
                  }
                  className="w-full mt-1 px-3 py-2 rounded-xl border border-gray-200 text-sm font-medium"
                >
                  <option value="veg">Pure Veg</option>
                  <option value="jain">Jain</option>
                  <option value="eggetarian">Eggetarian</option>
                  <option value="nonveg">Non-Veg</option>
                </select>
              </div>
            </div>

            <div>
              <label className="text-xs font-bold text-gray-500">Delivery Address</label>
              <input
                type="text"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                className="w-full mt-1 px-3 py-2 rounded-xl border border-gray-200 text-sm"
              />
            </div>

            <div>
              <label className="text-xs font-bold text-gray-500">Default Budget (₹)</label>
              <input
                type="number"
                min={50}
                max={50000}
                value={budget}
                onChange={(e) => setBudget(Number(e.target.value))}
                className="w-full mt-1 px-3 py-2 rounded-xl border border-gray-200 text-sm font-bold"
              />
            </div>

            <div>
              <div className="flex items-center gap-1.5 text-xs font-bold text-gray-500 mb-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-[#1BA672]" />
                Blocked Allergens (enforced strictly in API & MCP)
              </div>
              <div className="flex flex-wrap gap-1.5">
                {ALL_ALLERGENS.map((a) => (
                  <button
                    type="button"
                    key={a.id}
                    onClick={() => toggleAllergen(a.id)}
                    className={`px-2.5 py-1 rounded-full text-xs font-bold border transition ${
                      allergens.includes(a.id)
                        ? "bg-red-600 text-white border-red-600"
                        : "bg-white text-gray-600 border-gray-200 hover:border-gray-400"
                    }`}
                  >
                    {a.label}
                  </button>
                ))}
              </div>
            </div>

            {/* MCP Bearer Token helper */}
            {token && (
              <div className="p-3 rounded-xl bg-gray-50 border border-gray-200 space-y-2">
                <div className="flex items-center justify-between text-[11px] font-bold text-gray-600">
                  <span>MCP Bearer Token (Claude / Cursor / Gemini CLI)</span>
                  <button
                    type="button"
                    onClick={() => copyToken(permToken ?? token)}
                    className="inline-flex items-center gap-1 text-[#FC8019] hover:underline"
                  >
                    {copied ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                    {copied ? "Copied!" : "Copy"}
                  </button>
                </div>
                <div className="font-mono text-[10px] text-gray-500 truncate">
                  {permToken ?? token}
                </div>
                <button
                  type="button"
                  onClick={generatePermanentToken}
                  disabled={permBusy}
                  className="w-full py-1.5 rounded-lg bg-[#02060C] text-white text-[11px] font-bold hover:bg-gray-800 transition"
                >
                  {permBusy
                    ? "Generating..."
                    : permToken
                      ? "✓ Permanent Token Active (Never Expires)"
                      : "Generate Permanent MCP Token (Never Expires)"}
                </button>
              </div>
            )}

            <div className="flex gap-2 pt-2">
              <button
                type="submit"
                disabled={busy}
                className="flex-1 py-2.5 rounded-xl bg-[#1BA672] text-white font-extrabold text-sm hover:bg-[#158A5E] transition"
              >
                {busy ? "Saving..." : "Save Safety Profile"}
              </button>
              <button
                type="button"
                onClick={() => {
                  logout();
                  closeAuthModal();
                }}
                className="px-4 py-2.5 rounded-xl bg-gray-100 text-gray-700 font-bold text-sm hover:bg-red-50 hover:text-red-600 flex items-center gap-1.5 transition"
              >
                <LogOut className="w-4 h-4" /> Logout
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
