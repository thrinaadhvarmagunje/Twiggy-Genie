# Twiggy Genie — Android App Actions & Deep Link Wrapper

This folder contains the ready-to-drop-in native Android files (`shortcuts.xml`, `AndroidManifest-snippet.xml`, `DeepLinkHandler.kt`) for connecting Google Assistant / Gemini App Actions (`actions.intent.ORDER_MENU_ITEM`) to the live **Twiggy Genie PWA** (`https://twiggy-genie-three-omega.vercel.app/order?item=biryani&max_price=300`).

> **Important Note:** Browsers / PWAs alone cannot register Android `shortcuts.xml` — these files activate once you wrap the PWA into an Android APK using **Bubblewrap (TWA)** or **Capacitor** and replace `REPLACE_WITH_YOUR_ANDROID_SIGNING_KEY_SHA256_FINGERPRINT` in `frontend/public/.well-known/assetlinks.json`.

## Already Working Right Now (Without Native APK)
- **Live PWA Deep Link:** `https://twiggy-genie-three-omega.vercel.app/order?item=spicy%20biryani&max_price=300`
- **Long-Press Home Screen Shortcuts:** Defined in `frontend/public/manifest.webmanifest`
- **Custom Protocol Handler:** `web+twiggygenie://order?item=biryani&max_price=300`
- **Live Remote MCP Server (10 tools):** `https://twiggy-genie-76r2.onrender.com/mcp`
- **Razorpay UPI Webhook:** `POST https://twiggy-genie-76r2.onrender.com/api/payments/razorpay/webhook`
