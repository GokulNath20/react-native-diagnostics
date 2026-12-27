import { Platform } from 'react-native';
import {
  getBatteryLevel,
  getBatteryState,
  isLowPowerModeEnabled,
} from './battery';
import { createCpuSampler } from './cpu';
import { getFreeDiskStorage } from './disk';
import { getLatestFrameStats } from './fps';
import { getMemoryUsage } from './memory';
import { callNative } from './native';
import type { NativeDeviceInfo } from './NativeNativeDiagnostics';
import { peekStartupTime, wasPrewarmed } from './startup';
import { getThermalState } from './thermal';
import type { Diagnostics, DiagnosticsMetric } from './useDiagnostics';

export type DiagnosticsSnapshot = {
  /** When the snapshot was taken, as an ISO 8601 string. */
  timestamp: string;
  device: {
    platform: typeof Platform.OS;
    /** e.g. "iPhone16,1" or "Pixel 8". */
    model: string;
    manufacturer: string;
    osVersion: string;
    /** Frame rate the display runs at for this app, e.g. 60 or 120. */
    refreshRate: number;
  };
  app: {
    version: string;
    buildNumber: string;
    bundleId: string;
    /** True in debug builds (`__DEV__`), where JS runs much slower. */
    debug: boolean;
    hermes: boolean;
    reactNativeVersion: string;
  };
  /** Metrics turned off in the options are null. */
  diagnostics: Diagnostics;
  /**
   * The last second of UI frames, or null when nothing is monitoring frames
   * (no mounted DiagnosticsOverlay, useFps or useFrameStats).
   */
  frames: {
    fps: number;
    refreshRate: number;
    maxFrameMs: number;
    /** Refreshes with no new UI frame in the last second (not a total). */
    droppedFrames: number;
    /** UI frame gaps of 100 ms or more in the last second (not a total). */
    stalls: number;
  } | null;
  startup: {
    /** null until getStartupTime has measured it. */
    timeMs: number | null;
    /** iOS pre-warming; when true, timeMs isn't a real launch time. */
    prewarmed: boolean;
  };
};

export type DiagnosticsSnapshotOptions = {
  /** Leave out individual metrics. Every metric defaults to true. */
  metrics?: Partial<Record<DiagnosticsMetric, boolean>>;
};

type StaticInfo = Omit<DiagnosticsSnapshot['device'], 'refreshRate'> & {
  app: DiagnosticsSnapshot['app'];
};

const UNKNOWN_DEVICE: NativeDeviceInfo = {
  model: 'unknown',
  manufacturer: 'unknown',
  osVersion: 'unknown',
  appVersion: 'unknown',
  buildNumber: 'unknown',
  bundleId: 'unknown',
};

// Device and app details can't change while the app runs.
let staticInfo: StaticInfo | null = null;

function readStaticInfo(): StaticInfo {
  if (staticInfo === null) {
    const read = callNative<NativeDeviceInfo | null>(
      (module) => module.getDeviceInfo(),
      null
    );
    const native = read ?? UNKNOWN_DEVICE;
    const rn = Platform.constants.reactNativeVersion;
    const info: StaticInfo = {
      platform: Platform.OS,
      model: native.model,
      manufacturer: native.manufacturer,
      osVersion: native.osVersion,
      app: {
        version: native.appVersion,
        buildNumber: native.buildNumber,
        bundleId: native.bundleId,
        debug: __DEV__,
        hermes: 'HermesInternal' in globalThis,
        reactNativeVersion: `${rn.major}.${rn.minor}.${rn.patch}${
          rn.prerelease ? `-${rn.prerelease}` : ''
        }`,
      },
    };
    if (read === null) {
      // Not stored, so the next snapshot tries again.
      return info;
    }
    staticInfo = info;
  }
  return staticInfo;
}

// Its own sampler, so snapshots don't disturb getCpuUsage() callers.
const sampleCpu = createCpuSampler();

/**
 * Every diagnostic plus device and app details in one plain, JSON-ready
 * object, to attach to a bug report or crash log.
 *
 * CPU is averaged since the previous snapshot (since process start for the
 * first one).
 *
 * On iOS, if you send free disk space off the device, add the `7D9E.1`
 * reason to your app's privacy manifest, or leave it out with
 * `{ metrics: { disk: false } }`.
 */
export function getDiagnosticsSnapshot(
  options: DiagnosticsSnapshotOptions = {}
): DiagnosticsSnapshot {
  const metrics = options.metrics ?? {};
  const read = <T>(metric: DiagnosticsMetric, reader: () => T): T | null =>
    metrics[metric] === false ? null : reader();

  const { app, ...device } = readStaticInfo();
  const frames = getLatestFrameStats();

  return {
    timestamp: new Date().toISOString(),
    device: {
      ...device,
      refreshRate: callNative((native) => native.getRefreshRate(), -1),
    },
    // A copy, so editing a snapshot never changes the cached details.
    app: { ...app },
    diagnostics: {
      batteryLevel: read('battery', getBatteryLevel),
      batteryState: read('battery', getBatteryState),
      lowPowerMode: read('battery', isLowPowerModeEnabled),
      memoryUsage: read('memory', getMemoryUsage),
      thermalState: read('thermal', getThermalState),
      cpuUsage: read('cpu', sampleCpu),
      freeDiskStorage: read('disk', getFreeDiskStorage),
    },
    frames: frames && { ...frames },
    startup: {
      timeMs: peekStartupTime(),
      prewarmed: wasPrewarmed(),
    },
  };
}
