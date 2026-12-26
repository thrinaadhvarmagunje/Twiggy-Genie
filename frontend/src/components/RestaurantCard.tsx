import React, { useState } from "react";
import { Link } from "react-router-dom";
import { ShieldCheck, Star } from "lucide-react";
import { formatEtaRange, getCuisineTheme } from "../lib/cuisineArt";
import type { Restaurant } from "../lib/types";

interface RestaurantCardProps {
  restaurant: Restaurant;
  variant?: "grid" | "carousel";
}

export const RestaurantCard: React.FC<RestaurantCardProps> = ({
  restaurant,
  variant = "grid",
}) => {
  const theme = getCuisineTheme(restaurant.cuisine);
  const [imgFailed, setImgFailed] = useState(false);

  return (
    <Link
      to={`/restaurant/${restaurant.id}`}
      className={`rest-card group block bg-white transition-all duration-200 ${
        variant === "carousel"
          ? "w-[260px] sm:w-[273px] shrink-0 snap-start"
          : "w-full"
      }`}
    >
      {/* Swiggy-style clean rounded-2xl photo container */}
      <div className="relative h-[176px] sm:h-[182px] rounded-2xl overflow-hidden bg-gray-100 swiggy-card-shadow">
        {!imgFailed ? (
          <img
            src={theme.cardImage}
            alt={`${restaurant.name} — ${restaurant.cuisine}`}
            onError={() => setImgFailed(true)}
            loading="lazy"
            className={`rest-card-art w-full h-full object-cover ${
              !restaurant.is_open ? "grayscale opacity-65" : ""
            }`}
          />
        ) : (
          <div
            className={`rest-card-art w-full h-full bg-gradient-to-br ${theme.gradient} flex items-center justify-center ${
              !restaurant.is_open ? "grayscale opacity-65" : ""
            }`}
          >
            <span className="text-6xl select-none">{theme.emoji}</span>
          </div>
        )}

        {/* Bottom dark scrim with offer text (exact Swiggy style) */}
        <div className="absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-black/80 via-black/35 to-transparent flex items-end justify-between px-3.5 pb-2.5">
          {restaurant.is_open ? (
            <span className="text-white font-extrabold text-[15px] tracking-tight drop-shadow uppercase leading-none">
              {theme.offer}
            </span>
          ) : (
            <span className="px-2 py-0.5 rounded bg-black/75 text-white text-[10px] font-extrabold uppercase tracking-wide">
              Currently Closed
            </span>
          )}
        </div>

        {restaurant.untrusted_content_sanitized && (
          <div
            title="Prompt-injection text in restaurant description was sanitized by Twiggy Guardrails"
            className="absolute top-2.5 left-2.5 flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-950/80 backdrop-blur text-emerald-200 text-[10px] font-bold"
          >
            <ShieldCheck className="w-3 h-3" />
            <span>Safe</span>
          </div>
        )}
      </div>

      {/* Swiggy minimal crisp metadata directly beneath photo */}
      <div className="pt-3 px-2">
        <h3 className="font-bold text-[17px] text-[#02060C]/90 leading-[22px] tracking-[-0.02em] truncate group-hover:text-[#FC8019] transition">
          {restaurant.name}
        </h3>

        <div className="flex items-center gap-1.5 mt-1 text-[14px] font-semibold text-[#02060C]/85 leading-5">
          <span className="inline-flex items-center justify-center w-[18px] h-[18px] rounded-full bg-[#1BA672] text-white shrink-0">
            <Star className="w-2.5 h-2.5 fill-white stroke-white" />
          </span>
          <span className="font-bold">{restaurant.rating.toFixed(1)}</span>
          <span className="text-[#02060C]/60">•</span>
          <span className="font-bold">{formatEtaRange(restaurant.eta_minutes)}</span>
        </div>

        <p className="mt-1 text-[14px] text-[#02060C]/60 font-medium truncate leading-5">
          {theme.secondaryCuisines}
        </p>

        <p className="text-[13px] text-[#02060C]/55 font-medium truncate leading-5">
          {restaurant.city} • {restaurant.distance_km.toFixed(1)} km
        </p>
      </div>
    </Link>
  );
};
