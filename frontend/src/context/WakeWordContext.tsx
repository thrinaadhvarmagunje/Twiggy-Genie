import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";

type SpeechRecLike = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((ev: {
    resultIndex: number;
    results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }>;
  }) => void) | null;
  onend: (() => void) | null;
  onerror: ((ev: { error?: string }) => void) | null;
  start: () => void;
  stop: () => void;
};

interface WakeWordContextValue {
  wakeSupported: boolean;
  wakeEnabled: boolean;
  wakeListening: boolean;
  wakeHint: string | null;
  toggleWakeWord: () => void;
  setGenieMicBusy: (busy: boolean) => void;
}

const WakeWordContext = createContext<WakeWordContextValue | null>(null);
const WAKE_STORAGE_KEY = "twiggy_hey_twiggy_enabled";
const LANG_STORAGE_KEY = "twiggy_voice_lang";

// Flexible fuzzy wake-phrase match (English, Tenglish, Hinglish, Telugu & Hindi scripts!)
const WAKE_REGEX =
  /\b(?:hey|hi|ok|okay|hello|heyy|ey)\s+(?:twiggy|twigi|tviggy|twigy|twigee|twigie|twiggie|swiggy)\b|హే\s*ట్విగ్గీ|హాయ్\s*ట్విగ్గీ|ఓకే\s*ట్విగ్గీ|ట్విగ్గీ|हे\s*ट्विगी|हाय\s*ट्विगी|ओके\s*ट्विगी|ट्विगी/i;

function playWakeChime() {
  try {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(523.25, ctx.currentTime); // C5
    osc.frequency.exponentialRampToValueAtTime(783.99, ctx.currentTime + 0.14); // G5
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.25);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.26);
  } catch {
    // ignore autoplay restriction
  }
}

