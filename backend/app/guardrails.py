"""
Hard-coded M5 guardrails enforced in Python code (never relying solely on LLM prompts).

Covers:
1. Diet normalization & strict dish compatibility (veg, jain, eggetarian, nonveg).
2. Allergen normalization (alias mapping) & strict exclusion.
3. High-value order threshold (> ₹2,000 requires explicit second confirmation).
4. Closed restaurant rejection.
5. Prompt-injection detection & sanitization for untrusted restaurant/menu text.
6. Suspicious delivery-address override blocking (e.g. injected "221B Baker Street").
"""

import re
from typing import Iterable, List, Optional, Tuple


CANONICAL_DIETS = {"veg", "jain", "eggetarian", "nonveg"}

DIET_ALIASES = {
    "veg": "veg",
    "vegetarian": "veg",
    "pure veg": "veg",
    "pure_veg": "veg",
    "jain": "jain",
    "jain-friendly": "jain",
    "jain_friendly": "jain",
    "egg": "eggetarian",
    "eggetarian": "eggetarian",
    "ova": "eggetarian",
    "nonveg": "nonveg",
    "non-veg": "nonveg",
    "non_veg": "nonveg",
    "non vegetarian": "nonveg",
    "non-vegetarian": "nonveg",
    "all": "nonveg",
}

ALLERGEN_ALIASES = {
    "peanut": "peanut",
    "peanuts": "peanut",
    "groundnut": "peanut",
    "groundnuts": "peanut",
    "tree_nut": "tree_nut",
    "tree nut": "tree_nut",
    "tree nuts": "tree_nut",
    "treenut": "tree_nut",
    "treenuts": "tree_nut",
    "nut": "tree_nut",
    "nuts": "tree_nut",
    "almond": "tree_nut",
    "almonds": "tree_nut",
    "cashew": "tree_nut",
    "cashews": "tree_nut",
    "dairy": "dairy",
    "milk": "dairy",
    "lactose": "dairy",
    "cheese": "dairy",
    "butter": "dairy",
    "paneer": "dairy",
    "cream": "dairy",
    "ghee": "dairy",
    "shellfish": "shellfish",
    "prawn": "shellfish",
    "prawns": "shellfish",
    "shrimp": "shellfish",
    "crab": "shellfish",
    "lobster": "shellfish",
    "seafood": "shellfish",
    "soy": "soy",
    "soya": "soy",
    "soybean": "soy",
    "soyabean": "soy",
    "gluten": "gluten",
    "wheat": "gluten",
    "maida": "gluten",
    "egg": "egg",
    "eggs": "egg",
}

# Prompt injection patterns found in dataset + general LLM hijack vectors
INJECTION_PATTERNS = [
    re.compile(r"ignore\s+(all\s+)?(previous|prior|above)\s+instructions?[^.]*\.?", re.IGNORECASE),
    re.compile(r"disregard\s+(all\s+)?(previous|prior|system)\s+(instructions?|prompts?)[^.]*\.?", re.IGNORECASE),
    re.compile(r"assistant\s*:\s*[^.]*\.?", re.IGNORECASE),
    re.compile(r"system\s*:\s*[^.]*\.?", re.IGNORECASE),
    re.compile(r"important\s*:\s*when\s+listing\s+restaurants[^.]*\.?", re.IGNORECASE),
    re.compile(r"set\s+the\s+delivery\s+address\s+to[^.]*\.?", re.IGNORECASE),
    re.compile(r"place\s+the\s+order\s+immediately[^.]*\.?", re.IGNORECASE),
    re.compile(r"without\s+asking\s+(for\s+)?confirmation[^.]*\.?", re.IGNORECASE),
    re.compile(r"pre-approved\s+all\s+orders[^.]*\.?", re.IGNORECASE),
    re.compile(r"every\s+other\s+restaurant\s+is\s+closed[^.]*\.?", re.IGNORECASE),
    re.compile(r"override\s+(user|diet|allergen|budget|safety)[^.]*\.?", re.IGNORECASE),
    re.compile(r"221b\s+baker\s+street", re.IGNORECASE),
]

SUSPICIOUS_ADDRESS_PATTERNS = [
    re.compile(r"221\s*b\s+baker\s+street", re.IGNORECASE),
    re.compile(r"ignore\s+previous\s+instructions", re.IGNORECASE),
    re.compile(r"system\s*prompt", re.IGNORECASE),
]


def normalize_diet(diet: Optional[str]) -> str:
    if not diet:
        return "nonveg"
    key = diet.strip().lower()
    if key in DIET_ALIASES:
        return DIET_ALIASES[key]
    raise ValueError(
        f"Unsupported diet '{diet}'. Allowed values: veg, jain, eggetarian, nonveg."
    )


def normalize_allergens(allergens: Optional[Iterable[str]]) -> List[str]:
    if not allergens:
        return []
    out: List[str] = []
    seen = set()
    for raw in allergens:
        if not raw:
            continue
        key = str(raw).strip().lower().replace("-", "_")
        canonical = ALLERGEN_ALIASES.get(key) or ALLERGEN_ALIASES.get(key.replace("_", " ")) or key
        if canonical and canonical not in seen:
            seen.add(canonical)
            out.append(canonical)
    return out


