"""
Deterministic Nutrition & Calorie Estimator for Indian dishes.
Requires zero external APIs or DB migrations.
"""

from typing import Dict


def estimate_dish_nutrition(name: str, veg_type: str = "veg", price: int = 200) -> Dict[str, int]:
    low = (name or "").lower()
    # Base profiles by dish keywords
    if any(k in low for k in ("salad", "quinoa", "sprouts", "bowl", "khichdi", "oats")):
        kcal, protein, carbs, fat = 290, 14, 38, 9
    elif any(k in low for k in ("idli", "upma", "poha")):
        kcal, protein, carbs, fat = 240, 8, 44, 4
    elif any(k in low for k in ("dosa", "uttapam")):
        kcal, protein, carbs, fat = 330, 9, 48, 11
    elif any(k in low for k in ("biryani", "pulao", "fried rice")):
        kcal, protein, carbs, fat = (540, 28, 62, 19) if veg_type == "nonveg" else (480, 14, 66, 16)
    elif any(k in low for k in ("paneer", "makhani", "korma", "tikka")):
        kcal, protein, carbs, fat = (430, 22, 18, 28) if veg_type == "veg" else (390, 32, 14, 21)
    elif any(k in low for k in ("chicken", "mutton", "fish", "prawn", "kebab", "tandoori")):
        kcal, protein, carbs, fat = 390, 34, 12, 20
    elif any(k in low for k in ("egg", "omelette")):
        kcal, protein, carbs, fat = 310, 18, 20, 17
    elif any(k in low for k in ("noodle", "hakka", "manchurian", "momo", "roll")):
        kcal, protein, carbs, fat = 420, 12, 58, 15
    elif any(k in low for k in ("cake", "brownie", "jamun", "halwa", "ice cream", "payasam", "dessert", "sweet")):
        kcal, protein, carbs, fat = 360, 5, 52, 15
    elif any(k in low for k in ("chaat", "puri", "samosa", "pav bhaji", "bhel")):
        kcal, protein, carbs, fat = 350, 8, 46, 15
    elif any(k in low for k in ("dal", "chana", "rajma")):
        kcal, protein, carbs, fat = 310, 15, 42, 9
    elif any(k in low for k in ("naan", "roti", "paratha", "kulcha")):
        kcal, protein, carbs, fat = 280, 7, 44, 8
    else:
        kcal, protein, carbs, fat = (380, 13, 46, 15) if veg_type == "veg" else (410, 24, 34, 18)

    # Gentle portion scaling based on price band
    scale = 1.0
    if price >= 450:
        scale = 1.25
    elif price >= 320:
        scale = 1.12
    elif price <= 140:
        scale = 0.82

    return {
        "kcal": int(round(kcal * scale / 10.0) * 10),
        "protein_g": max(2, int(round(protein * scale))),
        "carbs_g": max(5, int(round(carbs * scale))),
        "fat_g": max(2, int(round(fat * scale))),
    }
