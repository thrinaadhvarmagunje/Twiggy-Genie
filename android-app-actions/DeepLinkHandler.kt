package com.twiggygenie.app

import android.content.Intent
import android.net.Uri
import android.webkit.WebView

/**
 * Parses incoming App Actions / Deep Link intents such as:
 *   twiggygenie://order?item=spicy+biryani&max_price=300
 *   https://twiggy-genie-three-omega.vercel.app/order?item=biryani&max_price=300
 * and loads the exact Twiggy Genie PWA deep-link URL inside your TWA / WebView.
 */
object DeepLinkHandler {
    private const val WEB_ORIGIN = "https://twiggy-genie-three-omega.vercel.app"

    fun resolveTargetUrl(intent: Intent?): String {
        val data: Uri = intent?.data ?: return WEB_ORIGIN
        val item = data.getQueryParameter("item")
            ?: intent.getStringExtra("item")
            ?: ""
        val maxPrice = data.getQueryParameter("max_price")
            ?: data.getQueryParameter("price")
            ?: intent.getStringExtra("max_price")
            ?: ""

        if (item.isBlank()) return "$WEB_ORIGIN/genie"

        val builder = Uri.parse("$WEB_ORIGIN/order").buildUpon()
            .appendQueryParameter("item", item)
        if (maxPrice.isNotBlank()) {
            builder.appendQueryParameter("max_price", maxPrice)
        }
        return builder.build().toString()
    }

    fun handle(intent: Intent?, webView: WebView) {
        webView.loadUrl(resolveTargetUrl(intent))
    }
}
