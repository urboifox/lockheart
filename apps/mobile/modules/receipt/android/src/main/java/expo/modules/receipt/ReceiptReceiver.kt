package expo.modules.receipt

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.util.Log
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import kotlin.concurrent.thread

/**
 * Tells the server that a message's notification reached this phone, which gives the sender the second check.
 * Android shows such a notification without starting the app when it's closed, so JavaScript can't do this.
 * The push brings a code that's good for this one thing, so no login is needed here.
 * Whatever goes wrong, the notification itself is untouched and the server asks again with a silent push.
 */
class ReceiptReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    // Expo puts our own data in "body", as JSON.
    val code = try {
      JSONObject(intent.getStringExtra("body") ?: return).optString("receipt")
    } catch (_: Exception) {
      return
    }
    if (!CODE.matches(code)) return
    val server = Receipts.server(context) ?: return

    // Android gives a receiver about ten seconds.
    val pending = goAsync()
    thread(name = "receipt") {
      try {
        val http = URL("$server/arrived/$code").openConnection() as HttpURLConnection
        http.requestMethod = "POST"
        http.connectTimeout = 4000
        http.readTimeout = 4000
        http.setFixedLengthStreamingMode(0)
        http.doOutput = true
        val status = http.responseCode
        http.disconnect()
        if (status !in 200..299) Log.w("Receipt", "The server said $status")
      } catch (e: Exception) {
        Log.w("Receipt", "Not sent: $e")
      } finally {
        pending.finish()
      }
    }
  }

  private companion object {
    val CODE = Regex("[A-Za-z0-9_-]{16,64}")
  }
}
