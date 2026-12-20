package expo.modules.voiceear

import android.content.Context
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.media.AudioDeviceInfo
import android.media.AudioManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.view.WindowManager
import androidx.annotation.OptIn
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.ExoPlayer
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.sharedobjects.SharedRef

/**
 * Voice messages at your ear, like a phone call: while one plays and the phone is held to your ear, it comes out of the
 * earpiece and the screen is off. Taking it away pauses it, so nobody else hears the rest. Everything here runs on the main thread, where the player lives too.
 */
@OptIn(UnstableApi::class)
class VoiceEarModule : Module() {
  private val main = Handler(Looper.getMainLooper())
  private var player: ExoPlayer? = null
  private var atEar = false
  private var screenOff: PowerManager.WakeLock? = null

  private val context get() = appContext.reactContext
  private val audio get() = context?.getSystemService(Context.AUDIO_SERVICE) as? AudioManager
  private val sensors get() = context?.getSystemService(Context.SENSOR_SERVICE) as? SensorManager

  private val distance = object : SensorEventListener {
    override fun onSensorChanged(event: SensorEvent) {
      // Most phones only know near (0) and far (their maximum).
      val near = event.values[0] < minOf(event.sensor.maximumRange, 5f)
      if (player == null) return
      if (atEar && !near) {
        // Quiet first, and only then back to the speaker.
        player?.pause()
        stop()
        sendEvent("onAway")
      } else {
        val before = atEar
        route(near && !hasHeadphones())
        // Again what you missed while the phone was on its way to your ear.
        if (atEar && !before) player?.let { if (it.playbackState == Player.STATE_READY) it.seekTo(maxOf(0, it.currentPosition - MOVING_MS)) }
      }
    }

    override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) = Unit
  }

  override fun definition() = ModuleDefinition {
    Name("VoiceEar")

    Events("onAway")

    Function("start") { ref: SharedRef<ExoPlayer> ->
      val next = ref.ref
      main.post { start(next) }
      Unit
    }

    Function("stop") {
      main.post { stop() }
      Unit
    }

    OnActivityEntersBackground { main.post { stop() } }

    OnDestroy { main.post { stop() } }
  }

  private fun start(next: ExoPlayer) {
    if (player === next) return
    stop()
    val near = sensors?.getDefaultSensor(Sensor.TYPE_PROXIMITY) ?: return
    if (earpiece() == null || hasHeadphones()) return
    player = next
    keepScreenOn(true)
    val power = context?.getSystemService(Context.POWER_SERVICE) as? PowerManager
    if (power?.isWakeLockLevelSupported(PowerManager.PROXIMITY_SCREEN_OFF_WAKE_LOCK) == true) {
      screenOff = power.newWakeLock(PowerManager.PROXIMITY_SCREEN_OFF_WAKE_LOCK, "lockheart:voice").apply {
        setReferenceCounted(false)
        // Longer than any voice message, in case nobody ever lets go of it.
        acquire(15 * 60 * 1000L)
      }
    }
    sensors?.registerListener(distance, near, SensorManager.SENSOR_DELAY_NORMAL, main)
  }

  private fun stop() {
    if (player == null) return
    sensors?.unregisterListener(distance)
    route(false)
    player = null
    // Still at your ear when it ends: the screen waits until you take it away.
    screenOff?.let { if (it.isHeld) it.release(PowerManager.RELEASE_FLAG_WAIT_FOR_NO_PROXIMITY) }
    screenOff = null
    keepScreenOn(false)
  }

  /** Android only uses the earpiece for calls, so at your ear a voice message counts as one. */
  private fun route(ear: Boolean) {
    if (ear == atEar) return
    val audio = audio ?: return
    atEar = ear
    if (ear) {
      audio.mode = AudioManager.MODE_IN_COMMUNICATION
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
        audio.availableCommunicationDevices
          .firstOrNull { it.type == AudioDeviceInfo.TYPE_BUILTIN_EARPIECE }
          ?.let { audio.setCommunicationDevice(it) }
      } else {
        @Suppress("DEPRECATION")
        audio.isSpeakerphoneOn = false
      }
      player?.setAudioAttributes(CALL, false)
    } else {
      player?.setAudioAttributes(AudioAttributes.DEFAULT, false)
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) audio.clearCommunicationDevice()
      audio.mode = AudioManager.MODE_NORMAL
    }
  }

  private fun outputs() = audio?.getDevices(AudioManager.GET_DEVICES_OUTPUTS).orEmpty()

  private fun earpiece() = outputs().firstOrNull { it.type == AudioDeviceInfo.TYPE_BUILTIN_EARPIECE }

  /** Then it's in your ears already. */
  private fun hasHeadphones() = outputs().any { it.type in HEADPHONES }

  private fun keepScreenOn(on: Boolean) {
    val window = appContext.currentActivity?.window ?: return
    if (on) window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
    else window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
  }

  private companion object {
    const val MOVING_MS = 1000L

    val CALL: AudioAttributes = AudioAttributes.Builder()
      .setUsage(C.USAGE_VOICE_COMMUNICATION)
      .setContentType(C.AUDIO_CONTENT_TYPE_SPEECH)
      .build()

    val HEADPHONES = setOf(
      AudioDeviceInfo.TYPE_WIRED_HEADSET,
      AudioDeviceInfo.TYPE_WIRED_HEADPHONES,
      AudioDeviceInfo.TYPE_USB_HEADSET,
      AudioDeviceInfo.TYPE_BLUETOOTH_A2DP,
      AudioDeviceInfo.TYPE_HEARING_AID,
      // TYPE_BLE_HEADSET, by its number because it's newer than the oldest Android we run on.
      26,
    )
  }
}