export const WakeWordProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const navigate = useNavigate();
  const location = useLocation();

  const w = typeof window !== "undefined"
    ? (window as unknown as {
        SpeechRecognition?: new () => SpeechRecLike;
        webkitSpeechRecognition?: new () => SpeechRecLike;
      })
    : {};
  const wakeSupported = Boolean(w.SpeechRecognition || w.webkitSpeechRecognition);

  // Default ON so once user interacts or grants mic, "Hey Twiggy" wakes up automatically
  const [wakeEnabled, setWakeEnabled] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem(WAKE_STORAGE_KEY);
      return saved === null ? true : saved === "true";
    } catch {
      return true;
    }
  });
  const [wakeListening, setWakeListening] = useState(false);
  const [wakeHint, setWakeHint] = useState<string | null>(null);

  const enabledRef = useRef(wakeEnabled);
  const busyRef = useRef(false);
  const recRef = useRef<SpeechRecLike | null>(null);
  const restartTimerRef = useRef<number | null>(null);
  const lastTriggerRef = useRef<number>(0);

  useEffect(() => {
    enabledRef.current = wakeEnabled;
  }, [wakeEnabled]);

  const stopRecognizer = useCallback(() => {
    if (restartTimerRef.current) {
      window.clearTimeout(restartTimerRef.current);
      restartTimerRef.current = null;
    }
    try {
      recRef.current?.stop();
    } catch {
      // ignore
    }
    recRef.current = null;
    setWakeListening(false);
  }, []);

  const triggerWake = useCallback(
    (commandAfterWake: string) => {
      const now = Date.now();
      if (now - lastTriggerRef.current < 2200) return;
      lastTriggerRef.current = now;

      stopRecognizer();
      playWakeChime();

      const cleaned = commandAfterWake.trim();
      setWakeHint(cleaned ? `Heard: "${cleaned}"` : "Waking up Twiggy Genie...");
      window.setTimeout(() => setWakeHint(null), 2600);

      // Store pending wake payload ALWAYS so neither mobile route nav NOR desktop drawer mount drops the command!
      const win = window as unknown as { __twiggyPendingWake?: { command: string; ts: number } };
      win.__twiggyPendingWake = { command: cleaned, ts: Date.now() };
      const isMobile = window.innerWidth < 768;
      const navigatingToGenie = isMobile && location.pathname !== "/genie";
      if (navigatingToGenie) {
        navigate("/genie");
      } else {
        window.setTimeout(() => {
          window.dispatchEvent(
            new CustomEvent("twiggy:wake-genie", { detail: { command: cleaned } }),
          );
        }, 40);
      }
    },
    [location.pathname, navigate, stopRecognizer],
  );

  const isOnGeniePageRef = useRef(location.pathname === "/genie");

  const startRecognizer = useCallback(() => {
    if (!wakeSupported || !enabledRef.current || busyRef.current || isOnGeniePageRef.current) return;
    const SR = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!SR) return;
    if (recRef.current) return;

    try {
      const savedLang = localStorage.getItem(LANG_STORAGE_KEY) || "auto";
      const rec = new SR();
      rec.lang = savedLang === "auto" ? "en-IN" : savedLang;
      rec.continuous = true;
      rec.interimResults = true;

      rec.onresult = (ev) => {
        for (let i = ev.resultIndex; i < ev.results.length; i++) {
          const chunk = ev.results[i]?.[0]?.transcript || "";
          const match = chunk.match(WAKE_REGEX);
          if (match) {
            const after = chunk.slice((match.index || 0) + match[0].length);
            // If user paused right after "Hey Twiggy" OR spoke a full final command, trigger!
            if (ev.results[i].isFinal || after.trim().length === 0) {
              triggerWake(after);
              return;
            }
          }
        }
      };

      rec.onerror = (ev) => {
        const err = ev?.error || "";
        // If mic permission explicitly denied, disable cleanly instead of spinning
        if (err === "not-allowed" || err === "service-not-allowed") {
          setWakeEnabled(false);
          enabledRef.current = false;
          setWakeHint("Allow mic permission to use 'Hey Twiggy'");
          stopRecognizer();
        }
      };

      rec.onend = () => {
        recRef.current = null;
        setWakeListening(false);
        if (enabledRef.current && !busyRef.current && !isOnGeniePageRef.current) {
          restartTimerRef.current = window.setTimeout(() => {
            startRecognizer();
          }, 700);
        }
      };

      recRef.current = rec;
      rec.start();
      setWakeListening(true);
    } catch {
      recRef.current = null;
      setWakeListening(false);
    }
  }, [wakeSupported, stopRecognizer, triggerWake]);

  // Stop wake mic on /genie (Android Chrome allows only 1 mic owner) AND RESTART IT when returning Home/other pages!
  useEffect(() => {
    const onGenie = location.pathname === "/genie";
    isOnGeniePageRef.current = onGenie;
    if (onGenie) {
      stopRecognizer();
    } else if (enabledRef.current) {
      busyRef.current = false;
      if (restartTimerRef.current) window.clearTimeout(restartTimerRef.current);
      restartTimerRef.current = window.setTimeout(() => {
        startRecognizer();
      }, 450);
    }
  }, [location.pathname, stopRecognizer, startRecognizer]);

  // Auto-start on mount, on tab focus return, and on user gestures (so wake word NEVER stays dead!)
  useEffect(() => {
    if (!wakeSupported || !wakeEnabled) {
      stopRecognizer();
      return;
    }
    startRecognizer();
    const tryResume = () => {
      if (
        enabledRef.current &&
        !busyRef.current &&
        !isOnGeniePageRef.current &&
        !recRef.current &&
        document.visibilityState === "visible"
      ) {
        startRecognizer();
      }
    };
    const onLangChange = () => {
      stopRecognizer();
      if (enabledRef.current && !busyRef.current && !isOnGeniePageRef.current) {
        restartTimerRef.current = window.setTimeout(() => startRecognizer(), 200);
      }
    };
    window.addEventListener("pointerdown", tryResume, { passive: true });
    document.addEventListener("visibilitychange", tryResume);
    window.addEventListener("twiggy:lang-changed", onLangChange);
    return () => {
      window.removeEventListener("pointerdown", tryResume);
      document.removeEventListener("visibilitychange", tryResume);
      window.removeEventListener("twiggy:lang-changed", onLangChange);
      stopRecognizer();
    };
  }, [wakeSupported, wakeEnabled, startRecognizer, stopRecognizer]);

  const setGenieMicBusy = useCallback(
    (busy: boolean) => {
      busyRef.current = busy;
      if (busy) {
        stopRecognizer();
      } else if (enabledRef.current && !isOnGeniePageRef.current) {
        if (restartTimerRef.current) window.clearTimeout(restartTimerRef.current);
        restartTimerRef.current = window.setTimeout(() => {
          startRecognizer();
        }, 550);
      }
    },
    [stopRecognizer, startRecognizer],
  );

  const toggleWakeWord = useCallback(() => {
    setWakeEnabled((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(WAKE_STORAGE_KEY, String(next));
      } catch {
        // ignore
      }
      if (!next) {
        stopRecognizer();
        setWakeHint(null);
      }
      return next;
    });
  }, [stopRecognizer]);

  return (
    <WakeWordContext.Provider
      value={{
        wakeSupported,
        wakeEnabled,
        wakeListening,
        wakeHint,
        toggleWakeWord,
        setGenieMicBusy,
      }}
    >
      {children}
    </WakeWordContext.Provider>
  );
};

export function useWakeWord() {
  const ctx = useContext(WakeWordContext);
  if (!ctx) {
    return {
      wakeSupported: false,
      wakeEnabled: false,
      wakeListening: false,
      wakeHint: null,
      toggleWakeWord: () => {},
      setGenieMicBusy: () => {},
    };
  }
  return ctx;
}
