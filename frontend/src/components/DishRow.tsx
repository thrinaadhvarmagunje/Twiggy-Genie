import React from "react";
import { AlertTriangle, Flame, Minus, Plus, ShieldBan, Star } from "lucide-react";
import type { Dish } from "../lib/types";

export const VegMark: React.FC<{ vegType: string }> = ({ vegType }) => {
  if (vegType === "veg") {
    return (
      <span
        title="Vegetarian"
        className="w-4 h-4 rounded-[3px] border-[1.5px] border-[#1BA672] flex items-center justify-center shrink-0"
      >
        <span className="w-2 h-2 rounded-full bg-[#1BA672]" />
      </span>
    );
  }
  if (vegType === "egg") {
    return (
      <span
        title="Contains Egg"
        className="w-4 h-4 rounded-[3px] border-[1.5px] border-amber-500 flex items-center justify-center shrink-0"
      >
        <span className="w-2 h-2 rounded-full bg-amber-500" />
      </span>
    );
  }
  return (
    <span
      title="Non-Vegetarian"
      className="w-4 h-4 rounded-[3px] border-[1.5px] border-red-600 flex items-center justify-center shrink-0"
    >
      <span className="w-0 h-0 border-l-[4px] border-r-[4px] border-b-[7px] border-l-transparent border-r-transparent border-b-red-600" />
    </span>
  );
};

interface DishRowProps {
  dish: Dish;
  cartQuantity: number;
  restaurantOpen: boolean;
  onAdd: () => void;
  onDecrement: () => void;
}

export const DishRow: React.FC<DishRowProps> = ({
  dish,
  cartQuantity,
  restaurantOpen,
  onAdd,
  onDecrement,
}) => {
  const blocked = !dish.safe_for_user;

  return (
    <div
      className={`py-5 border-b border-gray-100 flex items-start justify-between gap-4 transition ${
        blocked ? "opacity-70 bg-red-50/30 -mx-3 px-3 rounded-xl" : ""
      }`}
    >
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2 flex-wrap">
          <VegMark vegType={dish.veg_type} />
          {dish.jain_friendly && (
            <span className="px-1.5 py-0.5 rounded text-[10px] font-extrabold bg-amber-100 text-amber-800 uppercase">
              Jain
            </span>
          )}
          <span className="text-[11px] font-mono text-gray-400">{dish.id}</span>
        </div>

        <h4 className="font-bold text-base text-[#02060C] mt-1">{dish.name}</h4>

        <div className="flex items-center gap-3 mt-1 text-sm">
          <span className="font-extrabold text-[#02060C]">₹{dish.price}</span>
          <span className="inline-flex items-center gap-0.5 text-xs font-bold text-[#1BA672]">
            <Star className="w-3 h-3 fill-[#1BA672]" />
            {dish.rating.toFixed(1)}
          </span>
          <span className="text-xs text-gray-400 font-medium">{dish.prep_minutes} min prep</span>
          {dish.spice_level > 0 && (
            <span className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-orange-600">
              {Array.from({ length: Math.min(dish.spice_level, 5) }).map((_, i) => (
                <Flame key={i} className="w-3 h-3 fill-orange-500 text-orange-500" />
              ))}
            </span>
          )}
        </div>

        {/* Nutrition & Allergen chips */}
        <div className="flex items-center gap-1.5 flex-wrap mt-2">
          {dish.nutrition && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 text-[10px] font-bold">
              ~{dish.nutrition.kcal} kcal • {dish.nutrition.protein_g}g protein
            </span>
          )}
          {dish.allergens.map((alg) => (
            <span
              key={alg}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-gray-100 text-gray-600 text-[11px] font-semibold"
            >
              <AlertTriangle className="w-2.5 h-2.5 text-amber-500" />
              {alg.replace("_", " ")}
            </span>
          ))}
        </div>

        {blocked && dish.blocked_reason && (
          <div className="mt-2 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-red-100 text-red-700 text-xs font-semibold">
            <ShieldBan className="w-3.5 h-3.5 shrink-0" />
            <span>{dish.blocked_reason}</span>
          </div>
        )}
      </div>

      {/* Add / Stepper Button */}
      <div className="shrink-0 flex flex-col items-center gap-1">
        {!restaurantOpen ? (
          <button
            disabled
            className="w-28 py-2 rounded-xl bg-gray-100 text-gray-400 text-xs font-bold uppercase cursor-not-allowed"
          >
            Closed
          </button>
        ) : blocked ? (
          <button
            onClick={onAdd}
            title="Blocked by your diet/allergen guardrails"
            className="w-28 py-2 rounded-xl bg-red-50 border border-red-200 text-red-600 text-xs font-extrabold uppercase hover:bg-red-100 transition"
          >
            Blocked
          </button>
        ) : cartQuantity > 0 ? (
          <div className="w-28 h-10 rounded-xl bg-white border-2 border-[#1BA672] flex items-center justify-between px-2 shadow-sm">
            <button
              onClick={onDecrement}
              className="p-1 text-[#1BA672] hover:bg-emerald-50 rounded-lg"
            >
              <Minus className="w-4 h-4" />
            </button>
            <span className="font-extrabold text-[#1BA672] text-sm">{cartQuantity}</span>
            <button onClick={onAdd} className="p-1 text-[#1BA672] hover:bg-emerald-50 rounded-lg">
              <Plus className="w-4 h-4" />
            </button>
          </div>
        ) : (
          <button
            onClick={onAdd}
            className="w-28 h-10 rounded-xl bg-white border border-gray-300 text-[#1BA672] font-extrabold text-sm uppercase shadow-sm hover:bg-emerald-50 hover:border-[#1BA672] transition"
          >
            ADD
          </button>
        )}
        <span className="text-[10px] text-gray-400">Customisable</span>
      </div>
    </div>
  );
};
