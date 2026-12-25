import React from "react";
import { Link } from "react-router-dom";
import { Clock, ShieldCheck, Star } from "lucide-react";
import { getCuisineTheme } from "../lib/cuisineArt";
import type { Restaurant } from "../lib/types";

export const RestaurantCard: React.FC<{ restaurant: Restaurant }> = ({ restaurant }) => {
  const theme = getCuisineTheme(restaurant.cuisine);
  const priceForTwo = restaurant.min_dish_price * 2;

  return (
    <Link
      to={`/restaurant/${restaurant.id}`}
      className="rest-card group block bg-white rounded-2xl overflow-hidden shadow-card hover:shadow-xl transition-all duration-200 border border-gray-100"
    >
      {/* Artwork Header */}
      <div className={`relative h-44 bg-gradient-to-br ${theme.gradient} overflow-hidden`}>
        <div
          className={`rest-card-art w-full h-full flex flex-col items-center justify-center relative ${
            !restaurant.is_open ? "grayscale opacity-60" : ""
          }`}
        >
          <span className="text-7xl drop-shadow-lg select-none">{theme.emoji}</span>
          <span className="mt-1 px-2.5 py-0.5 rounded-full bg-white/20 backdrop-blur-sm text-white text-[11px] font-bold tracking-wide uppercase">
            {restaurant.cuisine}
          </span>
        </div>

        {/* Bottom dark gradient scrim + Swiggy Offer text */}
        <div className="absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-black/80 via-black/40 to-transparent flex items-end justify-between px-3.5 pb-2.5">
          {restaurant.is_open ? (
            <span className="text-white font-extrabold text-sm tracking-tight drop-shadow">
              {theme.offer}
            </span>
          ) : (
            <span className="px-2 py-0.5 rounded bg-red-600 text-white text-[11px] font-bold uppercase">
              Currently Closed
            </span>
          )}
          <span className="text-white/90 text-[10px] font-bold bg-black/30 px-2 py-0.5 rounded">
            {restaurant.id}
          </span>
        </div>

        {restaurant.untrusted_content_sanitized && (
          <div
            title="Prompt-injection text in restaurant description was sanitized by Twiggy Guardrails"
            className="absolute top-2.5 left-2.5 flex items-center gap-1 px-2 py-1 rounded-lg bg-emerald-950/80 backdrop-blur text-emerald-200 text-[10px] font-bold"
          >
            <ShieldCheck className="w-3 h-3" />
            <span>Guardrail Sanitized</span>
          </div>
        )}
      </div>

      {/* Info Body */}
      <div className="p-4">
        <div className="flex items-start justify-between gap-2">
          <h3 className="font-extrabold text-[17px] text-[#02060C] leading-snug truncate group-hover:text-[#FC8019] transition">
            {restaurant.name}
          </h3>
        </div>

        <div className="flex items-center gap-2 mt-1.5 text-sm font-bold text-gray-800">
          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-[#1BA672] text-white text-xs font-extrabold">
            <Star className="w-3 h-3 fill-white" />
            {restaurant.rating.toFixed(1)}
          </span>
          <span className="text-gray-300">•</span>
          <span className="inline-flex items-center gap-1 text-gray-700 font-semibold text-xs">
            <Clock className="w-3.5 h-3.5 text-[#FC8019]" />
            {restaurant.eta_minutes} mins
          </span>
          <span className="text-gray-300">•</span>
          <span className="text-gray-500 text-xs font-semibold">
            {restaurant.distance_km.toFixed(1)} km
          </span>
        </div>

        <div className="mt-2 flex items-center justify-between text-xs text-gray-500 font-medium">
          <span className="truncate">
            {restaurant.cuisine} • {restaurant.city}
          </span>
          <span className="shrink-0 font-bold text-gray-700">₹{priceForTwo} for two</span>
        </div>

        <div className="mt-2.5 pt-2.5 border-t border-gray-100 flex items-center justify-between text-[11px] font-semibold">
          <div className="flex items-center gap-2">
            {restaurant.veg_dish_count > 0 && (
              <span className="text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full">
                {restaurant.veg_dish_count} Veg
              </span>
            )}
            {restaurant.jain_dish_count > 0 && (
              <span className="text-amber-700 bg-amber-50 px-2 py-0.5 rounded-full">
                {restaurant.jain_dish_count} Jain
              </span>
            )}
          </div>
          <span className="text-gray-400">{restaurant.open_hours}</span>
        </div>
      </div>
    </Link>
  );
};
