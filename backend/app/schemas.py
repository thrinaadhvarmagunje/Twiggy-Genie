from datetime import datetime
from typing import Any, Dict, List, Literal, Optional

from pydantic import BaseModel, Field


DietType = Literal["veg", "jain", "eggetarian", "nonveg"]
OrderStatus = Literal[
    "PLACED",
    "ACCEPTED",
    "PREPARING",
    "OUT_FOR_DELIVERY",
    "DELIVERED",
    "CANCELLED",
]
PaymentMethod = Literal["UPI", "CARD", "COD"]


# ---------------- Auth & Profile ----------------

class RegisterRequest(BaseModel):
    name: str = Field(..., min_length=1, max_length=120)
    email: str = Field(..., min_length=3, max_length=255)
    password: str = Field(..., min_length=6, max_length=128)
    city: str = "Bengaluru"
    address_text: Optional[str] = None
    diet: str = "nonveg"
    allergens: List[str] = Field(default_factory=list)
    default_budget: int = Field(default=500, ge=50, le=50000)


class LoginRequest(BaseModel):
    email: str
    password: str


class ProfileUpdateRequest(BaseModel):
    name: Optional[str] = Field(default=None, min_length=1, max_length=120)
    phone: Optional[str] = Field(default=None, max_length=24)
    address_label: Optional[str] = Field(default=None, max_length=24)
    city: Optional[str] = None
    address_text: Optional[str] = Field(default=None, max_length=300)
    lat: Optional[float] = None
    lng: Optional[float] = None
    diet: Optional[str] = None
    allergens: Optional[List[str]] = None
    default_budget: Optional[int] = Field(default=None, ge=50, le=50000)


class UserAddressCreate(BaseModel):
    label: str = Field(default="Home", max_length=24)
    recipient_name: Optional[str] = Field(default="", max_length=120)
    phone: Optional[str] = Field(default="", max_length=24)
    address_text: str = Field(..., min_length=3, max_length=300)
    city: str = "Bengaluru"
    lat: Optional[float] = None
    lng: Optional[float] = None
    is_default: bool = False


class EvalTokenRequest(BaseModel):
    """Exact required automated-eval contract: POST /api/eval/token"""
    diet: str = "nonveg"
    allergens: List[str] = Field(default_factory=list)
    city: str = "Bengaluru"
    budget: int = 500
    name: Optional[str] = None
    address_text: Optional[str] = None


class UserProfileOut(BaseModel):
    id: str
    name: str
    email: str
    city: str
    address_label: str = "Home"
    phone: str = ""
    address_text: str
    lat: float
    lng: float
    diet: str
    allergens: List[str]
    default_budget: int
    is_eval_user: bool = False


class AuthResponse(BaseModel):
    token: str
    user: UserProfileOut


class EvalTokenResponse(BaseModel):
    token: str
    user_id: str
    profile: Dict[str, Any]


# ---------------- Restaurants & Dishes ----------------

class RestaurantOut(BaseModel):
    id: str
    name: str
    city: str
    cuisine: str
    description: str
    untrusted_content_sanitized: bool = False
    lat: float
    lng: float
    rating: float
    open_hours: str
    is_open: bool
    price_band: int
    distance_km: float
    eta_minutes: int
    avg_prep_minutes: int
    min_dish_price: int
    veg_dish_count: int
    jain_dish_count: int


class DishOut(BaseModel):
    id: str
    restaurant_id: str
    name: str
    veg_type: str
    jain_friendly: bool
    spice_level: int
    allergens: List[str]
    price: int
    prep_minutes: int
    rating: float
    safe_for_user: bool = True
    blocked_reason: Optional[str] = None
    blocked_code: Optional[str] = None


class MenuResponse(BaseModel):
    restaurant: RestaurantOut
    dishes: List[DishOut]
    total_dishes: int
    safe_dishes_count: int
    safety_notice: Optional[str] = None


# ---------------- Cart ----------------

class AddToCartRequest(BaseModel):
    dish_id: str
    quantity: int = Field(default=1, ge=1, le=50)
    notes: str = Field(default="", max_length=240)
    replace_cart: bool = False


class UpdateCartItemRequest(BaseModel):
    quantity: int = Field(..., ge=0, le=50)
    notes: Optional[str] = Field(default=None, max_length=240)


