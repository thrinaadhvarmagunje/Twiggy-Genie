import React, { createContext, useContext, useEffect, useState } from "react";
import { apiFetch, getStoredToken, setStoredToken } from "../lib/api";
import type { UserProfile } from "../lib/types";

export interface LiveCoords {
  lat: number;
  lng: number;
  accuracy?: number;
}

interface AuthContextValue {
  user: UserProfile | null;
  token: string | null;
  city: string;
  setCity: (city: string) => void;
  liveCoords: LiveCoords | null;
  gpsLoading: boolean;
  enableLiveLocation: () => Promise<string | null>;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (data: {
    name: string;
    email: string;
    password: string;
    city: string;
    address_text?: string;
    diet: string;
    allergens: string[];
    default_budget: number;
  }) => Promise<void>;
  loginDemo: () => Promise<void>;
  updateProfile: (data: Partial<UserProfile>) => Promise<void>;
  logout: () => void;
  openAuthModal: () => void;
  closeAuthModal: () => void;
  authModalOpen: boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [token, setToken] = useState<string | null>(getStoredToken());
  const [city, setCityState] = useState<string>("Bengaluru");
  const [liveCoords, setLiveCoords] = useState<LiveCoords | null>(null);
  const [gpsLoading, setGpsLoading] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(true);
  const [authModalOpen, setAuthModalOpen] = useState<boolean>(false);

