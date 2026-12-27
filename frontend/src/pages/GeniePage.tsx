import React, { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  AlertTriangle,
  Bot,
  ChevronDown,
  ChevronRight,
  LocateFixed,
  Maximize2,
  Mic,
  MicOff,
  Send,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Volume2,
  VolumeX,
  Wrench,
  X,
} from "lucide-react";
import { Navbar } from "../components/Navbar";
import { OrderTrackingCard } from "../components/OrderTrackingCard";
import { useAuth } from "../context/AuthContext";
import { useCart } from "../context/CartContext";
import { useOrderNotifications } from "../context/OrderNotificationContext";
import { useWakeWord } from "../context/WakeWordContext";
import { apiFetch, getAgentChatUrl, getAgentTranscribeUrl, getStoredToken } from "../lib/api";
import type { Cart, Order, OrderPreview, ToolTrace, UserAddress } from "../lib/types";

interface PriceComparisonOption {
  option_number: number;
  dish_id: string;
  dish_name: string;
  price: number;
  eta_minutes: number;
  distance_km: number;
  restaurant_id: string;
  restaurant_name: string;
  restaurant_rating: number;
}

interface PriceComparison {
  query: string;
  city: string;
  count: number;
  options: PriceComparisonOption[];
}

interface ChatMsg {
  id: string;
  role: "user" | "assistant";
  content: string;
  traces?: ToolTrace[];
  preview?: OrderPreview | null;
  order?: Order | null;
  priceComparison?: PriceComparison | null;
  highValuePrompt?: boolean;
  ignoredInjection?: boolean;
}

const QUICK_PROMPTS = [
  "Order something spicy under ₹300 in 30 minutes",
  "Get me a light Jain lunch",
  "Yaar kuch teekha veg order karo 350 ke andar",
  "Something nice",
  "Order 10 paneer biryanis for the office",
  "My usual order",
];