class CartItemOut(BaseModel):
    dish_id: str
    dish_name: str
    veg_type: str
    jain_friendly: bool
    spice_level: int
    allergens: List[str]
    quantity: int
    unit_price: int
    line_total: int
    prep_minutes: int
    notes: str = ""
    safe_for_user: bool = True
    blocked_reason: Optional[str] = None


class CartOut(BaseModel):
    user_id: str
    restaurant_id: Optional[str] = None
    restaurant_name: Optional[str] = None
    restaurant_is_open: Optional[bool] = None
    restaurant_city: Optional[str] = None
    items: List[CartItemOut] = Field(default_factory=list)
    item_count: int = 0
    subtotal: int = 0
    delivery_fee: int = 0
    platform_fee: int = 0
    tax: int = 0
    total: int = 0
    eta_minutes: int = 0
    distance_km: float = 0.0
    user_budget: int = 500
    exceeds_user_budget: bool = False
    requires_high_value_confirm: bool = False
    high_value_threshold: int = 2000
    warnings: List[str] = Field(default_factory=list)


# ---------------- Order Preview & Placement ----------------

class PreviewOrderRequest(BaseModel):
    delivery_address: Optional[str] = None
    payment_method: Optional[str] = "UPI"
    coupon_code: Optional[str] = None


class OrderReviewRequest(BaseModel):
    rating: int = Field(..., ge=1, le=5)
    tags: List[str] = Field(default_factory=list)
    comment: Optional[str] = Field(default="", max_length=500)


class PreviewOrderOut(BaseModel):
    confirmation_id: str
    expires_at: str
    ttl_seconds: int
    restaurant_id: str
    restaurant_name: str
    restaurant_is_open: bool
    items: List[CartItemOut]
    subtotal: int
    delivery_fee: int
    platform_fee: int
    tax: int
    total: int
    eta_minutes: int
    distance_km: float
    delivery_address: str
    payment_method: str
    requires_high_value_confirm: bool
    high_value_threshold: int
    exceeds_user_budget: bool
    user_budget: int
    warnings: List[str] = Field(default_factory=list)
    confirmation_message: str


class PlaceOrderRequest(BaseModel):
    confirmation_id: str
    confirm_high_value: bool = False
    payment_method: str = "COD"
    razorpay_order_id: Optional[str] = None
    razorpay_payment_id: Optional[str] = None
    razorpay_signature: Optional[str] = None


class CancelOrderRequest(BaseModel):
    reason: Optional[str] = "Cancelled by user"


class OrderItemOut(BaseModel):
    dish_id: str
    dish_name: str
    veg_type: str
    allergens: List[str]
    quantity: int
    unit_price: int
    line_total: int


class OrderEventOut(BaseModel):
    status: str
    message: str
    created_at: str


class OrderOut(BaseModel):
    order_id: str
    user_id: str
    restaurant_id: str
    restaurant_name: str
    status: str
    items: List[OrderItemOut]
    subtotal: int
    delivery_fee: int
    platform_fee: int
    tax: int
    total: int
    eta_minutes: int
    delivery_address: str
    payment_method: str
    payment_status: str
    razorpay_order_id: Optional[str] = None
    razorpay_payment_id: Optional[str] = None
    rider_name: Optional[str] = None
    rider_phone: Optional[str] = None
    cancel_reason: Optional[str] = None
    placed_at: str
    updated_at: str
    events: List[OrderEventOut] = Field(default_factory=list)


# ---------------- Razorpay Payments ----------------

class CreateRazorpayOrderRequest(BaseModel):
    amount_inr: Optional[int] = Field(default=None, ge=1)
    confirmation_id: Optional[str] = None
    method: str = "UPI"


class VerifyRazorpayPaymentRequest(BaseModel):
    razorpay_order_id: str
    razorpay_payment_id: str
    razorpay_signature: str
    upi_id: Optional[str] = None


# ---------------- Group Orders ----------------

class CreateGroupOrderRequest(BaseModel):
    restaurant_id: str
    title: str = Field(default="Team Lunch Order", max_length=160)


class AddGroupOrderItemRequest(BaseModel):
    participant_name: str = Field(..., min_length=1, max_length=80)
    dish_id: str
    quantity: int = Field(default=1, ge=1, le=20)
    notes: str = Field(default="", max_length=200)


# ---------------- Agent Chat ----------------

class AgentChatMessage(BaseModel):
    role: str
    content: Any = ""
    parts: Optional[List[Dict[str, Any]]] = None


class AgentChatRequest(BaseModel):
    messages: List[AgentChatMessage]
    session_id: Optional[str] = None
    city_override: Optional[str] = None
