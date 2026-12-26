export interface CuisineTheme {
  emoji: string;
  gradient: string;
  accent: string;
  offer: string;
  mindImage: string;
  cardImage: string;
  secondaryCuisines: string;
}

export const CUISINE_THEMES: Record<string, CuisineTheme> = {
  Biryani: {
    emoji: "🍛",
    gradient: "from-amber-600 via-orange-600 to-red-700",
    accent: "#FFF1E0",
    offer: "₹125 OFF ABOVE ₹299",
    mindImage: "/images/mind-biryani.jpg",
    cardImage: "/images/rest-biryani.jpg",
    secondaryCuisines: "Biryani, Hyderabadi, Mughlai",
  },
  "South Indian": {
    emoji: "🥞",
    gradient: "from-emerald-600 via-teal-600 to-green-700",
    accent: "#E8F8F0",
    offer: "20% OFF UPTO ₹80",
    mindImage: "/images/mind-south-indian.jpg",
    cardImage: "/images/rest-south-indian.jpg",
    secondaryCuisines: "South Indian, Dosa, Thalis",
  },
  "North Indian": {
    emoji: "🍲",
    gradient: "from-orange-500 via-amber-600 to-rose-600",
    accent: "#FFF3E8",
    offer: "₹100 OFF ABOVE ₹249",
    mindImage: "/images/mind-north-indian.jpg",
    cardImage: "/images/rest-north-indian.jpg",
    secondaryCuisines: "North Indian, Tandoor, Curries",
  },
  Chinese: {
    emoji: "🍜",
    gradient: "from-rose-600 via-red-600 to-orange-700",
    accent: "#FFEBEB",
    offer: "FLAT ₹75 OFF",
    mindImage: "/images/mind-chinese.jpg",
    cardImage: "/images/mind-chinese.jpg",
    secondaryCuisines: "Chinese, Asian, Noodles",
  },
  Desserts: {
    emoji: "🍰",
    gradient: "from-pink-500 via-rose-500 to-purple-600",
    accent: "#FFF0F6",
    offer: "BUY 1 GET 1",
    mindImage: "/images/mind-desserts.jpg",
    cardImage: "/images/rest-desserts.jpg",
    secondaryCuisines: "Desserts, Bakery, Ice Cream",
  },
  "Street Food": {
    emoji: "🥟",
    gradient: "from-yellow-500 via-orange-500 to-red-500",
    accent: "#FFF9E6",
    offer: "ITEMS AT ₹99",
    mindImage: "/images/mind-street-food.jpg",
    cardImage: "/images/rest-street-food.jpg",
    secondaryCuisines: "Street Food, Chaat, Fast Food",
  },
  Seafood: {
    emoji: "🦐",
    gradient: "from-sky-600 via-cyan-600 to-blue-700",
    accent: "#E8F6FF",
    offer: "15% OFF UPTO ₹150",
    mindImage: "/images/mind-seafood.jpg",
    cardImage: "/images/mind-seafood.jpg",
    secondaryCuisines: "Seafood, Coastal, Grill",
  },
  Healthy: {
    emoji: "🥗",
    gradient: "from-lime-600 via-emerald-600 to-teal-700",
    accent: "#ECFDF5",
    offer: "FREE DELIVERY",
    mindImage: "/images/mind-healthy.jpg",
    cardImage: "/images/mind-healthy.jpg",
    secondaryCuisines: "Healthy Food, Salads, Bowls",
  },
};

export function getCuisineTheme(cuisine: string): CuisineTheme {
  return (
    CUISINE_THEMES[cuisine] || {
      emoji: "🍽️",
      gradient: "from-orange-500 to-amber-600",
      accent: "#FFF3E8",
      offer: "FREE DELIVERY",
      mindImage: "/images/mind-biryani.jpg",
      cardImage: "/images/rest-north-indian.jpg",
      secondaryCuisines: `${cuisine}, Indian`,
    }
  );
}

/** Formats Swiggy-style ETA window, e.g. 24 -> "20-25 mins" */
export function formatEtaRange(etaMinutes: number): string {
  const safe = Math.max(15, Math.round(etaMinutes));
  const low = Math.max(10, Math.floor(safe / 5) * 5 - 5);
  const high = low + 5;
  return `${low}-${high} mins`;
}

export const MIND_CAROUSEL_ITEMS = [
  { label: "Biryani", emoji: "🍛", cuisine: "Biryani", image: "/images/mind-biryani.jpg" },
  { label: "South Indian", emoji: "🥞", cuisine: "South Indian", image: "/images/mind-south-indian.jpg" },
  { label: "North Indian", emoji: "🍲", cuisine: "North Indian", image: "/images/mind-north-indian.jpg" },
  { label: "Chinese", emoji: "🍜", cuisine: "Chinese", image: "/images/mind-chinese.jpg" },
  { label: "Dessert", emoji: "🍰", cuisine: "Desserts", image: "/images/mind-desserts.jpg" },
  { label: "Street Food", emoji: "🥟", cuisine: "Street Food", image: "/images/mind-street-food.jpg" },
  { label: "Seafood", emoji: "🦐", cuisine: "Seafood", image: "/images/mind-seafood.jpg" },
  { label: "Healthy", emoji: "🥗", cuisine: "Healthy", image: "/images/mind-healthy.jpg" },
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