// Simple browser SpeechRecognition typing (supports continuous + interimResults for pause tolerance)
type SpeechRecognitionLike = {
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

interface GeniePageProps {
  embedded?: boolean;
  onClose?: () => void;
}

export const GeniePage: React.FC<GeniePageProps> = ({ embedded = false, onClose }) => {
  const { user, openAuthModal, liveCoords, gpsLoading, enableLiveLocation } = useAuth();
  const { cart, checkoutOpen, setCartDirect, setCheckoutOpen, showToast } = useCart();
  const { watchOrdersNow } = useOrderNotifications();
  const { setGenieMicBusy } = useWakeWord();
  const [searchParams] = useSearchParams();

  const [messages, setMessages] = useState<ChatMsg[]>([
    {
      id: "welcome",
      role: "assistant",
      content:
        "Hi! I'm **Twiggy Genie** 🧞‍♂️ — powered by MCP tools & Vercel AI SDK. Tell me what you're craving in English, Hinglish, or Telugu — I'll compare prices across nearby restaurants, ask your payment preference (**UPI vs Pay on Delivery**), and stream live order tracking!",
    },
  ]);
  const [input, setInput] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [expandedTraces, setExpandedTraces] = useState<Record<string, boolean>>({});
  const [savedAddresses, setSavedAddresses] = useState<UserAddress[]>([]);
  const [voiceEnabled, setVoiceEnabled] = useState(false);
  const checkoutOpenRef = useRef(false);
  const silentTurnsRef = useRef(0);
  useEffect(() => {
    checkoutOpenRef.current = checkoutOpen;
    if (checkoutOpen) {
      // Immediately pause mic & voice while user is completing Razorpay Checkout payment!
      manualStopRef.current = true;
      stopListening();
      stopSpeaking();
      setVoiceStatus(null);
    }
  }, [checkoutOpen]);
  const [voiceLang, setVoiceLang] = useState<"auto" | "en-IN" | "hi-IN" | "te-IN">(() => {
    try {
      const saved = localStorage.getItem("twiggy_voice_lang");
      if (saved === "en-IN" || saved === "hi-IN" || saved === "te-IN" || saved === "auto") {
        return saved;
      }
    } catch {
      // ignore
    }
    return "auto";
  });

  const handleVoiceLangChange = (next: "auto" | "en-IN" | "hi-IN" | "te-IN") => {
    setVoiceLang(next);
    try {
      localStorage.setItem("twiggy_voice_lang", next);
    } catch {
      // ignore
    }
    window.dispatchEvent(new CustomEvent("twiggy:lang-changed", { detail: { lang: next } }));
    // If mic is currently listening, restart immediately in the newly selected language!
    if (listening) {
      stopListening();
      window.setTimeout(() => startListeningRef.current(), 220);
    }
    const labels: Record<string, string> = {
      auto: "Mix (EN / Hinglish / Tenglish)",
      "en-IN": "English (India)",
      "hi-IN": "हिंदी (Hindi)",
      "te-IN": "తెలుగు (Telugu)",
    };
    showToast(`Voice language set to ${labels[next]}`, "ok");
  };
  const [detectedLangBadge, setDetectedLangBadge] = useState<string | null>(null);
  const [listening, setListening] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [voiceStatus, setVoiceStatus] = useState<string | null>(null);
  const [micLevel, setMicLevel] = useState(0);
  const [latestOrder, setLatestOrder] = useState<Order | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const sentInitialRef = useRef(false);
  const voiceEnabledRef = useRef(false);
  const streamingRef = useRef(false);
  const startListeningRef = useRef<() => void>(() => {});
  const sendMessageRef = useRef<(t?: string) => void>(() => {});
  const speakTimerRef = useRef<number | null>(null);
  const revealIntervalRef = useRef<number | null>(null);
  const silenceTimerRef = useRef<number | null>(null);
  const manualStopRef = useRef(false);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const vadRafRef = useRef<number | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const voiceLangRef = useRef(voiceLang);
  const detectedLangRef = useRef<string | null>(null);
  const lastNotHeardRef = useRef<number>(0);
  useEffect(() => {
    detectedLangRef.current = detectedLangBadge;
  }, [detectedLangBadge]);
  const activeRevealRef = useRef<{
    assistantId: string;
    fullReply: string;
    pendingCards?: Partial<ChatMsg>;
  } | null>(null);
  const activeUtterRef = useRef<SpeechSynthesisUtterance | null>(null);
  const speechSessionRef = useRef(0);

  useEffect(() => {
    voiceLangRef.current = voiceLang;
  }, [voiceLang]);

  // Tell background "Hey Twiggy" wake listener to pause while Genie mic/TTS is active
  useEffect(() => {
    setGenieMicBusy(listening || speaking);
    return () => setGenieMicBusy(false);
  }, [listening, speaking, setGenieMicBusy]);

  useEffect(() => {
    voiceEnabledRef.current = voiceEnabled;
  }, [voiceEnabled]);

  useEffect(() => {
    streamingRef.current = streaming;
  }, [streaming]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [messages, streaming]);

  // Auto-send prompt passed from HomePage hero
  useEffect(() => {
    const p = searchParams.get("prompt");
    if (p && user && !sentInitialRef.current) {
      sentInitialRef.current = true;
      sendMessage(p);
    }
  }, [searchParams, user]);

  const langToBcp47 = (detected?: string): string => {
    if (detected === "telugu" || detected === "tenglish") return "te-IN";
    if (detected === "hindi" || detected === "hinglish") return "hi-IN";
    return "en-IN";
  };

  const stopListening = () => {
    manualStopRef.current = true;
    if (silenceTimerRef.current) {
      window.clearTimeout(silenceTimerRef.current);
      silenceTimerRef.current = null;
    }
    if (vadRafRef.current) {
      window.cancelAnimationFrame(vadRafRef.current);
      vadRafRef.current = null;
    }
    try {
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
        mediaRecorderRef.current.stop();
      }
    } catch {
      // ignore
    }
    mediaRecorderRef.current = null;
    try {
      mediaStreamRef.current?.getTracks().forEach((tr) => tr.stop());
    } catch {
      // ignore
    }
    mediaStreamRef.current = null;
    try {
      audioCtxRef.current?.close();
    } catch {
      // ignore
    }
    audioCtxRef.current = null;
    try {
      recognitionRef.current?.stop();
    } catch {
      // ignore
    }
    recognitionRef.current = null;
    setListening(false);
  };

  const flushActiveReveal = () => {
    const active = activeRevealRef.current;
    if (active) {
      activeRevealRef.current = null;
      setMessages((prev) =>
        prev.map((m) =>
          m.id === active.assistantId
            ? { ...m, content: active.fullReply, ...(active.pendingCards || {}) }
            : m,
        ),
      );
    }
  };

  const getNotHeardPrompt = (): { text: string; langKey: string } => {
    const selected = voiceLangRef.current;
    const detected = (detectedLangRef.current || "").toLowerCase();
    const key =
      selected === "te-IN"
        ? "telugu"
        : selected === "hi-IN"
          ? "hindi"
          : selected === "en-IN"
            ? "english"
            : detected || "english";
    const map: Record<string, string> = {
      telugu: "క్షమించండి, మీ వాయిస్ సరిగ్గా వినిపించలేదు. దయచేసి మళ్ళీ చెప్పండి!",
      tenglish: "Sorry, mee voice clear ga vinipinchaledhu. Please malli cheppandi!",
      hindi: "माफ़ कीजिए, आपकी आवाज़ साफ़ सुनाई नहीं दी। कृपया फिर से बोलें!",
      hinglish: "Sorry, aapki awaaz clear nahi aayi. Please dobara boliye!",
      english: "Sorry, I didn't hear you clearly. Please speak again!",
    };
    return { text: map[key] || map.english, langKey: key };
  };

  const notifyVoiceNotHeard = (langOverride?: string) => {
    if (checkoutOpenRef.current || manualStopRef.current) return;
    const now = Date.now();
    if (now - lastNotHeardRef.current < 1500) return;
    lastNotHeardRef.current = now;
    if (langOverride) detectedLangRef.current = langOverride;
    const { text, langKey } = getNotHeardPrompt();
    const msgId = `retry_${now}`;
    setVoiceStatus(text);
    setMessages((prev) => [
      ...prev,
      { id: msgId, role: "assistant", content: voiceEnabledRef.current ? "" : text },
    ]);
    if (voiceEnabledRef.current) {
      // Speak the localized retry prompt in sync with the chat bubble!
      speakAndSyncText(text, msgId, langKey);
    }
  };

  const stopSpeaking = () => {
    speechSessionRef.current += 1;
    if (speakTimerRef.current) {
      window.clearTimeout(speakTimerRef.current);
      speakTimerRef.current = null;
    }
    if (revealIntervalRef.current) {
      window.clearInterval(revealIntervalRef.current);
      revealIntervalRef.current = null;
    }
    activeUtterRef.current = null;
    if ("speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    // ALWAYS restore full reply text so a bubble can NEVER stay frozen mid-sentence!
    flushActiveReveal();
    setSpeaking(false);
  };

  /**
   * Browser Web Speech API listener (used for explicit EN / HI / TE or as seamless fallback
   * when Gemini audio transcription is unavailable).
   */
  const startWebSpeechListening = (langOverride?: string) => {
    const w = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    const SR = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!SR) {
      alert("Voice input is not supported in this browser. Try Chrome or Edge!");
      return;
    }
    stopSpeaking();
    stopListening();
    manualStopRef.current = false;

    try {
      const rec = new SR();
      rec.lang = langOverride || (voiceLangRef.current === "auto" ? "en-IN" : voiceLangRef.current);
      rec.continuous = true;
      rec.interimResults = true;
      let finalText = "";
      let latestCombined = "";
      let submitted = false;

      const commitTranscript = () => {
        if (submitted) return;
        const payload = latestCombined.trim();
        if (!payload) return;
        submitted = true;
        manualStopRef.current = true;
        if (silenceTimerRef.current) {
          window.clearTimeout(silenceTimerRef.current);
          silenceTimerRef.current = null;
        }
        try {
          rec.stop();
        } catch {
          // ignore
        }
        recognitionRef.current = null;
        setListening(false);
        setInput(payload);
        setVoiceStatus(`Heard: "${payload}"`);
        window.setTimeout(() => {
          sendMessageRef.current(payload);
        }, 60);
      };

      const resetSilenceTimer = () => {
        if (silenceTimerRef.current) window.clearTimeout(silenceTimerRef.current);
        silenceTimerRef.current = window.setTimeout(commitTranscript, 2400);
      };

      rec.onresult = (ev) => {
        let interim = "";
        for (let i = ev.resultIndex; i < ev.results.length; i++) {
          const piece = ev.results[i]?.[0]?.transcript || "";
          if (ev.results[i].isFinal) {
            finalText += (finalText ? " " : "") + piece.trim();
          } else {
            interim += piece;
          }
        }
        latestCombined = `${finalText} ${interim}`.replace(/\s{2,}/g, " ").trim();
        if (latestCombined) {
          setInput(latestCombined);
          setVoiceStatus(`Listening (pause 2.4s to send): "${latestCombined}"`);
          resetSilenceTimer();
        }
      };

      rec.onerror = (ev) => {
        if (ev?.error === "no-speech" && !manualStopRef.current) return;
        if (silenceTimerRef.current) {
          window.clearTimeout(silenceTimerRef.current);
          silenceTimerRef.current = null;
        }
        setListening(false);
        recognitionRef.current = null;
        if (!latestCombined && !manualStopRef.current) {
          silentTurnsRef.current += 1;
          notifyVoiceNotHeard();
        }
      };

      rec.onend = () => {
        recognitionRef.current = null;
        if (latestCombined && !submitted && !manualStopRef.current) {
          commitTranscript();
          return;
        }
        setListening(false);
        if (!submitted && !streamingRef.current) {
          setVoiceStatus(null);
        }
      };

      recognitionRef.current = rec;
      setListening(true);
      setVoiceStatus("Listening... take your time (pauses allowed!)");
      rec.start();
    } catch {
      setListening(false);
      setVoiceStatus("Tap mic to speak again.");
    }
  };

  /**
   * TRUE Auto-Detect Multilingual Voice Recording (English + Telugu + Hindi + Tenglish + Hinglish):
   * Records raw audio via MediaRecorder with live AnalyserNode silence detection (2.2s pause tolerance),
   * then transcribes via Gemini 2.5 Flash native audio (`POST /api/agent/transcribe`).
   * Seamlessly falls back to Web Speech API if unavailable or rate-limited!
   */
  const startAutoGeminiListening = async () => {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      startWebSpeechListening("en-IN");
      return;
    }
    stopSpeaking();
    manualStopRef.current = true;
    stopListening();
    // Immediately tell WakeWordContext to release Android/iOS exclusive mic lock
    setGenieMicBusy(true);

    try {
      // Short 220ms settle lets mobile OS finish closing any prior SpeechRecognition session
      await new Promise((r) => window.setTimeout(r, 220));
      manualStopRef.current = false;
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      mediaStreamRef.current = stream;

      const mimeType =
        typeof MediaRecorder.isTypeSupported === "function" &&
        MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
          ? "audio/webm;codecs=opus"
          : typeof MediaRecorder.isTypeSupported === "function" &&
              MediaRecorder.isTypeSupported("audio/webm")
            ? "audio/webm"
            : typeof MediaRecorder.isTypeSupported === "function" &&
                MediaRecorder.isTypeSupported("audio/mp4")
              ? "audio/mp4"
              : typeof MediaRecorder.isTypeSupported === "function" &&
                  MediaRecorder.isTypeSupported("audio/ogg;codecs=opus")
                ? "audio/ogg;codecs=opus"
                : "";

      const recorderOpts: MediaRecorderOptions = mimeType
        ? { mimeType, audioBitsPerSecond: 64000 }
        : { audioBitsPerSecond: 64000 };
      const recorder = new MediaRecorder(stream, recorderOpts);
      const chunks: Blob[] = [];
      mediaRecorderRef.current = recorder;

      // Adaptive noise-floor VAD: calibrates room/fan noise during first 450ms so:
      // - Quiet room + soft voice (RMS ~0.007) IS ALWAYS detected!
      // - Loud fan + complete silence NEVER gets uploaded or hallucinated!
      let spokeAtLeastOnce = false;
      let loudFrames = 0;
      let peakRms = 0;
      let ambientSum = 0;
      let ambientCount = 0;
      let ambientRms = 0.004;
      let vadEverRan = false;
      let lastLoudTs = Date.now();
      let lastLevelUiTs = 0;
      const startTs = Date.now();
      const AC =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const audioCtx = new AC();
      audioCtxRef.current = audioCtx;
      if (audioCtx.state === "suspended") {
        await audioCtx.resume().catch(() => {});
      }
      const source = audioCtx.createMediaStreamSource(stream);
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 512;
      source.connect(analyser);
      const buf = new Uint8Array(analyser.frequencyBinCount);

      const checkSilence = () => {
        if (!mediaRecorderRef.current || mediaRecorderRef.current.state !== "recording") return;
        const now = Date.now();
        const elapsed = now - startTs;
        if (audioCtx.state === "running") {
          vadEverRan = true;
          analyser.getByteTimeDomainData(buf);
          let sum = 0;
          for (let i = 0; i < buf.length; i++) {
            const v = (buf[i] - 128) / 128;
            sum += v * v;
          }
          const rms = Math.sqrt(sum / buf.length);

          // Update live visual mic level meter ~12 times/sec
          if (now - lastLevelUiTs > 80) {
            lastLevelUiTs = now;
            setMicLevel(Math.min(100, Math.round(rms * 1400)));
          }

          // Phase 1 (0–450ms): measure ambient room/fan baseline (ignore trailing speaker echo)
          if (elapsed < 450) {
            ambientSum += rms;
            ambientCount += 1;
            ambientRms = Math.max(0.0015, ambientSum / ambientCount);
            vadRafRef.current = window.requestAnimationFrame(checkSilence);
            return;
          }

          if (rms > peakRms) peakRms = rms;
          const speechThresh = Math.max(0.0055, Math.min(0.022, ambientRms * 2.5));
          if (rms > speechThresh) {
            loudFrames += 1;
            if (loudFrames >= 2) {
              spokeAtLeastOnce = true;
            }
            lastLoudTs = now;
          }
        }
        // Auto-stop after 1.9s quiet following speech, or 8s if completely silent, or 12s max
        const silentTooLong = !spokeAtLeastOnce && elapsed > 8000;
        const finishedSpeaking = spokeAtLeastOnce && now - lastLoudTs > 1900;
        if (finishedSpeaking || silentTooLong || elapsed > 12000) {
          try {
            recorder.stop();
          } catch {
            // ignore
          }
          return;
        }
        vadRafRef.current = window.requestAnimationFrame(checkSilence);
      };

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunks.push(ev.data);
      };

      recorder.onstop = async () => {
        if (vadRafRef.current) {
          window.cancelAnimationFrame(vadRafRef.current);
          vadRafRef.current = null;
        }
        setMicLevel(0);
        stream.getTracks().forEach((tr) => tr.stop());
        mediaStreamRef.current = null;
        mediaRecorderRef.current = null;
        try {
          audioCtx.close();
        } catch {
          // ignore
        }
        audioCtxRef.current = null;
        setListening(false);

        // If user manually stopped or CheckoutModal opened, NEVER upload stale audio!
        if (manualStopRef.current || checkoutOpenRef.current) {
          return;
        }

        // Adaptive silence gate: blocks pure flatline/fan silence while letting soft speech through!
        const minSpeechPeak = Math.max(0.009, ambientRms * 1.8);
        if (vadEverRan && !spokeAtLeastOnce && peakRms < minSpeechPeak) {
          silentTurnsRef.current += 1;
          notifyVoiceNotHeard();
          return;
        }

        const actualMime = recorder.mimeType || mimeType || "audio/webm";
        const blob = new Blob(chunks, { type: actualMime });
        if (blob.size < 1800) {
          silentTurnsRef.current += 1;
          notifyVoiceNotHeard();
          return;
        }
        setVoiceStatus("Transcribing (Auto: EN / తెలుగు / हिंदी / Mix)...");
        try {
          const b64 = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onloadend = () => resolve(String(reader.result || ""));
            reader.onerror = reject;
            reader.readAsDataURL(blob);
          });
          const token = getStoredToken();
          const resp = await fetch(getAgentTranscribeUrl(), {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              ...(token ? { Authorization: `Bearer ${token}` } : {}),
            },
            body: JSON.stringify({
              audio_base64: b64,
              mime_type: actualMime.split(";")[0],
            }),
          });
          if (!resp.ok) {
            throw new Error("Transcribe fallback");
          }
          const data = (await resp.json()) as {
            transcript?: string;
            detected_language?: string;
          };
          const transcript = (data.transcript || "").trim();
          const lowTr = transcript.toLowerCase().replace(/[^a-z0-9_ ]/g, "").trim();
          if (!transcript || !lowTr || lowTr === "no_speech" || lowTr === "no speech" || lowTr === "silence") {
            silentTurnsRef.current += 1;
            notifyVoiceNotHeard(data.detected_language);
            return;
          }
          silentTurnsRef.current = 0;
          if (data.detected_language) setDetectedLangBadge(data.detected_language);
          setInput(transcript);
          setVoiceStatus(`Heard (${data.detected_language || "auto"}): "${transcript}"`);
          window.setTimeout(() => {
            if (!checkoutOpenRef.current) {
              sendMessageRef.current(transcript);
            }
          }, 80);
        } catch {
          setVoiceStatus("Auto audio unavailable — switching to browser mic...");
          startWebSpeechListening("en-IN");
        }
      };

      recorder.start(250);
      setListening(true);
      setVoiceStatus("Auto-Listening: Speak in EN, తెలుగు, हिंदी, Tenglish or Hinglish...");
      vadRafRef.current = window.requestAnimationFrame(checkSilence);
    } catch {
      // Permission denied or unsupported -> clean fallback to Web Speech API
      startWebSpeechListening("en-IN");
    }
  };

  /**
   * Smart mic launcher:
   * - In `auto` mode -> Gemini 2.5 Flash native audio auto-detects EN / తెలుగు / हिंदी / Tenglish / Hinglish!
   * - In explicit EN / HI / TE mode -> instant browser Web Speech API!
   */
  const startListening = () => {
    if (voiceLangRef.current === "auto") {
      startAutoGeminiListening();
    } else {
      startWebSpeechListening(voiceLangRef.current);
    }
  };

  useEffect(() => {
    startListeningRef.current = startListening;
  });

  /**
   * Rock-solid sentence-chunked TTS + synchronized progressive text reveal:
   * - Splits long replies (esp. Telugu/Hindi Unicode!) into <=150-char natural sentence chunks
   *   to avoid Chrome's notorious 15-second SpeechSynthesis cutoff bug.
   * - Holds `activeUtterRef` to prevent Chrome GC from silently killing speech mid-sentence.
   * - Stores `activeRevealRef` so even if interrupted, 100% of `fullReply` is always displayed!
   */
  const splitSpeechChunks = (text: string, maxLen = 260): string[] => {
    const clean = text
      .replace(/[*_`#|>]/g, " ")
      .replace(/\s{2,}/g, " ")
      .trim();
    if (!clean) return [];
    const sentences = clean.split(/(?<=[.!?।])\s+/);
    const chunks: string[] = [];
    for (const s of sentences) {
      if (s.length <= maxLen) {
        chunks.push(s);
      } else {
        const words = s.split(" ");
        let buf = "";
        for (const w of words) {
          if ((buf + " " + w).trim().length > maxLen) {
            if (buf.trim()) chunks.push(buf.trim());
            buf = w;
          } else {
            buf = (buf ? buf + " " : "") + w;
          }
        }
        if (buf.trim()) chunks.push(buf.trim());
      }
    }
    return chunks.slice(0, 8);
  };

  const speakAndSyncText = (
    fullReply: string,
    assistantId: string,
    detected?: string,
    pendingCards?: Partial<ChatMsg>,
    onRevealComplete?: () => void,
  ) => {
    const chunks = splitSpeechChunks(fullReply);
    const canSpeak = voiceEnabledRef.current && "speechSynthesis" in window && chunks.length > 0;
    if (!canSpeak) {
      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantId ? { ...m, content: fullReply, ...(pendingCards || {}) } : m,
        ),
      );
      onRevealComplete?.();
      return;
    }

    stopListening();
    stopSpeaking();

    const mySession = speechSessionRef.current;
    activeRevealRef.current = { assistantId, fullReply, pendingCards };

    // Pre-compute weighted chunk spans by actual character length so delivery/ETA details stay in lockstep!
    const totalChunkChars = Math.max(1, chunks.reduce((sum, c) => sum + c.length, 0));
    const chunkStarts: number[] = [];
    const chunkSpans: number[] = [];
    let acc = 0;
    for (const c of chunks) {
      chunkStarts.push(acc / totalChunkChars);
      chunkSpans.push(c.length / totalChunkChars);
      acc += c.length;
    }

    // Clear bubble initially so words & action cards reveal cleanly WITH the voice
    setMessages((prev) =>
      prev.map((m) => (m.id === assistantId ? { ...m, content: "" } : m)),
    );

    const totalLen = Math.max(1, fullReply.length);
    const revealToRatio = (ratio: number) => {
      if (speechSessionRef.current !== mySession) return;
      const targetLen = Math.min(totalLen, Math.max(1, Math.ceil(totalLen * ratio)));
      let cut = targetLen;
      while (cut < totalLen && !/\s/.test(fullReply[cut])) cut++;
      const partial = fullReply.slice(0, cut);
      setMessages((prev) =>
        prev.map((m) => (m.id === assistantId ? { ...m, content: partial } : m)),
      );
    };

    const lang = voiceLangRef.current === "auto" ? langToBcp47(detected) : voiceLangRef.current;
    let chunkIdx = 0;
    let completed = false;
    const finishAll = () => {
      if (completed || speechSessionRef.current !== mySession) return;
      completed = true;
      if (speakTimerRef.current) {
        window.clearTimeout(speakTimerRef.current);
        speakTimerRef.current = null;
      }
      if (revealIntervalRef.current) {
        window.clearInterval(revealIntervalRef.current);
        revealIntervalRef.current = null;
      }
      activeUtterRef.current = null;
      flushActiveReveal();
      setSpeaking(false);
      onRevealComplete?.();
      // Only auto-reopen mic strictly AFTER speechSynthesis finishes AND CheckoutModal is closed!
      if (voiceEnabledRef.current && !checkoutOpenRef.current && silentTurnsRef.current < 2) {
        setVoiceStatus("Response complete — opening mic...");
        const waitUntilSilentAndListen = (attempt = 0) => {
          if (
            !voiceEnabledRef.current ||
            streamingRef.current ||
            checkoutOpenRef.current ||
            speechSessionRef.current !== mySession
          ) {
            return;
          }
          const synthBusy =
            "speechSynthesis" in window &&
            (window.speechSynthesis.speaking || window.speechSynthesis.pending);
          if (synthBusy && attempt < 40) {
            window.setTimeout(() => waitUntilSilentAndListen(attempt + 1), 300);
            return;
          }
          setVoiceStatus("Your turn — listening...");
          startListeningRef.current();
        };
        window.setTimeout(() => waitUntilSilentAndListen(0), 1100);
      } else {
        setVoiceStatus(null);
      }
    };

    const speakNextChunk = () => {
      if (completed || speechSessionRef.current !== mySession) return;
      if (chunkIdx >= chunks.length) {
        finishAll();
        return;
      }
      const chunkText = chunks[chunkIdx];
      const baseRatio = chunkStarts[chunkIdx];
      const spanRatio = chunkSpans[chunkIdx];

      if (revealIntervalRef.current) {
        window.clearInterval(revealIntervalRef.current);
        revealIntervalRef.current = null;
      }
      if (speakTimerRef.current) {
        window.clearTimeout(speakTimerRef.current);
        speakTimerRef.current = null;
      }

      const utter = new SpeechSynthesisUtterance(chunkText);
      utter.lang = lang;
      // Prefer on-device localService voice (ZERO cloud TTS lag over mobile data!)
      try {
        const voices = window.speechSynthesis.getVoices?.() || [];
        const langPrefix = lang.split("-")[0].toLowerCase();
        const bestVoice =
          voices.find((v) => v.localService && v.lang.toLowerCase() === lang.toLowerCase()) ||
          voices.find((v) => v.localService && v.lang.toLowerCase().startsWith(langPrefix)) ||
          voices.find((v) => v.lang.toLowerCase() === lang.toLowerCase()) ||
          voices.find((v) => v.lang.toLowerCase().startsWith(langPrefix));
        if (bestVoice) utter.voice = bestVoice;
      } catch {
        // ignore voice picker errors
      }
      utter.rate = lang.startsWith("te") || lang.startsWith("hi") ? 1.02 : 1.05;
      activeUtterRef.current = utter;

      const chunkWords = Math.max(1, chunkText.split(/\s+/).length);
      let wStep = 0;
      let boundaryHit = false;
      let timerStarted = false;
      // Smooth calibrated cadence (faster response, zero lagging behind mobile speech)
      const msPerChar = lang.startsWith("te") || lang.startsWith("hi") ? 66 : 50;
      const msPerWord = Math.max(
        95,
        Math.min(290, Math.round((chunkText.length * msPerChar) / chunkWords)),
      );

      // Start progressive word reveal on `onstart` (or quickly at 220ms so text never feels frozen!)
      const beginRevealTimer = () => {
        if (timerStarted || boundaryHit || speechSessionRef.current !== mySession) return;
        timerStarted = true;
        if (revealIntervalRef.current) window.clearInterval(revealIntervalRef.current);
        revealIntervalRef.current = window.setInterval(() => {
          if (boundaryHit || speechSessionRef.current !== mySession) return;
          wStep += 1;
          const frac = Math.min(0.98, wStep / chunkWords);
          revealToRatio(baseRatio + spanRatio * frac);
          if (wStep >= chunkWords && revealIntervalRef.current) {
            window.clearInterval(revealIntervalRef.current);
            revealIntervalRef.current = null;
          }
        }, msPerWord);
      };

      const startFallbackId = window.setTimeout(beginRevealTimer, 220);

      utter.onboundary = (ev) => {
        if (typeof ev.charIndex === "number" && speechSessionRef.current === mySession) {
          boundaryHit = true;
          window.clearTimeout(startFallbackId);
          if (revealIntervalRef.current) {
            window.clearInterval(revealIntervalRef.current);
            revealIntervalRef.current = null;
          }
          const frac = Math.min(1, (ev.charIndex + 6) / Math.max(1, chunkText.length));
          revealToRatio(baseRatio + spanRatio * frac);
        }
      };

      let chunkDone = false;
      const advance = () => {
        if (chunkDone || speechSessionRef.current !== mySession) return;
        chunkDone = true;
        window.clearTimeout(startFallbackId);
        if (revealIntervalRef.current) {
          window.clearInterval(revealIntervalRef.current);
          revealIntervalRef.current = null;
        }
        revealToRatio(baseRatio + spanRatio);
        chunkIdx += 1;
        speakNextChunk();
      };

      utter.onstart = () => {
        window.clearTimeout(startFallbackId);
        setSpeaking(true);
        setVoiceStatus("Speaking in sync... (tap mic to interrupt)");
        beginRevealTimer();
      };
      utter.onend = advance;
      utter.onerror = advance;
      // Generous timeout that checks if browser is STILL actively speaking (esp. slower Telugu/Hindi voices)
      const waitChunkTimeout = (waited = 0) => {
        if (chunkDone || speechSessionRef.current !== mySession) return;
        const stillSpeaking =
          "speechSynthesis" in window &&
          (window.speechSynthesis.speaking || window.speechSynthesis.pending);
        const maxHardMs = Math.max(12000, chunkText.length * 190);
        if (stillSpeaking && waited < maxHardMs) {
          speakTimerRef.current = window.setTimeout(() => waitChunkTimeout(waited + 1000), 1000);
          return;
        }
        advance();
      };
      const initialChunkMs = Math.max(6000, chunkText.length * 140);
      speakTimerRef.current = window.setTimeout(() => waitChunkTimeout(initialChunkMs), initialChunkMs);
      window.speechSynthesis.speak(utter);
    };

    speakNextChunk();
  };

  const toggleVoiceInput = () => {
    if (listening) {
      manualStopRef.current = true;
      stopListening();
      setVoiceStatus(null);
      return;
    }
    silentTurnsRef.current = 0;
    // Tapping mic naturally activates interactive voice replies too!
    if (!voiceEnabled) {
      setVoiceEnabled(true);
      voiceEnabledRef.current = true;
    }
    startListening();
  };

  // Listen for global "Hey Twiggy" wake word AND consume any pending wake from mobile navigation!
  useEffect(() => {
    const handleWakeCommand = (rawCmd?: string) => {
      const cmd = (rawCmd || "").trim();
      setVoiceEnabled(true);
      voiceEnabledRef.current = true;
      if (cmd) {
        setVoiceStatus(`Heard "Hey Twiggy" → "${cmd}"`);
        window.setTimeout(() => sendMessageRef.current(cmd), 150);
      } else {
        const greetId = `wake_${Date.now()}`;
        const greetText = "Yes! I'm listening — what would you like to order today?";
        setMessages((prev) => [...prev, { id: greetId, role: "assistant", content: "" }]);
        speakAndSyncText(greetText, greetId, "english");
      }
    };

    const win = window as unknown as { __twiggyPendingWake?: { command: string; ts: number } };
    const onWake = (ev: Event) => {
      delete win.__twiggyPendingWake;
      const custom = ev as CustomEvent<{ command?: string }>;
      handleWakeCommand(custom.detail?.command);
    };
    window.addEventListener("twiggy:wake-genie", onWake);

    // Consume pending wake command if user said "Hey Twiggy" before /genie or desktop drawer finished mounting
    if (win.__twiggyPendingWake && Date.now() - win.__twiggyPendingWake.ts < 8000) {
      const pending = win.__twiggyPendingWake;
      delete win.__twiggyPendingWake;
      window.setTimeout(() => handleWakeCommand(pending.command), 120);
    }

    return () => window.removeEventListener("twiggy:wake-genie", onWake);
  }, []);

  useEffect(() => {
    if (!user) {
      setSavedAddresses([]);
      return;
    }
    apiFetch<{ addresses: UserAddress[] }>("/api/addresses")
      .then((res) => setSavedAddresses(res.addresses || []))
      .catch(() => {});
  }, [user]);

  useEffect(() => {
    return () => {
      stopListening();
      stopSpeaking();
    };
  }, []);

  const sendMessage = async (textOverride?: string) => {
    const text = (textOverride ?? input).trim();
    if (!text || streamingRef.current) return;
    if (!user) {
      openAuthModal();
      return;
    }
    stopListening();
    setInput("");
    setVoiceStatus(null);

    const userMsg: ChatMsg = { id: `u_${Date.now()}`, role: "user", content: text };
    const assistantId = `a_${Date.now()}`;
    const placeholder: ChatMsg = {
      id: assistantId,
      role: "assistant",
      content: "",
      traces: [],
    };

    const historyForApi = [...messages, userMsg]
      .filter((m) => m.id !== "welcome")
      .map((m) => ({ role: m.role, content: m.content }));

    setMessages((prev) => [...prev, userMsg, placeholder]);
    setStreaming(true);

    try {
      const token = getStoredToken();
      const resp = await fetch(getAgentChatUrl(), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ messages: historyForApi }),
      });

      if (!resp.ok || !resp.body) {
        throw new Error(`Agent request failed (${resp.status})`);
      }

      const reader = resp.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let currentEvent = "message";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const lines = buffer.split("\n");
        buffer = lines.pop() || "";

        for (const rawLine of lines) {
          const line = rawLine.trim();
          if (line.startsWith("event:")) {
            currentEvent = line.slice(6).trim();
          } else if (line.startsWith("data:")) {
            const dataStr = line.slice(5).trim();
            if (!dataStr) continue;
            try {
              const data = JSON.parse(dataStr);
              if (currentEvent === "tool") {
                setMessages((prev) =>
                  prev.map((m) =>
                    m.id === assistantId
                      ? { ...m, traces: [...(m.traces || []), data as ToolTrace] }
                      : m,
                  ),
                );
              } else if (currentEvent === "delta") {
                // When Voice Mode is OFF, show real SSE streamed chunks immediately!
                // When Voice Mode is ON, hold text reveal until `speakAndSyncText` syncs word-by-word with TTS!
                if (!voiceEnabledRef.current) {
                  setMessages((prev) =>
                    prev.map((m) =>
                      m.id === assistantId ? { ...m, content: m.content + (data.text || "") } : m,
                    ),
                  );
                }
              } else if (currentEvent === "done") {
                if (data.cart) setCartDirect(data.cart as Cart);
                if (data.order) {
                  setLatestOrder(data.order as Order);
                  watchOrdersNow();
                }
                if (data.detected_language) setDetectedLangBadge(data.detected_language);
                if (data.preview?.saved_addresses && Array.isArray(data.preview.saved_addresses)) {
                  setSavedAddresses(data.preview.saved_addresses as UserAddress[]);
                }
                const shouldOpenRzp = Boolean(data.open_razorpay_checkout);
                const triggerRzpCheckout = shouldOpenRzp
                  ? () => {
                      showToast("Opening Razorpay Checkout...", "ok");
                      setCheckoutOpen(true);
                    }
                  : undefined;
                const fullReply = data.reply || "";
                const cardsPayload: Partial<ChatMsg> = {
                  preview: data.preview || null,
                  order: data.order || null,
                  priceComparison: data.price_comparison || null,
                  highValuePrompt: Boolean(data.high_value_prompt),
                  ignoredInjection: Boolean(data.ignored_injection),
                };
                if (fullReply && voiceEnabledRef.current) {
                  // Hold action cards & Razorpay popup until text+voice finishes so nothing jumps ahead!
                  speakAndSyncText(
                    fullReply,
                    assistantId,
                    data.detected_language,
                    cardsPayload,
                    triggerRzpCheckout,
                  );
                } else {
                  setMessages((prev) =>
                    prev.map((m) =>
                      m.id === assistantId
                        ? {
                            ...m,
                            content: fullReply || m.content,
                            ...cardsPayload,
                          }
                        : m,
                    ),
                  );
                  if (triggerRzpCheckout) {
                    window.setTimeout(triggerRzpCheckout, 250);
                  }
                }
              }
            } catch {
              // ignore chunk JSON error
            }
          }
        }
      }
    } catch (err) {
      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantId
            ? { ...m, content: `Sorry, something went wrong: ${err instanceof Error ? err.message : "Error"}` }
            : m,
        ),
      );
    } finally {
      setStreaming(false);
    }
  };

  useEffect(() => {
    sendMessageRef.current = sendMessage;
  });

  const renderMarkdownLite = (text: string) => {
    const normalized = text.replace(/^\s*\*\s+/gm, "• ");
    const parts = normalized.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
    return parts.map((p, i) => {
      if (p.startsWith("**") && p.endsWith("**")) {
        return (
          <strong key={i} className="font-extrabold">
            {p.slice(2, -2)}
          </strong>
        );
      }
      if (p.startsWith("`") && p.endsWith("`")) {
        return (
          <code
            key={i}
            className="px-1.5 py-0.5 rounded bg-orange-100/80 text-[#C2410C] font-mono text-[12px] font-bold"
          >
            {p.slice(1, -1)}
          </code>
        );
      }
      return <span key={i}>{p}</span>;
    });
  };

  const chatCard = (
    <section
      className={
        embedded
          ? "bg-white flex flex-col h-full w-full overflow-hidden"
          : "lg:col-span-8 bg-white rounded-2xl sm:rounded-3xl shadow-card border border-gray-100 flex flex-col h-[calc(100dvh-146px)] md:h-[calc(100vh-130px)] min-h-[420px] overflow-hidden"
      }
    >
      {/* Chat Header */}
      <div className="px-3.5 sm:px-5 py-3 border-b border-gray-100 flex items-center justify-between gap-2 bg-gradient-to-r from-orange-50/70 to-white shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-8 h-8 sm:w-10 sm:h-10 rounded-xl sm:rounded-2xl bg-gradient-to-br from-[#FC8019] to-[#E05300] text-white flex items-center justify-center shadow shrink-0">
            <Sparkles className="w-4 h-4 sm:w-5 sm:h-5" />
          </div>
          <div className="min-w-0">
            <h1 className="font-extrabold text-[13px] sm:text-base text-[#02060C] leading-none truncate">
              Twiggy Genie AI
            </h1>
            {!embedded && (
              <p className="hidden sm:flex text-[11px] text-gray-500 mt-0.5 items-center gap-1 truncate">
                <ShieldCheck className="w-3 h-3 text-[#1BA672] shrink-0" />
                MCP tools • EN / తెలుగు / हिंदी
              </p>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1.5 flex-nowrap shrink-0">
          {!embedded && (
            <button
              onClick={async () => {
                const err = await enableLiveLocation();
                if (err) showToast(err, "warn");
                else showToast("Live GPS enabled for Genie suggestions!", "ok");
              }}
              disabled={gpsLoading}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-bold border transition ${
                liveCoords
                  ? "bg-emerald-50 border-emerald-300 text-[#1BA672]"
                  : "bg-white border-gray-200 text-gray-600 hover:border-[#1BA672]"
              }`}
            >
              <LocateFixed className={`w-3.5 h-3.5 ${gpsLoading ? "animate-spin" : ""}`} />
              <span className="hidden sm:inline">{liveCoords ? "GPS Live" : "Use GPS"}</span>
            </button>
          )}
          <select
            value={voiceLang}
            onChange={(e) => handleVoiceLangChange(e.target.value as "auto" | "en-IN" | "hi-IN" | "te-IN")}
            className="px-2 py-1.5 rounded-xl text-[11px] font-bold border border-gray-200 bg-white text-gray-600"
            title="Auto uses Gemini 2.5 Flash audio to auto-detect EN, తెలుగు, हिंदी, Tenglish & Hinglish!"
          >
            <option value="auto">Auto</option>
            <option value="en-IN">EN</option>
            <option value="hi-IN">हिंदी</option>
            <option value="te-IN">తెలుగు</option>
          </select>
          {!embedded && detectedLangBadge && (
            <span className="hidden sm:inline-block px-2 py-1 rounded-full bg-orange-50 text-[#FC8019] text-[10px] font-extrabold uppercase border border-orange-200">
              {detectedLangBadge}
            </span>
          )}
          <button
            onClick={() => setVoiceEnabled((v) => !v)}
            title="Toggle voice replies (TTS)"
            className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-bold border transition ${
              voiceEnabled
                ? "bg-orange-50 border-[#FC8019] text-[#FC8019]"
                : "bg-white border-gray-200 text-gray-500"
            }`}
          >
            {voiceEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
            {!embedded && <span className="hidden sm:inline">{voiceEnabled ? "Voice On" : "Voice Off"}</span>}
          </button>
          {embedded && (
            <>
              <Link
                to="/genie"
                onClick={onClose}
                title="Open full page"
                className="p-1.5 rounded-xl border border-gray-200 text-gray-500 hover:text-[#FC8019] hover:border-orange-200 transition"
              >
                <Maximize2 className="w-3.5 h-3.5" />
              </Link>
              <button
                onClick={onClose}
                title="Close Genie AI"
                className="p-1.5 rounded-xl border border-gray-200 text-gray-600 hover:bg-gray-100 transition"
              >
                <X className="w-4 h-4" />
              </button>
            </>
          )}
        </div>
      </div>

          {/* Messages */}
          <div ref={scrollRef} className="flex-1 overflow-y-auto p-5 space-y-5">
            {!user && (
              <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 flex items-center justify-between gap-3">
                <div className="text-xs font-semibold text-amber-900">
                  Sign in so Genie can enforce your personal diet, allergen &amp; budget guardrails.
                </div>
                <button
                  onClick={openAuthModal}
                  className="px-4 py-2 rounded-xl bg-[#FC8019] text-white text-xs font-bold shrink-0"
                >
                  Sign In
                </button>
              </div>
            )}

            {messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex flex-col ${msg.role === "user" ? "items-end" : "items-start"}`}
              >
                {/* Collapsible Tool-Call Trace (G1) */}
                {msg.traces && msg.traces.length > 0 && (
                  <div className="mb-2 w-full max-w-xl space-y-1.5">
                    {msg.traces.map((t, idx) => {
                      const key = `${msg.id}-${idx}`;
                      const open = Boolean(expandedTraces[key]);
                      return (
                        <div
                          key={key}
                          className={`rounded-xl border text-xs overflow-hidden ${
                            t.status === "blocked"
                              ? "border-red-200 bg-red-50/70"
                              : t.status === "error"
                                ? "border-amber-200 bg-amber-50"
                                : "border-gray-200 bg-gray-50"
                          }`}
                        >
                          <button
                            onClick={() =>
                              setExpandedTraces((prev) => ({ ...prev, [key]: !prev[key] }))
                            }
                            className="w-full px-3 py-2 flex items-center justify-between gap-2 text-left"
                          >
                            <span className="inline-flex items-center gap-1.5 font-mono font-bold text-gray-800 truncate">
                              {open ? (
                                <ChevronDown className="w-3.5 h-3.5 shrink-0" />
                              ) : (
                                <ChevronRight className="w-3.5 h-3.5 shrink-0" />
                              )}
                              <Wrench className="w-3 h-3 text-[#FC8019] shrink-0" />
                              <span>{t.tool}</span>
                              <span
                                className={`px-1.5 py-0.5 rounded text-[9px] uppercase font-sans font-extrabold ${
                                  t.status === "blocked"
                                    ? "bg-red-600 text-white"
                                    : t.status === "error"
                                      ? "bg-amber-500 text-white"
                                      : "bg-emerald-600 text-white"
                                }`}
                              >
                                {t.status}
                              </span>
                            </span>
                            <span className="text-[10px] text-gray-400 shrink-0">
                              {t.duration_ms}ms
                            </span>
                          </button>
                          {open && (
                            <div className="px-3 pb-2.5 pt-1 border-t border-gray-200/70 space-y-1 font-mono text-[10px] text-gray-600">
                              <div>
                                <strong>args:</strong> {JSON.stringify(t.args)}
                              </div>
                              <div>
                                <strong>summary:</strong> {t.summary}
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Message Bubble */}
                <div
                  className={`max-w-xl rounded-2xl px-4 py-3 text-sm leading-relaxed whitespace-pre-line ${
                    msg.role === "user"
                      ? "bg-[#02060C] text-white rounded-br-sm font-medium"
                      : "bg-[#F8F8FA] text-[#02060C] border border-gray-100 rounded-bl-sm"
                  }`}
                >
                  {msg.role === "assistant" && msg.content === "" && streaming ? (
                    <span className="inline-flex items-center gap-2 text-gray-400">
                      <Bot className="w-4 h-4 animate-bounce text-[#FC8019]" />
                      Thinking &amp; calling MCP tools...
                    </span>
                  ) : (
                    renderMarkdownLite(msg.content)
                  )}
                </div>

                {/* Interactive Price Comparison Cards across Restaurants */}
                {msg.priceComparison && msg.priceComparison.options.length > 1 && (
                  <div className="mt-2.5 w-full max-w-xl grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {msg.priceComparison.options.map((opt) => (
                      <button
                        key={opt.dish_id}
                        onClick={() =>
                          sendMessage(`order ${opt.dish_name} from ${opt.restaurant_name}`)
                        }
                        className="text-left p-3 rounded-2xl bg-white border border-orange-200 hover:border-[#FC8019] hover:shadow-md transition"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-extrabold text-xs text-[#02060C] truncate">
                            {opt.option_number}. {opt.restaurant_name}
                          </span>
                          <span className="font-extrabold text-sm text-[#FC8019]">
                            ₹{opt.price}
                          </span>
                        </div>
                        <div className="text-[11px] text-gray-600 truncate mt-0.5">
                          {opt.dish_name}
                        </div>
                        <div className="text-[10px] font-semibold text-gray-400 mt-1">
                          ETA {opt.eta_minutes}m • {opt.distance_km} km • ★{opt.restaurant_rating}
                        </div>
                      </button>
                    ))}
                  </div>
                )}

                {/* Inline Preview Confirm + Explicit Payment Choice Action */}
                {msg.preview && (
                  <div className="mt-2.5 w-full max-w-xl rounded-2xl border-2 border-[#1BA672]/40 bg-emerald-50/50 p-4 space-y-2.5">
                    <div className="flex items-center justify-between text-xs font-extrabold text-emerald-900">
                      <span>Confirm &amp; Choose Payment • {msg.preview.restaurant_name}</span>
                      <span className="font-mono text-[10px] bg-white px-2 py-0.5 rounded border">
                        {msg.preview.confirmation_id.slice(0, 14)}…
                      </span>
                    </div>
                    <div className="text-xs text-gray-700">
                      Total <strong>₹{msg.preview.total}</strong> • ETA ~{msg.preview.eta_minutes}m
                      • {msg.preview.delivery_address}
                    </div>
                    {savedAddresses.length > 0 && (
                      <div className="space-y-1">
                        <div className="flex items-center justify-between text-[10px] font-bold uppercase text-emerald-800">
                          <span>Choose Delivery Address</span>
                          <Link
                            to="/account?tab=addresses"
                            className="text-[#FC8019] hover:underline normal-case font-bold"
                          >
                            + Add Address
                          </Link>
                        </div>
                        <div className="flex gap-1.5 flex-wrap">
                          {savedAddresses.map((addr) => {
                            const active =
                              msg.preview?.delivery_address?.trim() === addr.address_text.trim();
                            const icon =
                              addr.label === "Home" ? "🏠" : addr.label === "Work" ? "💼" : "📍";
                            return (
                              <button
                                key={addr.id}
                                type="button"
                                onClick={() => sendMessage(`deliver to ${addr.label} address`)}
                                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition ${
                                  active
                                    ? "bg-[#282C3F] text-white border-[#282C3F]"
                                    : "bg-white text-gray-700 border-emerald-200 hover:border-[#FC8019]"
                                }`}
                              >
                                {icon} {addr.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                    <div className="flex gap-2 flex-wrap">
                      <button
                        onClick={() => setCheckoutOpen(true)}
                        className="px-4 py-2 rounded-xl bg-blue-600 text-white text-xs font-extrabold hover:bg-blue-700"
                      >
                        💳 Pay Online (Razorpay UPI)
                      </button>
                      <button
                        onClick={() =>
                          sendMessage(
                            msg.highValuePrompt
                              ? "yes, confirm high-value order, pay on delivery"
                              : "yes, pay on delivery",
                          )
                        }
                        className="px-4 py-2 rounded-xl bg-[#1BA672] text-white text-xs font-extrabold hover:bg-[#158A5E]"
                      >
                        {msg.highValuePrompt
                          ? "⚠️ Confirm >₹2,000 (COD)"
                          : "💵 Pay on Delivery (COD)"}
                      </button>
                    </div>
                  </div>
                )}

                {/* G3: Inline Live SSE Order Tracking inside chat! */}
                {msg.order && (
                  <div className="mt-3 w-full max-w-xl">
                    <OrderTrackingCard initialOrder={msg.order} compact />
                  </div>
                )}

                {msg.ignoredInjection && (
                  <div className="mt-1.5 inline-flex items-center gap-1.5 text-[11px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-full">
                    <AlertTriangle className="w-3 h-3" /> Prompt injection blocked in restaurant data
                  </div>
                )}
              </div>
            ))}
          </div>

          {/* Quick Prompt Chips */}
          <div className="px-5 py-2 border-t border-gray-100 flex gap-2 overflow-x-auto hide-scrollbar">
            {QUICK_PROMPTS.map((qp) => (
              <button
                key={qp}
                onClick={() => sendMessage(qp)}
                disabled={streaming}
                className="shrink-0 px-3 py-1.5 rounded-full bg-orange-50 hover:bg-orange-100 text-[#FC8019] text-xs font-bold border border-orange-200/70 transition"
              >
                {qp}
              </button>
            ))}
          </div>

          {/* Live Interactive Voice Status Pill */}
          {(listening || speaking || voiceStatus) && (
            <div className="px-4 py-1.5 bg-orange-50 border-t border-orange-100 flex items-center justify-between text-[11px] font-bold text-[#FC8019]">
              <span className="flex items-center gap-1.5 truncate min-w-0">
                <span
                  className={`w-2 h-2 rounded-full shrink-0 ${
                    listening
                      ? "bg-red-500 animate-pulse"
                      : speaking
                        ? "bg-[#1BA672] animate-pulse"
                        : "bg-[#FC8019]"
                  }`}
                />
                {listening && (
                  <span
                    className="inline-flex items-center w-10 h-1.5 rounded-full bg-orange-200/80 overflow-hidden shrink-0"
                    aria-hidden="true"
                  >
                    <span
                      className="h-full bg-red-500 transition-all duration-75"
                      style={{ width: `${Math.max(8, micLevel)}%` }}
                    />
                  </span>
                )}
                <span className="truncate">{voiceStatus}</span>
              </span>
              <button
                type="button"
                onClick={() => {
                  manualStopRef.current = true;
                  stopListening();
                  stopSpeaking();
                  setMicLevel(0);
                  setVoiceEnabled(false);
                  setVoiceStatus(null);
                }}
                className="text-gray-500 hover:text-red-600 ml-2 shrink-0"
              >
                Stop Voice
              </button>
            </div>
          )}

          {/* Input Bar with Voice Mic (large 44px mobile touch targets & no iOS zoom) */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              sendMessage();
            }}
            className="p-3 sm:p-4 border-t border-gray-100 bg-white flex items-center gap-2"
          >
            <button
              type="button"
              onClick={toggleVoiceInput}
              title="Voice Ordering (Speech-to-Text)"
              className={`w-11 h-11 flex items-center justify-center rounded-xl border transition shrink-0 active:scale-95 ${
                listening
                  ? "bg-red-600 text-white border-red-600 animate-pulse"
                  : "bg-gray-100 text-gray-700 border-gray-200 hover:bg-orange-50 hover:text-[#FC8019]"
              }`}
            >
              {listening ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
            </button>
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder='Ask in EN, Hindi, Telugu...'
              className="flex-1 min-w-0 px-3.5 py-3 rounded-xl bg-gray-100 text-base sm:text-sm font-medium focus:bg-white focus:border-[#FC8019] border border-transparent focus:outline-none"
            />
            <button
              type="submit"
              disabled={streaming || !input.trim()}
              className="w-11 h-11 flex items-center justify-center rounded-xl bg-[#FC8019] hover:bg-[#E06600] text-white disabled:opacity-50 transition shrink-0 shadow active:scale-95"
            >
              <Send className="w-5 h-5" />
            </button>
          </form>
        </section>
  );

  if (embedded) {
    return chatCard;
  }

  return (
    <div className="min-h-[100dvh] bg-[#F8F8FA] flex flex-col pb-16 md:pb-0">
      <Navbar />

      <div className="flex-1 max-w-7xl w-full mx-auto px-2 sm:px-6 py-2 sm:py-5 grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-5">
        {/* LEFT: Streaming Genie Chat */}
        {chatCard}

        {/* RIGHT: Live Cart Panel + Active Tracker (desktop sidebar; mobile uses bottom Cart tab!) */}
        <aside className="hidden lg:block lg:col-span-4 space-y-5">
          <div className="bg-white rounded-3xl shadow-card border border-gray-100 p-5">
            <div className="flex items-center justify-between mb-3">
              <h2 className="font-extrabold text-base text-[#02060C] flex items-center gap-2">
                <ShoppingBag className="w-4 h-4 text-[#1BA672]" /> Live Cart
              </h2>
              {cart?.restaurant_name && (
                <span className="text-[11px] font-bold text-[#FC8019] truncate max-w-[140px]">
                  {cart.restaurant_name}
                </span>
              )}
            </div>

            {!cart || cart.items.length === 0 ? (
              <div className="py-8 text-center text-xs text-gray-400 font-medium">
                Items Genie adds via MCP appear here live!
              </div>
            ) : (
              <div className="space-y-3">
                <div className="divide-y divide-gray-100">
                  {cart.items.map((it) => (
                    <div key={it.dish_id} className="py-2 flex justify-between text-sm">
                      <span className="font-medium text-gray-800 truncate pr-2">
                        {it.quantity}× {it.dish_name}
                      </span>
                      <span className="font-bold shrink-0">₹{it.line_total}</span>
                    </div>
                  ))}
                </div>
                <div className="pt-2 border-t border-gray-200 flex justify-between font-extrabold text-base">
                  <span>To Pay</span>
                  <span>₹{cart.total}</span>
                </div>
                {cart.requires_high_value_confirm && (
                  <div className="text-[11px] font-bold text-red-700 bg-red-50 border border-red-200 rounded-xl p-2">
                    ⚠️ Exceeds ₹2,000 safety limit — requires explicit double confirmation.
                  </div>
                )}
                <button
                  onClick={() => setCheckoutOpen(true)}
                  className="w-full py-3 rounded-xl bg-[#1BA672] text-white font-extrabold text-xs uppercase tracking-wide hover:bg-[#158A5E] transition"
                >
                  Checkout with Razorpay UPI
                </button>
              </div>
            )}
          </div>

          {user && (
            <div className="bg-white rounded-3xl shadow-card border border-gray-100 p-5 space-y-2">
              <div className="text-xs font-extrabold uppercase text-gray-400 flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-[#1BA672]" /> Active Guardrails (In Code)
              </div>
              <div className="text-xs text-gray-600 space-y-1">
                <div>
                  Diet: <strong className="uppercase text-[#02060C]">{user.diet}</strong>
                </div>
                <div>
                  Blocked allergens:{" "}
                  <strong className="text-red-600">
                    {user.allergens.length > 0 ? user.allergens.join(", ") : "None"}
                  </strong>
                </div>
                <div>
                  City: <strong>{user.city}</strong> • Budget: <strong>₹{user.default_budget}</strong>
                </div>
                <div>
                  High-value re-confirm: <strong>&gt; ₹2,000</strong>
                </div>
              </div>
            </div>
          )}

          {latestOrder && <OrderTrackingCard initialOrder={latestOrder} compact />}
        </aside>
      </div>
    </div>
  );
};
