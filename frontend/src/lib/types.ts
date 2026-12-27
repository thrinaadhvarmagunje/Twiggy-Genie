export interface UserProfile {
  id: string;
  name: string;
  email: string;
  city: string;
  address_label?: string;
  phone?: string;
  address_text: string;
  lat: number;
  lng: number;
  diet: "veg" | "jain" | "eggetarian" | "nonveg";
  allergens: string[];
  default_budget: number;
  is_eval_user?: boolean;
}

export interface UserAddress {
  id: string;
  label: string;
  recipient_name: string;
  phone: string;
  address_text: string;
  city: string;
  lat: number;
  lng: number;
  is_default: boolean;
  created_at?: string;
}

export interface SafeDishSummary {
  id: string;
  name: string;
  price: number;
  veg_type: string;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  prep_minutes: number;
  rating: number;
}

export interface Restaurant {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  untrusted_content_sanitized?: boolean;
  lat: number;
  lng: number;
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
  distance_km: number;
  eta_minutes: number;
  avg_prep_minutes: number;
  min_dish_price: number;
  veg_dish_count: number;
  jain_dish_count: number;
  matching_safe_dishes?: number;
  top_safe_dishes?: SafeDishSummary[];
}

export interface NutritionInfo {
  kcal: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
}

export interface OrderReview {
  id: string;
  rating: number;
  tags: string[];
  comment: string;
  created_at: string;
}

export interface CouponInfo {
  code: string;
  title: string;
  description: string;
  min_subtotal: number;
  eligible: boolean;
  estimated_savings: number;
  reason?: string | null;
}

export interface Dish {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: "veg" | "egg" | "nonveg";
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  rating: number;
  safe_for_user: boolean;
  blocked_code?: string | null;
  blocked_reason?: string | null;
  nutrition?: NutritionInfo;
}

export interface CartItem {
  dish_id: string;
  dish_name: string;
  veg_type: string;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  quantity: number;
  unit_price: number;
  line_total: number;
  prep_minutes: number;
  notes: string;
  safe_for_user: boolean;
  blocked_reason?: string | null;
  nutrition?: NutritionInfo;
}

export interface Cart {
  user_id: string;
  restaurant_id: string | null;
  restaurant_name: string | null;
  restaurant_is_open: boolean | null;
  restaurant_city: string | null;
  items: CartItem[];
  item_count: number;
  subtotal: number;
  delivery_fee: number;
  platform_fee: number;
  tax: number;
  discount?: number;
  coupon_code?: string | null;
  total: number;
  eta_minutes: number;
  distance_km: number;
  user_budget: number;
  exceeds_user_budget: boolean;
  requires_high_value_confirm: boolean;
  high_value_threshold: number;
  warnings: string[];
}

export interface OrderPreview {
  confirmation_id: string;
  expires_at: string;
  ttl_seconds: number;
  restaurant_id: string;
  restaurant_name: string;
  items: CartItem[];
  subtotal: number;
  delivery_fee: number;
  platform_fee: number;
  tax: number;
  discount?: number;
  coupon_code?: string | null;
  total: number;
  eta_minutes: number;
  distance_km: number;
  delivery_address: string;
  saved_addresses?: UserAddress[];
  payment_method: string;
  requires_high_value_confirm: boolean;
  high_value_threshold: number;
  exceeds_user_budget: boolean;
  user_budget: number;
  warnings: string[];
  confirmation_message: string;
}

export interface OrderEvent {
  status: string;
  message: string;
  created_at: string;
}

export interface Order {
  order_id: string;
  user_id: string;
  restaurant_id: string;
  restaurant_name: string;
  restaurant_lat?: number | null;
  restaurant_lng?: number | null;
  user_lat?: number | null;
  user_lng?: number | null;
  status: "PLACED" | "ACCEPTED" | "PREPARING" | "OUT_FOR_DELIVERY" | "DELIVERED" | "CANCELLED";
  items: Array<{
    dish_id: string;
    dish_name: string;
    veg_type: string;
    allergens: string[];
    quantity: number;
    unit_price: number;
    line_total: number;
  }>;
  subtotal: number;
  delivery_fee: number;
  platform_fee: number;
  tax: number;
  discount?: number;
  coupon_code?: string | null;
  total: number;
  eta_minutes: number;
  delivery_address: string;
  payment_method: string;
  payment_status: string;
  razorpay_order_id?: string | null;
  razorpay_payment_id?: string | null;
  rider_name?: string | null;
  rider_phone?: string | null;
  cancel_reason?: string | null;
  placed_at: string;
  updated_at: string;
  events: OrderEvent[];
  review?: OrderReview | null;
}

export interface ToolTrace {
  tool: string;
  args: Record<string, unknown>;
  duration_ms: number;
  status: "ok" | "blocked" | "error";
  summary: string;
  result?: Record<string, unknown>;
}

export interface SuggestionResponse {
  slot: string;
  ist_time: string;
  city: string;
  weather: { temp_c: number; condition: string; emoji: string };
  headline: string;
  cuisine_hint: string;
  quick_genie_prompt: string;
  recommended_restaurants: Restaurant[];
}

export interface UsualPreference {
  restaurant_id: string;
  restaurant_name: string;
  restaurant_is_open: boolean;
  dish_id: string;
  dish_name: string;
  unit_price: number;
  veg_type: string;
  times_ordered: number;
  last_ordered_at: string;
}

export interface GroupOrderData {
  id: string;
  code: string;
  share_path: string;
  title: string;
  status: string;
  host_user_id: string;
  restaurant_id: string;
  restaurant_name: string;
  restaurant_is_open: boolean;
  restaurant_cuisine?: string;
  items: Array<{
    id: string;
    participant_name: string;
    dish_id: string;
    dish_name: string;
    veg_type: string;
    allergens: string[];
    quantity: number;
    unit_price: number;
    line_total: number;
    notes: string;
  }>;
  participant_totals: Record<string, number>;
  subtotal: number;
  item_count: number;
  menu?: Array<{
    id: string;
    name: string;
    veg_type: string;
    jain_friendly: boolean;
    spice_level: number;
    allergens: string[];
    price: number;
    rating: number;
  }>;
}
