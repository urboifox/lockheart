package expo.modules.touchshape

import android.annotation.SuppressLint
import android.content.Context
import android.view.MotionEvent
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView
import kotlin.math.PI
import kotlin.math.abs

/** React Native only says where a finger is. This also says how much of it lies on the screen. */
class TouchShapeModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("TouchShape")

    View(TouchShapeView::class) {
      Events("onShape")
    }
  }
}

/** Watches the touches on their way to what's inside, and leaves them alone. */
@SuppressLint("ViewConstructor")
class TouchShapeView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  private val onShape by EventDispatcher()
  /** Whether this phone ever said which way a finger lies. Many always say "straight up". */
  private var turns = false

  override fun dispatchTouchEvent(event: MotionEvent): Boolean {
    when (event.actionMasked) {
      MotionEvent.ACTION_DOWN, MotionEvent.ACTION_POINTER_DOWN, MotionEvent.ACTION_MOVE -> tell(event)
    }
    return super.dispatchTouchEvent(event)
  }

  /** Each finger: its id, half its width, half its length (in dp) and the direction it lies in, or null. */
  private fun tell(event: MotionEvent) {
    val all = 0 until event.pointerCount
    // Some screens don't measure it. Then there's nothing to say.
    if (all.none { event.getTouchMajor(it) > 0 }) return
    if (all.any { abs(event.getOrientation(it)) > 0.01f }) turns = true
    val half = resources.displayMetrics.density * 2
    onShape(
      mapOf(
        "fingers" to all.map {
          // Android counts from straight up, the app from the right.
          val angle = if (turns) event.getOrientation(it) - PI / 2 else null
          listOf(event.getPointerId(it).toDouble(), event.getTouchMinor(it).toDouble() / half, event.getTouchMajor(it).toDouble() / half, angle)
        },
      ),
    )
  }
}
