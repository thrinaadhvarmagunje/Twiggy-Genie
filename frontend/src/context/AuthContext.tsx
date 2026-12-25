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

  const enableLiveLocation = async (): Promise<string | null> => {
    if (!("geolocation" in navigator)) {
      return "Geolocation is not supported in this browser.";
    }
    setGpsLoading(true);
    try {
      const pos = await new Promise<GeolocationPosition>((resolve, reject) => {
        navigator.geolocation.getCurrentPosition(resolve, reject, {
          enableHighAccuracy: true,
          timeout: 10000,
        });
      });
      const coords: LiveCoords = {
        lat: pos.coords.latitude,
        lng: pos.coords.longitude,
        accuracy: Math.round(pos.coords.accuracy),
      };
      setLiveCoords(coords);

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
          body: JSON.stringify({ lat: coords.lat, lng: coords.lng }),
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
