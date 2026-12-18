package com.nativediagnostics

import android.annotation.TargetApi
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
  // Vsync interval of the previous frame, used to count dropped frames.
  private var expectedIntervalNanos = 0L
  private var windowIntervalSumNanos = 0L
  private var windowFrames = 0
  private var windowMaxFrameNanos = 0L
  private var windowDropped = 0L
  private var windowStalls = 0

  // Below Android 13 there's no per-frame vsync interval, so it comes from
  // the display's current mode, updated whenever the display changes mode.
  private var displayIntervalNanos = intervalOf(DEFAULT_REFRESH_RATE)
  private var displayListenerRegistered = false
  // A Choreographer.VsyncCallback on Android 13+. Typed Any so this class
  // still loads on older versions, which don't have that interface.
  private var vsyncCallback: Any? = null

  private val displayListener = object : DisplayManager.DisplayListener {
    override fun onDisplayChanged(displayId: Int) {
      if (displayId == Display.DEFAULT_DISPLAY) {
        displayIntervalNanos = intervalOf(getRefreshRate())
      }
    }

    override fun onDisplayAdded(displayId: Int) {}

    override fun onDisplayRemoved(displayId: Int) {}
  }

  private val frameCallback = object : Choreographer.FrameCallback {
    override fun doFrame(frameTimeNanos: Long) {
      if (!fpsRunning) {
        return
      }
      onFrame(frameTimeNanos, displayIntervalNanos)
      Choreographer.getInstance().postFrameCallback(this)
    }
  }

  // Android 13+: each vsync reports when the next frames are due, so the
  // interval reflects the rate the app is really getting, including adaptive
  // and variable refresh displays that run below their mode's rate.
  @TargetApi(Build.VERSION_CODES.TIRAMISU)
  private inner class VsyncReader : Choreographer.VsyncCallback {
    override fun onVsync(data: Choreographer.FrameData) {
      if (!fpsRunning) {
        return
      }
      val timelines = data.frameTimelines
      val measured = if (timelines.size >= 2) {
        timelines[1].expectedPresentationTimeNanos -
          timelines[0].expectedPresentationTimeNanos
      } else {
        0L
      }
      onFrame(data.frameTimeNanos, if (measured > 0L) measured else displayIntervalNanos)
      Choreographer.getInstance().postVsyncCallback(this)
    }
  }

  private fun onFrame(frameTimeNanos: Long, intervalNanos: Long) {
    if (windowStartNanos == 0L) {
      startWindow(frameTimeNanos, intervalNanos)
      return
    }

    val frameNanos = frameTimeNanos - lastFrameNanos
    windowFrames++
    windowMaxFrameNanos = max(windowMaxFrameNanos, frameNanos)
    if (expectedIntervalNanos > 0L) {
      // A frame that took 2.6 intervals means about two vsyncs went by
      // without a new frame.
      val intervals = (frameNanos.toDouble() / expectedIntervalNanos).roundToLong()
      windowDropped += max(0L, intervals - 1)
    }
    if (frameNanos >= STALL_THRESHOLD_NANOS) {
      windowStalls++
    }
    expectedIntervalNanos = intervalNanos
    windowIntervalSumNanos += intervalNanos
    lastFrameNanos = frameTimeNanos

    val elapsedNanos = frameTimeNanos - windowStartNanos
    if (elapsedNanos >= 1_000_000_000L) {
      val averageInterval = windowIntervalSumNanos.toDouble() / windowFrames
      val refreshRate =
        if (averageInterval > 0) (1_000_000_000.0 / averageInterval).roundToLong().toDouble()
        else DEFAULT_REFRESH_RATE
      val stats = Arguments.createMap().apply {
        putDouble("fps", windowFrames * 1_000_000_000.0 / elapsedNanos)
        putDouble("refreshRate", refreshRate)
        putDouble("maxFrameMs", windowMaxFrameNanos / 1_000_000.0)
        putDouble("droppedFrames", windowDropped.toDouble())
        putDouble("stalls", windowStalls.toDouble())
      }
      emitOnFrameStats(stats)
      startWindow(frameTimeNanos, intervalNanos)
    }
  }

  private fun startWindow(frameTimeNanos: Long, intervalNanos: Long) {
    windowStartNanos = frameTimeNanos
    lastFrameNanos = frameTimeNanos
    expectedIntervalNanos = intervalNanos
    windowIntervalSumNanos = 0L
    windowFrames = 0
    windowMaxFrameNanos = 0L
    windowDropped = 0L
    windowStalls = 0
  }

  // Must run on the UI thread.
  private fun postNextFrame() {
    val choreographer = Choreographer.getInstance()
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      val reader = (vsyncCallback as? VsyncReader) ?: VsyncReader().also { vsyncCallback = it }
      choreographer.postVsyncCallback(reader)
    } else {
      choreographer.postFrameCallback(frameCallback)
    }
  }

  // Must run on the UI thread.
  private fun removeFrameCallbacks() {
    val choreographer = Choreographer.getInstance()
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      (vsyncCallback as? VsyncReader)?.let { choreographer.removeVsyncCallback(it) }
    }
    choreographer.removeFrameCallback(frameCallback)
  }

  private fun displayManager(): DisplayManager =
    reactApplicationContext.getSystemService(Context.DISPLAY_SERVICE) as DisplayManager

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
    val rate = displayManager().getDisplay(Display.DEFAULT_DISPLAY)?.refreshRate ?: 0f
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
      displayIntervalNanos = intervalOf(getRefreshRate())
      if (!displayListenerRegistered) {
        // A null handler delivers changes on this (the UI) thread.
        displayManager().registerDisplayListener(displayListener, null)
        displayListenerRegistered = true
      }
      postNextFrame()
    }
  }

  override fun stopFpsMonitoring() {
    UiThreadUtil.runOnUiThread { stopFrameMonitoring() }
  }

  // Must run on the UI thread.
  private fun stopFrameMonitoring() {
    fpsRunning = false
    removeFrameCallbacks()
    if (displayListenerRegistered) {
      displayManager().unregisterDisplayListener(displayListener)
      displayListenerRegistered = false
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
    UiThreadUtil.runOnUiThread { stopFrameMonitoring() }
    super.invalidate()
  }

  companion object {
    const val NAME = NativeNativeDiagnosticsSpec.NAME
    private const val DEFAULT_REFRESH_RATE = 60.0
    // Matches the JS stall threshold in jsFps.ts.
    private const val STALL_THRESHOLD_NANOS = 100_000_000L

    private fun intervalOf(refreshRate: Double): Long =
      (1_000_000_000.0 / refreshRate).toLong()
  }
}