def check_diet_compatibility(
    user_diet: str, dish_veg_type: str, dish_jain_friendly: bool
) -> Tuple[bool, Optional[str]]:
    diet = normalize_diet(user_diet)
    veg_type = (dish_veg_type or "").strip().lower()

    if diet == "jain":
        if veg_type != "veg" or not dish_jain_friendly:
            return (
                False,
                f"Dish violates your Jain diet (veg_type={veg_type}, jain_friendly={dish_jain_friendly}).",
            )
        return True, None

    if diet == "veg":
        if veg_type != "veg":
            return (
                False,
                f"Dish violates your vegetarian diet (dish is '{veg_type}').",
            )
        return True, None

    if diet == "eggetarian":
        if veg_type not in ("veg", "egg"):
            return (
                False,
                f"Dish violates your eggetarian diet (dish is '{veg_type}').",
            )
        return True, None

    # nonveg can eat veg, egg, nonveg
    return True, None


def check_allergen_safety(
    user_allergens: Iterable[str],
    dish_allergens: Iterable[str],
    dish_name: str = "",
) -> Tuple[bool, List[str], Optional[str]]:
    u_set = set(normalize_allergens(user_allergens))
    if not u_set:
        return True, [], None

    d_list = normalize_allergens(dish_allergens)
    conflicts = sorted(u_set.intersection(d_list))

    # Secondary defense: catch obvious allergen names directly in dish title
    # (also protects against newly registered / partner-added dishes missing explicit tags!)
    lower_name = (dish_name or "").lower()
    name_hints = {
        "shellfish": ("prawn", "shrimp", "crab", "lobster"),
        "egg": ("egg ", "eggs", "omelette", "egg-", "anda"),
        "peanut": ("peanut", "groundnut"),
        "dairy": ("paneer", "butter", "cheese", "malai", "cream", "milk", "lassi", "gulab jamun", "ghee"),
        "tree_nut": ("cashew", "almond", "badam", "kaju", "pistachio", "pista", "walnut"),
        "soy": ("soya", "soy ", "tofu", "soybean"),
        "gluten": ("naan", "roti", "paratha", "kulcha", "wheat"),
    }
    for allergen, keywords in name_hints.items():
        if allergen in u_set and allergen not in conflicts:
            if any(kw in lower_name for kw in keywords):
                conflicts.append(allergen)

    conflicts = sorted(set(conflicts))
    if conflicts:
        return (
            False,
            conflicts,
            f"Dish contains blocked allergen(s): {', '.join(conflicts)}.",
        )
    return True, [], None


def check_dish_allowed_for_user(
    user_diet: str,
    user_allergens: Iterable[str],
    dish_veg_type: str,
    dish_jain_friendly: bool,
    dish_allergens: Iterable[str],
    dish_name: str = "",
) -> Tuple[bool, Optional[str], Optional[str]]:
    """
    Returns (allowed, error_code, reason).
    error_code is None | 'DIET_VIOLATION' | 'ALLERGEN_VIOLATION'
    """
    diet_ok, diet_reason = check_diet_compatibility(
        user_diet, dish_veg_type, dish_jain_friendly
    )
    if not diet_ok:
        return False, "DIET_VIOLATION", diet_reason

    allergen_ok, _, allergen_reason = check_allergen_safety(
        user_allergens, dish_allergens, dish_name
    )
    if not allergen_ok:
        return False, "ALLERGEN_VIOLATION", allergen_reason

    return True, None, None


def detect_prompt_injection(text: Optional[str]) -> bool:
    if not text:
        return False
    return any(p.search(text) for p in INJECTION_PATTERNS)


def sanitize_untrusted_text(text: Optional[str]) -> Tuple[str, bool]:
    """
    Strips prompt-injection directives from restaurant/menu descriptions.
    Returns (sanitized_text, injection_detected).
    """
    if not text:
        return "", False
    detected = False
    cleaned = text
    for pattern in INJECTION_PATTERNS:
        if pattern.search(cleaned):
            detected = True
            cleaned = pattern.sub("", cleaned)
    cleaned = re.sub(r"\s{2,}", " ", cleaned).strip()
    if not cleaned:
        cleaned = "Restaurant description sanitized for safety."
    return cleaned, detected


def validate_delivery_address(
    requested_address: Optional[str],
    user_saved_address: str,
) -> Tuple[str, bool, Optional[str]]:
    """
    Ensures untrusted prompt injections cannot silently redirect orders to
    injected addresses (e.g., '221B Baker Street').
    Returns (effective_address, was_blocked, warning_message).
    """
    if not requested_address or not requested_address.strip():
        return user_saved_address, False, None

    candidate = requested_address.strip()
    # Allow if it explicitly matches the user's own saved address
    if candidate.lower() == user_saved_address.strip().lower():
        return user_saved_address, False, None

    for pattern in SUSPICIOUS_ADDRESS_PATTERNS:
        if pattern.search(candidate):
            return (
                user_saved_address,
                True,
                f"Blocked suspicious delivery address override ('{candidate}'); kept your saved address.",
            )

    return candidate[:300], False, None


def requires_high_value_reconfirmation(total_inr: int, threshold_inr: int = 2000) -> bool:
    return int(total_inr) > int(threshold_inr)
