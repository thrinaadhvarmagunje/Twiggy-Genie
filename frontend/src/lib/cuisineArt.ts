export interface CuisineTheme {
  emoji: string;
  gradient: string;
  accent: string;
  offer: string;
}

export const CUISINE_THEMES: Record<string, CuisineTheme> = {
  Biryani: {
    emoji: "🍛",
    gradient: "from-amber-600 via-orange-600 to-red-700",
    accent: "#FFF1E0",
    offer: "₹125 OFF ABOVE ₹299",
  },
  "South Indian": {
    emoji: "🥞",
    gradient: "from-emerald-600 via-teal-600 to-green-700",
    accent: "#E8F8F0",
    offer: "20% OFF UPTO ₹80",
  },
  "North Indian": {
    emoji: "🍲",
    gradient: "from-orange-500 via-amber-600 to-rose-600",
    accent: "#FFF3E8",
    offer: "₹100 OFF ABOVE ₹249",
  },
  Chinese: {
    emoji: "🍜",
    gradient: "from-rose-600 via-red-600 to-orange-700",
    accent: "#FFEBEB",
    offer: "FLAT ₹75 OFF",
  },
  Desserts: {
    emoji: "🍰",
    gradient: "from-pink-500 via-rose-500 to-purple-600",
    accent: "#FFF0F6",
    offer: "BUY 1 GET 1",
  },
  "Street Food": {
    emoji: "🥟",
    gradient: "from-yellow-500 via-orange-500 to-red-500",
    accent: "#FFF9E6",
    offer: "ITEMS AT ₹99",
  },
  Seafood: {
    emoji: "🦐",
    gradient: "from-sky-600 via-cyan-600 to-blue-700",
    accent: "#E8F6FF",
    offer: "15% OFF UPTO ₹150",
  },
  Healthy: {
    emoji: "🥗",
    gradient: "from-lime-600 via-emerald-600 to-teal-700",
    accent: "#ECFDF5",
    offer: "FREE DELIVERY",
  },
};

export function getCuisineTheme(cuisine: string): CuisineTheme {
  return (
    CUISINE_THEMES[cuisine] || {
      emoji: "🍽️",
      gradient: "from-orange-500 to-amber-600",
      accent: "#FFF3E8",
      offer: "FREE DELIVERY",
    }
  );
}

export const MIND_CAROUSEL_ITEMS = [
  { label: "Biryani", emoji: "🍛", cuisine: "Biryani" },
  { label: "South Indian", emoji: "🥞", cuisine: "South Indian" },
  { label: "North Indian", emoji: "🍲", cuisine: "North Indian" },
  { label: "Chinese", emoji: "🍜", cuisine: "Chinese" },
  { label: "Street Food", emoji: "🥟", cuisine: "Street Food" },
  { label: "Desserts", emoji: "🍰", cuisine: "Desserts" },
  { label: "Seafood", emoji: "🦐", cuisine: "Seafood" },
  { label: "Healthy", emoji: "🥗", cuisine: "Healthy" },
];

export const ALL_CITIES = [
  "Bengaluru",
  "Hyderabad",
  "Mumbai",
  "Delhi",
  "Chennai",
  "Pune",
];

export const ALL_ALLERGENS = [
  { id: "peanut", label: "Peanut" },
  { id: "tree_nut", label: "Tree Nut" },
  { id: "dairy", label: "Dairy" },
  { id: "gluten", label: "Gluten" },
  { id: "soy", label: "Soy" },
  { id: "shellfish", label: "Shellfish" },
  { id: "egg", label: "Egg" },
];
