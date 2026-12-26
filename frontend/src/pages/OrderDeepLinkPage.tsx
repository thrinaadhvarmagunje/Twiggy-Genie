import React, { useEffect } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";

/**
 * Handles incoming deep links such as:
 *   /order?item=spicy+biryani&max_price=300
 *   /order?item=masala+dosa&qty=2
 *   web+twiggygenie://order?item=biryani&max_price=300
 *
 * Bridges PWA Shortcuts, Siri/Google Routines, and Android App Actions (via TWA/Capacitor)
 * straight into Genie AI with the ordering prompt pre-filled and auto-sent.
 */
export const OrderDeepLinkPage: React.FC = () => {
  const [params] = useSearchParams();
  const navigate = useNavigate();

  useEffect(() => {
    const rawItem = params.get("item") || params.get("query") || params.get("q") || "";
    const maxPrice = params.get("max_price") || params.get("price") || "";
    const qty = params.get("qty") || params.get("quantity") || "";
    const action = (params.get("action") || "").toLowerCase();

    if (action === "track") {
      navigate("/orders", { replace: true });
      return;
    }

    // Handle protocol_handlers URL wrapping if passed as `?url=web+twiggygenie://order?...`
    const protocolUrl = params.get("url");
    if (protocolUrl && !rawItem) {
      try {
        const parsed = new URL(protocolUrl.replace(/^web\+twiggygenie:/, "https:"));
        const pItem = parsed.searchParams.get("item") || "";
        const pPrice = parsed.searchParams.get("max_price") || "";
        const prompt = [
          pItem ? `Order ${pItem}` : "Order food",
          pPrice ? `under ₹${pPrice}` : "",
        ]
          .filter(Boolean)
          .join(" ");
        navigate(`/genie?prompt=${encodeURIComponent(prompt)}`, { replace: true });
        return;
      } catch {
        // fall through
      }
    }

    const parts: string[] = [];
    if (rawItem) {
      parts.push(qty ? `Order ${qty} ${rawItem}` : `Order ${rawItem}`);
    } else {
      parts.push("Something nice");
    }
    if (maxPrice) parts.push(`under ₹${maxPrice}`);

    const prompt = parts.join(" ");
    navigate(`/genie?prompt=${encodeURIComponent(prompt)}`, { replace: true });
  }, [params, navigate]);

  return (
    <div className="min-h-screen bg-[#F8F8FA] flex items-center justify-center p-6 text-center">
      <div className="bg-white rounded-3xl shadow-card p-8 max-w-sm w-full">
        <div className="text-4xl mb-3 animate-bounce">🧞‍♂️</div>
        <h1 className="font-extrabold text-lg text-[#02060C]">Opening Twiggy Genie...</h1>
        <p className="text-xs text-gray-500 mt-1">Preparing your voice / deep-link order</p>
      </div>
    </div>
  );
};
