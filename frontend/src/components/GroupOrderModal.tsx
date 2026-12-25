import React, { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Check, Copy, Users, X } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { useCart } from "../context/CartContext";
import { apiFetch } from "../lib/api";
import type { GroupOrderData } from "../lib/types";

interface Props {
  open: boolean;
  onClose: () => void;
  restaurantId: string;
  restaurantName: string;
}

export const GroupOrderModal: React.FC<Props> = ({
  open,
  onClose,
  restaurantId,
  restaurantName,
}) => {
  const { user, openAuthModal } = useAuth();
  const { showToast } = useCart();
  const navigate = useNavigate();

  const [title, setTitle] = useState(`${restaurantName} Group Order`);
  const [created, setCreated] = useState<GroupOrderData | null>(null);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);

  if (!open) return null;

  const handleCreate = async () => {
    if (!user) {
      openAuthModal();
      return;
    }
    setBusy(true);
    try {
      const g = await apiFetch<GroupOrderData>("/api/groups", {
        method: "POST",
        body: JSON.stringify({ restaurant_id: restaurantId, title }),
      });
      setCreated(g);
      showToast("Group order link created!", "ok");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not create group order", "error");
    } finally {
      setBusy(false);
    }
  };

  const shareUrl = created ? `${window.location.origin}/group/${created.code}` : "";

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" onClick={onClose} />
      <div className="relative bg-white rounded-3xl shadow-2xl w-full max-w-md p-6 z-10">
        <button onClick={onClose} className="absolute top-4 right-4 p-2 rounded-xl hover:bg-gray-100">
          <X className="w-5 h-5" />
        </button>

        <div className="flex items-center gap-2.5 mb-4">
          <div className="w-10 h-10 rounded-xl bg-purple-100 text-purple-700 flex items-center justify-center">
            <Users className="w-5 h-5" />
          </div>
          <div>
            <h2 className="font-extrabold text-lg text-[#02060C]">Start a Group Order</h2>
            <p className="text-xs text-gray-500">Friends add their items via one shared link</p>
          </div>
        </div>

        {!created ? (
          <div className="space-y-4">
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-gray-200 text-sm font-medium focus:border-purple-500 focus:outline-none"
            />
            <button
              onClick={handleCreate}
              disabled={busy}
              className="w-full py-3 rounded-xl bg-purple-600 hover:bg-purple-700 text-white font-extrabold text-sm transition"
            >
              {busy ? "Creating..." : "Generate Shareable Link"}
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="p-3.5 rounded-xl bg-purple-50 border border-purple-200">
              <div className="text-xs font-bold text-purple-800 mb-1">Share this link with friends:</div>
              <div className="flex items-center gap-2">
                <input
                  readOnly
                  value={shareUrl}
                  className="flex-1 bg-white px-2.5 py-1.5 rounded-lg text-xs font-mono border border-purple-200"
                />
                <button
                  onClick={() => {
                    navigator.clipboard.writeText(shareUrl);
                    setCopied(true);
                    setTimeout(() => setCopied(false), 2000);
                  }}
                  className="px-3 py-1.5 rounded-lg bg-purple-600 text-white text-xs font-bold flex items-center gap-1"
                >
                  {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  {copied ? "Copied" : "Copy"}
                </button>
              </div>
            </div>
            <button
              onClick={() => {
                onClose();
                navigate(`/group/${created.code}`);
              }}
              className="w-full py-3 rounded-xl bg-[#FC8019] text-white font-extrabold text-sm hover:bg-[#E06600] transition"
            >
              Open Group Order Room ({created.code})
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
