import React, { useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import { Sparkles, X } from "lucide-react";
import { GeniePage } from "../pages/GeniePage";

/**
 * Desktop floating AI toggle button + slide-over Genie AI assistant drawer.
 * Available on all desktop pages except `/genie` (which renders full-screen).
 */
export const GenieDrawer: React.FC = () => {
  const [open, setOpen] = useState(false);
  const location = useLocation();

  useEffect(() => {
    const onToggle = () => setOpen((v) => !v);
    window.addEventListener("twiggy:toggle-genie", onToggle);
    return () => window.removeEventListener("twiggy:toggle-genie", onToggle);
  }, []);

  // Automatically close drawer if user navigates to the full `/genie` page
  useEffect(() => {
    if (location.pathname === "/genie") setOpen(false);
  }, [location.pathname]);

  if (location.pathname === "/genie") return null;

  return (
    <>
      {/* Desktop Floating Toggle Button */}
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={open ? "Close Twiggy Genie AI" : "Open Twiggy Genie AI"}
        className={`hidden md:flex fixed bottom-6 right-6 z-40 items-center gap-2.5 px-5 py-3.5 rounded-full font-extrabold text-sm shadow-2xl transition-all duration-200 active:scale-95 ${
          open
            ? "bg-[#02060C] text-white hover:bg-gray-900"
            : "bg-gradient-to-r from-[#FC8019] to-[#E05300] text-white hover:shadow-orange-300/60 hover:scale-[1.03]"
        }`}
      >
        {open ? (
          <>
            <X className="w-5 h-5" />
            <span>Close AI</span>
          </>
        ) : (
          <>
            <Sparkles className="w-5 h-5" />
            <span>Genie AI</span>
            <span className="w-2 h-2 rounded-full bg-emerald-300 pulse-dot" />
          </>
        )}
      </button>

      {/* Desktop Slide-Over Docked AI Drawer */}
      {open && (
        <div
          className="hidden md:flex fixed top-20 right-5 bottom-20 w-[420px] max-w-[calc(100vw-40px)] z-50 rounded-3xl overflow-hidden shadow-[0_24px_70px_rgba(2,6,12,0.28)] border border-gray-200/90 bg-white flex-col"
          role="dialog"
          aria-label="Twiggy Genie AI Assistant"
        >
          <GeniePage embedded onClose={() => setOpen(false)} />
        </div>
      )}
    </>
  );
};
