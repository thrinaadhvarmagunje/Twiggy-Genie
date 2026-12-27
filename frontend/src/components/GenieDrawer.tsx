import React, { useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import { Mic, Sparkles, X } from "lucide-react";
import { useWakeWord } from "../context/WakeWordContext";
import { GeniePage } from "../pages/GeniePage";

/**
 * Desktop floating AI toggle button + slide-over Genie AI assistant drawer.
 * Automatically wakes up when the user says "Hey Twiggy"!
 */
export const GenieDrawer: React.FC = () => {
  const [open, setOpen] = useState(false);
  const location = useLocation();
  const { wakeSupported, wakeEnabled, wakeListening, wakeHint, toggleWakeWord, setGenieMicBusy } = useWakeWord();

  // Whenever desktop drawer closes, guarantee background "Hey Twiggy" wake mic resumes!
  useEffect(() => {
    if (!open && location.pathname !== "/genie") {
      setGenieMicBusy(false);
    }
  }, [open, location.pathname, setGenieMicBusy]);

  useEffect(() => {
    const onToggle = () => setOpen((v) => !v);
    const onWake = () => setOpen(true);
    window.addEventListener("twiggy:toggle-genie", onToggle);
    window.addEventListener("twiggy:wake-genie", onWake);
    return () => {
      window.removeEventListener("twiggy:toggle-genie", onToggle);
      window.removeEventListener("twiggy:wake-genie", onWake);
    };
  }, []);

  // Automatically close drawer if user navigates to the full `/genie` page
  useEffect(() => {
    if (location.pathname === "/genie") setOpen(false);
  }, [location.pathname]);

  if (location.pathname === "/genie") return null;

  return (
    <>
      {/* Desktop Floating Wake-Word Label + Toggle Button */}
      <div className="hidden md:flex fixed bottom-6 right-6 z-40 items-center gap-2.5">
        {!open && wakeSupported && (
          <button
            type="button"
            onClick={toggleWakeWord}
            title={
              wakeEnabled
                ? 'Listening for "Hey Twiggy" — click to mute wake word'
                : 'Click to enable hands-free "Hey Twiggy" wake word'
            }
            className={`px-3 py-1.5 rounded-full text-[11px] font-extrabold shadow-lg border flex items-center gap-1.5 transition ${
              wakeListening
                ? "bg-white text-[#02060C] border-emerald-300"
                : wakeEnabled
                  ? "bg-white text-[#02060C] border-orange-200"
                  : "bg-gray-100 text-gray-500 border-gray-200"
            }`}
          >
            <Mic
              className={`w-3 h-3 ${
                wakeListening ? "text-[#1BA672] animate-pulse" : wakeEnabled ? "text-[#FC8019]" : "text-gray-400"
              }`}
            />
            <span>
              {wakeHint
                ? wakeHint
                : wakeEnabled
                  ? 'Say "Hey Twiggy"'
                  : "Wake Word Off"}
            </span>
          </button>
        )}

        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-label={open ? "Close Twiggy Genie AI" : "Open Twiggy Genie AI"}
          className={`flex items-center gap-2.5 px-5 py-3.5 rounded-full font-extrabold text-sm shadow-2xl transition-all duration-200 active:scale-95 ${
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
      </div>

      {/* Desktop Slide-Over Docked AI Drawer (kept mounted when toggled once? Re-mounted cleanly!) */}
      <div
        className={`hidden md:flex fixed top-20 right-5 bottom-20 w-[420px] max-w-[calc(100vw-40px)] z-50 rounded-3xl overflow-hidden shadow-[0_24px_70px_rgba(2,6,12,0.28)] border border-gray-200/90 bg-white flex-col transition-all duration-200 ${
          open ? "opacity-100 pointer-events-auto translate-y-0" : "opacity-0 pointer-events-none translate-y-4"
        }`}
        role="dialog"
        aria-label="Twiggy Genie AI Assistant"
        aria-hidden={!open}
      >
        <GeniePage embedded onClose={() => setOpen(false)} />
      </div>
    </>
  );
};
