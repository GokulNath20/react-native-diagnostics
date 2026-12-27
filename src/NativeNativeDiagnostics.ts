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

// Not getEnforcing: that throws on import when the app wasn't rebuilt. Call it
// through callNative (native.ts), which handles the missing module.
export default TurboModuleRegistry.get<Spec>('NativeDiagnostics');
