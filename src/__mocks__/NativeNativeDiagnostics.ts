import { jest } from '@jest/globals';

// Manual mock for the TurboModule. Tests opt in with
// jest.mock('../NativeNativeDiagnostics') and reach the helpers below through
// jest.requireMock, so they share this instance with the code under test.

import type {
  NativeDeviceInfo,
  NativeFrameStats,
} from '../NativeNativeDiagnostics';

type FrameStatsListener = (stats: NativeFrameStats) => void;

const fpsListeners = new Set<FrameStatsListener>();

const NativeDiagnostics = {
  getBatteryLevel: jest.fn<() => number>(),
  getBatteryState: jest.fn<() => string>(),
  isLowPowerModeEnabled: jest.fn<() => boolean>(),
  getMemoryUsage: jest.fn<() => number>(),
  getFreeDiskStorage: jest.fn<() => number>(),
  getProcessUptime: jest.fn<() => number>(),
  getProcessCpuTime: jest.fn<() => number>(),
  wasPrewarmed: jest.fn<() => boolean>(),
  getRefreshRate: jest.fn<() => number>(),
  getDeviceInfo: jest.fn<() => NativeDeviceInfo>(),
  getThermalState: jest.fn<() => string>(),
  startFpsMonitoring: jest.fn<() => void>(),
  stopFpsMonitoring: jest.fn<() => void>(),
  onFrameStats: jest.fn((listener: FrameStatsListener) => {
    fpsListeners.add(listener);
    return {
      remove: () => {
        fpsListeners.delete(listener);
      },
    };
  }),
};

export const DEFAULTS = {
  batteryLevel: 0.5,
  batteryState: 'charging',
  lowPowerMode: false,
  memoryUsage: 150_000_000,
  freeDiskStorage: 8_000_000_000,
  processUptime: 1234,
  thermalState: 'nominal',
  // 12.5% of one core over the 1234 ms process uptime.
  processCpuTime: 154.25,
  cpuUsage: 12.5,
  prewarmed: false,
  refreshRate: 60,
  deviceInfo: {
    model: 'iPhone16,1',
    manufacturer: 'Apple',
    osVersion: '26.1',
    appVersion: '1.4.0',
    buildNumber: '42',
    bundleId: 'com.example.app',
  } satisfies NativeDeviceInfo,
};

/** Clears calls, queued return values and FPS listeners; restores defaults. */
export function resetNativeMock() {
  for (const fn of Object.values(NativeDiagnostics)) {
    fn.mockClear();
  }
  NativeDiagnostics.getBatteryLevel
    .mockReset()
    .mockReturnValue(DEFAULTS.batteryLevel);
  NativeDiagnostics.getBatteryState
    .mockReset()
    .mockReturnValue(DEFAULTS.batteryState);
  NativeDiagnostics.isLowPowerModeEnabled
    .mockReset()
    .mockReturnValue(DEFAULTS.lowPowerMode);
  NativeDiagnostics.getMemoryUsage
    .mockReset()
    .mockReturnValue(DEFAULTS.memoryUsage);
  NativeDiagnostics.getFreeDiskStorage
    .mockReset()
    .mockReturnValue(DEFAULTS.freeDiskStorage);
  NativeDiagnostics.getProcessUptime
    .mockReset()
    .mockReturnValue(DEFAULTS.processUptime);
  NativeDiagnostics.getThermalState
    .mockReset()
    .mockReturnValue(DEFAULTS.thermalState);
  NativeDiagnostics.getProcessCpuTime
    .mockReset()
    .mockReturnValue(DEFAULTS.processCpuTime);
  NativeDiagnostics.wasPrewarmed
    .mockReset()
    .mockReturnValue(DEFAULTS.prewarmed);
  NativeDiagnostics.getRefreshRate
    .mockReset()
    .mockReturnValue(DEFAULTS.refreshRate);
  NativeDiagnostics.getDeviceInfo
    .mockReset()
    .mockReturnValue(DEFAULTS.deviceInfo);
  fpsListeners.clear();
}

/** Simulates the native module emitting an onFrameStats event. */
export function emitFrameStats(stats: Partial<NativeFrameStats> = {}) {
  const full: NativeFrameStats = {
    fps: 60,
    refreshRate: 60,
    maxFrameMs: 16.7,
    droppedFrames: 0,
    stalls: 0,
    ...stats,
  };
  fpsListeners.forEach((listener) => listener(full));
}

/** Emits a smooth window at the given FPS on a 60 Hz display. */
export function emitFps(fps: number) {
  emitFrameStats({ fps });
}

export function fpsListenerCount() {
  return fpsListeners.size;
}

resetNativeMock();

export default NativeDiagnostics;
