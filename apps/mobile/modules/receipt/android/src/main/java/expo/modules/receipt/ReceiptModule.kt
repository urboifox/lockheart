package expo.modules.receipt

import android.content.Context
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/** The server's address, kept where the receiver can read it without the app running. */
internal object Receipts {
  private fun prefs(context: Context) = context.getSharedPreferences("lockheart_receipts", Context.MODE_PRIVATE)

  fun server(context: Context): String? = prefs(context).getString("server", null)

  fun setServer(context: Context, url: String) = prefs(context).edit().putString("server", url).apply()
}

class ReceiptModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("Receipt")

    Function("setServer") { url: String ->
      appContext.reactContext?.let { Receipts.setServer(it, url) }
      Unit
    }
  }
}
