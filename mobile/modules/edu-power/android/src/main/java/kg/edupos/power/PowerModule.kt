package kg.edupos.power

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.PowerManager
import android.provider.Settings
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Android battery optimization (Doze and app standby) for this app only. While it is on, the
 * system may stop background work, so the radio and order alerts are late or missed.
 */
class PowerModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("EduPower")

    // True when the app is exempt from battery optimization; null when the system cannot tell.
    Function("isIgnoringBatteryOptimizations") {
      val context = appContext.reactContext ?: return@Function null
      val power = context.getSystemService(Context.POWER_SERVICE) as? PowerManager ?: return@Function null
      power.isIgnoringBatteryOptimizations(context.packageName)
    }

    // Opens the most direct screen the device has. Returns which one opened, or null.
    Function("openBatteryOptimizationSettings") {
      val context = appContext.reactContext ?: return@Function null
      val packageUri = Uri.parse("package:${context.packageName}")
      val screens = listOf(
        "request" to Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, packageUri),
        "list" to Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS),
        "app" to Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, packageUri),
      )
      for ((kind, intent) in screens) {
        if (open(context, intent)) return@Function kind
      }
      null
    }
  }

  private fun open(context: Context, intent: Intent): Boolean {
    val activity = appContext.currentActivity
    if (activity == null) intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    return try {
      (activity ?: context).startActivity(intent)
      true
    } catch (_: ActivityNotFoundException) {
      false
    } catch (_: SecurityException) {
      false
    }
  }
}
