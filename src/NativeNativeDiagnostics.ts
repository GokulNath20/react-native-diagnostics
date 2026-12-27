import {
  TurboModuleRegistry,
  type CodegenTypes,
  type TurboModule,
} from 'react-native';

/** One window (about a second) of UI frames, measured on the native side. */
export type NativeFrameStats = {
  /** Frames per second over the window. */
  fps: number;
  /** Frame rate the display was running at, e.g. 60, 90 or 120. */
  refreshRate: number;
  /** Longest gap between two frames in the window, in ms. */
  maxFrameMs: number;
  /** Frames the display showed without a new frame from the app. */
  droppedFrames: number;
  /** Gaps of 100 ms or more in the window. */
  stalls: number;
};

export type NativeDeviceInfo = {
  model: string;
  manufacturer: string;
  osVersion: string;
  appVersion: string;
  buildNumber: string;
  bundleId: string;
};

export interface Spec extends TurboModule {
  getBatteryLevel(): number;
  getBatteryState(): string;
  isLowPowerModeEnabled(): boolean;
  getMemoryUsage(): number;
  getFreeDiskStorage(): number;
  getProcessUptime(): number;
  /** Total CPU time used by the process since it started, in ms. */
  getProcessCpuTime(): number;
  /** True when iOS launched the process ahead of time (pre-warming). */
  wasPrewarmed(): boolean;
  getRefreshRate(): number;
  getDeviceInfo(): NativeDeviceInfo;
  getThermalState(): string;
  startFpsMonitoring(): void;
  stopFpsMonitoring(): void;
  readonly onFrameStats: CodegenTypes.EventEmitter<NativeFrameStats>;
}

// Importing the library must never crash an app, so a missing module, or one
// that fails to start, becomes null; callNative (native.ts) handles that.
// getEnforcing rather than get, because it's what apps stub in their Jest setup.
function load(): Spec | null {
  try {
    return TurboModuleRegistry.getEnforcing<Spec>('NativeDiagnostics');
  } catch {
    return null;
  }
}

export default load();
