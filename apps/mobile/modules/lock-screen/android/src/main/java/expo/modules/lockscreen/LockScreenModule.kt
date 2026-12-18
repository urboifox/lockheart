package expo.modules.lockscreen

import android.app.WallpaperManager
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.os.PowerManager
import android.util.Base64
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

class WallpaperNotAllowedException :
  CodedException("ERR_WALLPAPER_NOT_ALLOWED", "This device or its policy does not allow changing the wallpaper", null)

class InvalidImageException :
  CodedException("ERR_INVALID_IMAGE", "Could not decode the image data", null)

class SetWallpaperFailedException(cause: Throwable?) :
  CodedException("ERR_SET_WALLPAPER_FAILED", "Setting the lock screen wallpaper failed: ${cause?.message}", cause)

class LockScreenModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("LockScreen")

    /**
     * True when Android's battery optimization is off for this app ("Unrestricted"), so pushes
     * can wake it while closed. Needs no permission. Returns true if it can't be checked.
     */
    Function("isIgnoringBatteryOptimizations") {
      val context = appContext.reactContext ?: return@Function true
      val pm = context.getSystemService(android.content.Context.POWER_SERVICE) as? PowerManager ?: return@Function true
      pm.isIgnoringBatteryOptimizations(context.packageName)
    }

    /**
     * Sets the lock screen wallpaper (only the lock screen; the home screen is untouched).
     * `base64` is PNG or JPEG data, with or without a `data:image/...;base64,` prefix.
     * Decoding and the WallpaperManager call run on Dispatchers.IO, never the main thread.
     * Resolves with the wallpaper id returned by WallpaperManager.
     */
    AsyncFunction("setLockScreen") Coroutine { base64: String ->
      val context = appContext.reactContext ?: throw Exceptions.ReactContextLost()
      withContext(Dispatchers.IO) {
        val manager = WallpaperManager.getInstance(context)
        if (!manager.isSetWallpaperAllowed) throw WallpaperNotAllowedException()

        val clean = base64.substringAfter("base64,", base64)
        val bytes = try {
          Base64.decode(clean, Base64.DEFAULT)
        } catch (e: IllegalArgumentException) {
          throw InvalidImageException()
        }
        val bitmap: Bitmap = BitmapFactory.decodeByteArray(bytes, 0, bytes.size)
          ?: throw InvalidImageException()

        try {
          val id = manager.setBitmap(bitmap, null, true, WallpaperManager.FLAG_LOCK)
          if (id == 0) throw SetWallpaperFailedException(null)
          id
        } catch (e: CodedException) {
          throw e
        } catch (e: Exception) {
          throw SetWallpaperFailedException(e)
        } finally {
          bitmap.recycle()
        }
      }
    }
  }
}
