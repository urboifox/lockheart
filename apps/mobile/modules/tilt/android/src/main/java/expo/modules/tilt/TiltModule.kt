package expo.modules.tilt

import android.content.Context
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.os.SystemClock
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/** How the phone is held, for phones without a gyroscope: they have no "gravity" sensor, but every phone has this one. */
class TiltModule : Module() {
  private val sensors get() = appContext.reactContext?.getSystemService(Context.SENSOR_SERVICE) as? SensorManager
  private var listening = false
  private var x = 0f
  private var y = 0f
  private var started = false
  private var last = 0L

  private val listener = object : SensorEventListener {
    override fun onSensorChanged(event: SensorEvent) {
      // Mostly what it was: a hand that shakes a little shouldn't throw everything around.
      val new = if (started) NEW else 1f
      started = true
      x += (event.values[0] - x) * new
      y += (event.values[1] - y) * new
      val now = SystemClock.uptimeMillis()
      if (now - last < EVERY_MS) return
      last = now
      // Android says which way the phone is held up; this says which way things fall.
      sendEvent("onTilt", mapOf("x" to -x.toDouble(), "y" to -y.toDouble()))
    }

    override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) = Unit
  }

  override fun definition() = ModuleDefinition {
    Name("Tilt")

    Events("onTilt")

    OnStartObserving("onTilt") { start() }
    OnStopObserving("onTilt") { stop() }
    OnActivityEntersForeground { if (listening) register() }
    OnActivityEntersBackground { sensors?.unregisterListener(listener) }
    OnDestroy { stop() }
  }

  private fun start() {
    listening = true
    register()
  }

  private fun register() {
    started = false
    val manager = sensors ?: return
    manager.unregisterListener(listener)
    manager.getDefaultSensor(Sensor.TYPE_ACCELEROMETER)?.let { manager.registerListener(listener, it, SensorManager.SENSOR_DELAY_GAME) }
  }

  private fun stop() {
    listening = false
    sensors?.unregisterListener(listener)
  }

  private companion object {
    const val NEW = 0.25f
    const val EVERY_MS = 30L
  }
}
