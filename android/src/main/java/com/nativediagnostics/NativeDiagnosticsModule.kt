package com.nativediagnostics

import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageInfo
import android.content.pm.PackageManager
import android.hardware.display.DisplayManager
import android.os.BatteryManager
import android.os.Build
import android.os.Debug
import android.os.PowerManager
import android.os.Process
import android.os.StatFs
import android.os.SystemClock
import android.view.Choreographer
import android.view.Display
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.LifecycleEventListener
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.UiThreadUtil
import com.facebook.react.bridge.WritableMap
import kotlin.math.max
import kotlin.math.roundToLong

class NativeDiagnosticsModule(reactContext: ReactApplicationContext) :
  NativeNativeDiagnosticsSpec(reactContext), LifecycleEventListener {

  init {
    reactContext.addLifecycleEventListener(this)
  }

  // Frame monitoring state. Only touched on the UI thread.
  private var fpsRunning = false
  private var windowStartNanos = 0L
  private var lastFrameNanos = 0L
  private var frameIntervalNanos = 0L
  private var windowRefreshRate = 0.0
  private var windowFrames = 0
  private var windowMaxFrameNanos = 0L
  private var windowDropped = 0L
  private var windowStalls = 0

  private val frameCallback = object : Choreographer.FrameCallback {
    override fun doFrame(frameTimeNanos: Long) {
      if (!fpsRunning) {
        return
      }

      if (windowStartNanos == 0L) {
        startWindow(frameTimeNanos)
      } else {
        val frameNanos = frameTimeNanos - lastFrameNanos
        windowFrames++
        windowMaxFrameNanos = max(windowMaxFrameNanos, frameNanos)
        // A frame that took 2.6 intervals means about two vsyncs went by
        // without a new frame.
        val intervals = (frameNanos.toDouble() / frameIntervalNanos).roundToLong()
        windowDropped += max(0L, intervals - 1)
        if (frameNanos >= STALL_THRESHOLD_NANOS) {
          windowStalls++
        }
        lastFrameNanos = frameTimeNanos

        val elapsedNanos = frameTimeNanos - windowStartNanos
        if (elapsedNanos >= 1_000_000_000L) {
          val stats = Arguments.createMap().apply {
            putDouble("fps", windowFrames * 1_000_000_000.0 / elapsedNanos)
            putDouble("refreshRate", windowRefreshRate)
            putDouble("maxFrameMs", windowMaxFrameNanos / 1_000_000.0)
            putDouble("droppedFrames", windowDropped.toDouble())
            putDouble("stalls", windowStalls.toDouble())
          }
          emitOnFrameStats(stats)
          startWindow(frameTimeNanos)
        }
      }

      Choreographer.getInstance().postFrameCallback(this)
    }
  }

  // Adaptive-refresh displays switch rates (e.g. 120 Hz while scrolling, 60
  // when idle), so the rate is read again at the start of every window.
  private fun startWindow(frameTimeNanos: Long) {
    windowRefreshRate = getRefreshRate()
    frameIntervalNanos = (1_000_000_000.0 / windowRefreshRate).toLong()
    windowStartNanos = frameTimeNanos
    lastFrameNanos = frameTimeNanos
    windowFrames = 0
    windowMaxFrameNanos = 0L
    windowDropped = 0L
    windowStalls = 0
  }

  override fun getBatteryLevel(): Double {
    val batteryManager =
      reactApplicationContext.getSystemService(Context.BATTERY_SERVICE) as BatteryManager
    val percentage = batteryManager.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY)
    // Unsupported devices return Integer.MIN_VALUE (or 0 on old target SDKs).
    if (percentage < 0) {
      return -1.0
    }
    return percentage / 100.0
  }

  override fun getBatteryState(): String {
    // ACTION_BATTERY_CHANGED is sticky: passing a null receiver just returns
    // the latest value without registering anything.
    val intent =
      reactApplicationContext.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
        ?: return "unknown"
    val pluggedIn = intent.getIntExtra(BatteryManager.EXTRA_PLUGGED, 0) != 0

    return when (intent.getIntExtra(BatteryManager.EXTRA_STATUS, -1)) {
      BatteryManager.BATTERY_STATUS_CHARGING -> "charging"
      BatteryManager.BATTERY_STATUS_FULL -> "full"
      BatteryManager.BATTERY_STATUS_DISCHARGING -> "unplugged"
      // Plugged in but paused, e.g. by a charge limit; iOS reports this as
      // charging too.
      BatteryManager.BATTERY_STATUS_NOT_CHARGING -> if (pluggedIn) "charging" else "unplugged"
      else -> "unknown"
    }
  }

  override fun isLowPowerModeEnabled(): Boolean {
    val powerManager =
      reactApplicationContext.getSystemService(Context.POWER_SERVICE) as PowerManager
    return powerManager.isPowerSaveMode
  }

  override fun getFreeDiskStorage(): Double {
    return StatFs(reactApplicationContext.filesDir.path).availableBytes.toDouble()
  }

  override fun getProcessUptime(): Double {
    return (SystemClock.elapsedRealtime() - Process.getStartElapsedRealtime()).toDouble()
  }

  // Cumulative and stateless, so every caller can work out its own average
  // without disturbing anyone else's.
  override fun getProcessCpuTime(): Double {
    return Process.getElapsedCpuTime().toDouble()
  }

  // Android has no equivalent of iOS pre-warming.
  override fun wasPrewarmed(): Boolean = false

  override fun getRefreshRate(): Double {
    val displayManager =
      reactApplicationContext.getSystemService(Context.DISPLAY_SERVICE) as DisplayManager
    val rate = displayManager.getDisplay(Display.DEFAULT_DISPLAY)?.refreshRate ?: 0f
    return if (rate > 0f) rate.toDouble() else DEFAULT_REFRESH_RATE
  }

  override fun getDeviceInfo(): WritableMap {
    val packageInfo = packageInfo()
    val buildNumber = when {
      packageInfo == null -> "unknown"
      Build.VERSION.SDK_INT >= Build.VERSION_CODES.P -> packageInfo.longVersionCode.toString()
      else -> @Suppress("DEPRECATION") packageInfo.versionCode.toString()
    }

    return Arguments.createMap().apply {
      putString("model", Build.MODEL)
      putString("manufacturer", Build.MANUFACTURER)
      putString("osVersion", Build.VERSION.RELEASE)
      putString("appVersion", packageInfo?.versionName ?: "unknown")
      putString("buildNumber", buildNumber)
      putString("bundleId", reactApplicationContext.packageName)
    }
  }

  private fun packageInfo(): PackageInfo? {
    val packageManager = reactApplicationContext.packageManager
    val packageName = reactApplicationContext.packageName
    return try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
        packageManager.getPackageInfo(packageName, PackageManager.PackageInfoFlags.of(0))
      } else {
        @Suppress("DEPRECATION")
        packageManager.getPackageInfo(packageName, 0)
      }
    } catch (e: PackageManager.NameNotFoundException) {
      null
    }
  }

  override fun getMemoryUsage(): Double {
    val memoryInfo = Debug.MemoryInfo()
    Debug.getMemoryInfo(memoryInfo)
    return memoryInfo.totalPss * 1024.0
  }

  override fun getThermalState(): String {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
      return "unknown"
    }

    val powerManager =
      reactApplicationContext.getSystemService(Context.POWER_SERVICE) as PowerManager
    return when (powerManager.currentThermalStatus) {
      PowerManager.THERMAL_STATUS_NONE,
      PowerManager.THERMAL_STATUS_LIGHT -> "nominal"
      PowerManager.THERMAL_STATUS_MODERATE -> "fair"
      PowerManager.THERMAL_STATUS_SEVERE -> "serious"
      PowerManager.THERMAL_STATUS_CRITICAL,
      PowerManager.THERMAL_STATUS_EMERGENCY,
      PowerManager.THERMAL_STATUS_SHUTDOWN -> "critical"
      else -> "unknown"
    }
  }

  override fun startFpsMonitoring() {
    UiThreadUtil.runOnUiThread {
      if (fpsRunning) {
        return@runOnUiThread
      }
      fpsRunning = true
      windowStartNanos = 0L
      Choreographer.getInstance().postFrameCallback(frameCallback)
    }
  }

  override fun stopFpsMonitoring() {
    UiThreadUtil.runOnUiThread {
      fpsRunning = false
      Choreographer.getInstance().removeFrameCallback(frameCallback)
    }
  }

  // Called on the UI thread when the app returns to the foreground. Frames
  // stop while backgrounded, so start a fresh window instead of reporting the
  // whole background period as one huge stall.
  override fun onHostResume() {
    windowStartNanos = 0L
  }

  override fun onHostPause() {}

  override fun onHostDestroy() {}

  // Called when React tears the module down, e.g. on a JS reload, where the
  // useFps cleanup never runs.
  override fun invalidate() {
    reactApplicationContext.removeLifecycleEventListener(this)
    UiThreadUtil.runOnUiThread {
      fpsRunning = false
      Choreographer.getInstance().removeFrameCallback(frameCallback)
    }
    super.invalidate()
  }

  companion object {
    const val NAME = NativeNativeDiagnosticsSpec.NAME
    private const val DEFAULT_REFRESH_RATE = 60.0
    // Matches the JS stall threshold in jsFps.ts.
    private const val STALL_THRESHOLD_NANOS = 100_000_000L
  }
}