  const loadProfile = async () => {
    const t = getStoredToken();
    if (!t) {
      setLoading(false);
      return;
    }
    try {
      const profile = await apiFetch<UserProfile>("/api/profile");
      setUser(profile);
      setToken(t);
      setCityState(profile.city);
    } catch {
      setStoredToken(null);
      setToken(null);
      setUser(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadProfile();
  }, []);

  const setCity = (nextCity: string) => {
    setCityState(nextCity);
  };

  const CITY_CENTROIDS: Record<string, [number, number]> = {
    Bengaluru: [12.96801, 77.5871],
    Chennai: [13.06893, 80.27467],
    Delhi: [28.62248, 77.21457],
    Hyderabad: [17.38923, 78.48036],
    Mumbai: [19.05897, 72.87822],
    Pune: [18.51159, 73.87447],
  };

  const detectNearestCity = (lat: number, lng: number): string => {
    let best = "Hyderabad";
    let bestDist = Infinity;
    for (const [name, [cLat, cLng]] of Object.entries(CITY_CENTROIDS)) {
      const dLat = ((lat - cLat) * Math.PI) / 180;
      const dLng = ((lng - cLng) * Math.PI) / 180;
      const a =
        Math.sin(dLat / 2) ** 2 +
        Math.cos((cLat * Math.PI) / 180) * Math.cos((lat * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
      const dist = 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
      if (dist < bestDist) {
        bestDist = dist;
        best = name;
      }
    }
    return best;
  };

  const enableLiveLocation = async (): Promise<string | null> => {
    setGpsLoading(true);
    try {
      let lat: number | null = null;
      let lng: number | null = null;
      let accuracy: number | undefined;
      let geoDenied = false;

      // 1. Try browser/phone GPS first (relaxed accuracy avoids indoor timeouts on Android/iOS)
      if ("geolocation" in navigator) {
        try {
          const pos = await new Promise<GeolocationPosition>((resolve, reject) => {
            navigator.geolocation.getCurrentPosition(resolve, reject, {
              enableHighAccuracy: false,
              timeout: 12000,
              maximumAge: 120000,
            });
          });
          lat = pos.coords.latitude;
          lng = pos.coords.longitude;
          accuracy = Math.round(pos.coords.accuracy);
        } catch (geoErr) {
          const code = (geoErr as GeolocationPositionError)?.code;
          if (code === 1) geoDenied = true;
        }
      }

      // 2. Fallback to reliable free IP geolocation if GPS timed out / blocked / unavailable
      if (lat === null || lng === null) {
        try {
          const ipRes = await fetch("https://get.geojs.io/v1/ip/geo.json");
          if (ipRes.ok) {
            const ipData = (await ipRes.json()) as { latitude?: string; longitude?: string };
            if (ipData.latitude && ipData.longitude) {
              lat = Number(ipData.latitude);
              lng = Number(ipData.longitude);
            }
          }
        } catch {
          // ignore IP fallback error
        }
      }

      if (lat === null || lng === null || Number.isNaN(lat) || Number.isNaN(lng)) {
        return geoDenied
          ? "Location permission denied. Allow Location in browser settings and try again."
          : "Could not detect live location. Check GPS or select your city manually.";
      }

      const coords: LiveCoords = { lat, lng, accuracy };
      setLiveCoords(coords);

      // 3. Immediately detect nearest Twiggy city client-side (works even before signing in!)
      const nearestCity = detectNearestCity(lat, lng);
      setCityState(nearestCity);

      // 4. Optional readable neighborhood name via OpenStreetMap Nominatim (best-effort)
      let readableArea: string | undefined;
      try {
        const rev = await fetch(
          `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}`,
        );
        if (rev.ok) {
          const revData = (await rev.json()) as {
            address?: { suburb?: string; neighbourhood?: string; city_district?: string; city?: string; town?: string };
          };
          const a = revData.address;
          const area = a?.suburb || a?.neighbourhood || a?.city_district || a?.town;
          if (area) readableArea = `${area}, ${nearestCity}`;
        }
      } catch {
        // ignore reverse geocode failures
      }

      // 5. Persist live coordinates to backend when signed in so Gemini / MCP uses exact GPS too!
      const t = getStoredToken();
      if (t) {
        const res = await apiFetch<{
          city: string;
          address_text: string;
          lat: number;
          lng: number;
          message: string;
        }>("/api/location/live", {
          method: "POST",
          body: JSON.stringify({
            lat: coords.lat,
            lng: coords.lng,
            ...(readableArea ? { address_text: readableArea } : {}),
          }),
        });
        setCityState(res.city);
        setUser((prev) =>
          prev
            ? {
                ...prev,
                city: res.city,
                address_text: res.address_text,
                lat: res.lat,
                lng: res.lng,
              }
            : prev,
        );
      }
      return null;
    } catch (err) {
      return err instanceof Error ? err.message : "Could not fetch live GPS location.";
    } finally {
      setGpsLoading(false);
    }
  };

  const login = async (email: string, password: string) => {
    const res = await apiFetch<{ token: string; user: UserProfile }>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    });
    setStoredToken(res.token);
    setToken(res.token);
    setUser(res.user);
    setCityState(res.user.city);
    setAuthModalOpen(false);
  };

  const register = async (data: {
    name: string;
    email: string;
    password: string;
    city: string;
    address_text?: string;
    diet: string;
    allergens: string[];
    default_budget: number;
  }) => {
    const res = await apiFetch<{ token: string; user: UserProfile }>("/api/auth/register", {
      method: "POST",
      body: JSON.stringify(data),
    });
    setStoredToken(res.token);
    setToken(res.token);
    setUser(res.user);
    setCityState(res.user.city);
    setAuthModalOpen(false);
  };

  const loginDemo = async () => {
    await login("demo@twiggy.in", "Twiggy@123");
  };

  const updateProfile = async (data: Partial<UserProfile>) => {
    const updated = await apiFetch<UserProfile>("/api/profile", {
      method: "PUT",
      body: JSON.stringify(data),
    });
    setUser(updated);
    setCityState(updated.city);
  };

  const logout = () => {
    setStoredToken(null);
    setToken(null);
    setUser(null);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        city,
        setCity,
        liveCoords,
        gpsLoading,
        enableLiveLocation,
        loading,
        login,
        register,
        loginDemo,
        updateProfile,
        logout,
        authModalOpen,
        openAuthModal: () => setAuthModalOpen(true),
        closeAuthModal: () => setAuthModalOpen(false),
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}
