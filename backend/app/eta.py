import math
from typing import Tuple


# Accurate centroids computed from twiggy_genie_v1/restaurants.json
CITY_CENTROIDS: dict[str, Tuple[float, float, str]] = {
    "Bengaluru": (12.96801, 77.58710, "Indiranagar / MG Road, Bengaluru"),
    "Chennai": (13.06893, 80.27467, "T. Nagar / Anna Salai, Chennai"),
    "Delhi": (28.62248, 77.21457, "Connaught Place, New Delhi"),
    "Hyderabad": (17.38923, 78.48036, "Banjara Hills, Hyderabad"),
    "Mumbai": (19.05897, 72.87822, "Bandra West, Mumbai"),
    "Pune": (18.51159, 73.87447, "Koregaon Park, Pune"),
}


def normalize_city(city: str | None) -> str:
    if not city:
        return "Bengaluru"
    c = city.strip().lower()
    aliases = {
        "bangalore": "Bengaluru",
        "bengaluru": "Bengaluru",
        "blr": "Bengaluru",
        "chennai": "Chennai",
        "madras": "Chennai",
        "delhi": "Delhi",
        "new delhi": "Delhi",
        "ncr": "Delhi",
        "hyderabad": "Hyderabad",
        "hyd": "Hyderabad",
        "mumbai": "Mumbai",
        "bombay": "Mumbai",
        "pune": "Pune",
    }
    if c in aliases:
        return aliases[c]
    for canonical in CITY_CENTROIDS:
        if canonical.lower() == c:
            return canonical
    return city.strip().title()


def default_city_location(city: str | None) -> Tuple[float, float, str]:
    canonical = normalize_city(city)
    if canonical in CITY_CENTROIDS:
        return CITY_CENTROIDS[canonical]
    return CITY_CENTROIDS["Bengaluru"]


def nearest_city_from_coords(lat: float, lng: float) -> Tuple[str, float, str]:
    """
    Detect the nearest supported Twiggy city from live GPS coordinates.
    Returns (city_name, distance_km_from_center, default_area_label).
    """
    best_city = "Bengaluru"
    best_dist = float("inf")
    best_label = CITY_CENTROIDS["Bengaluru"][2]
    for city_name, (c_lat, c_lng, label) in CITY_CENTROIDS.items():
        d = haversine_km(lat, lng, c_lat, c_lng)
        if d < best_dist:
            best_dist = d
            best_city = city_name
            best_label = label
    return best_city, round(best_dist, 2), best_label


def haversine_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    r = 6371.0
    p1 = math.radians(lat1)
    p2 = math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lng2 - lng1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.atan2(math.sqrt(a), math.sqrt(1 - a))


def compute_travel_minutes(distance_km: float) -> int:
    # Urban India delivery scooter speed ~18 km/h (~3.33 min/km) + 3 min pickup buffer
    return max(4, round(distance_km * 3.0 + 3))


def compute_eta_minutes(
    prep_minutes: int,
    restaurant_lat: float,
    restaurant_lng: float,
    user_lat: float,
    user_lng: float,
) -> Tuple[int, float]:
    """Delivery ETA = prep_minutes + distance-based travel time."""
    dist_km = round(haversine_km(restaurant_lat, restaurant_lng, user_lat, user_lng), 2)
    # Cap absurd cross-city distance visually while staying honest for ETA math
    travel_min = compute_travel_minutes(dist_km)
    return int(prep_minutes) + travel_min, dist_km


def compute_delivery_fee(distance_km: float, subtotal: int) -> int:
    if subtotal >= 499:
        return 0  # Free delivery above ₹499 (Swiggy-like!)
    if distance_km <= 3.0:
        return 25
    if distance_km <= 6.0:
        return 39
    return min(79, int(25 + distance_km * 5))
