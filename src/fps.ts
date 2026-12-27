import { useEffect, useState } from 'react';
import { callNative } from './native';
import type { NativeFrameStats } from './NativeNativeDiagnostics';

// Native monitoring is shared, so only start it for the first user and only
// stop it when the last one unmounts.
let activeUsers = 0;
let latestSubscription: { remove(): void } | null = null;
let latest: NativeFrameStats | null = null;

/**
 * The most recent native frame window, or null when no component is
 * monitoring frames. Used by getDiagnosticsSnapshot.
 */
export function getLatestFrameStats(): NativeFrameStats | null {
  return latest;
}

function onFrameStats(listener: (stats: NativeFrameStats) => void) {
  return callNative<{ remove(): void } | null>(
    (native) => native.onFrameStats(listener),
    null
  );
}

function retainMonitoring() {
  if (activeUsers++ === 0) {
    latestSubscription = onFrameStats((stats) => {
      latest = stats;
    });
    callNative((native) => native.startFpsMonitoring(), undefined);
  }
}

function releaseMonitoring() {
  if (--activeUsers === 0) {
    callNative((native) => native.stopFpsMonitoring(), undefined);
    latestSubscription?.remove();
    latestSubscription = null;
    latest = null;
  }
}

export type UseFpsOptions = {
  /** Turns FPS monitoring on or off. Default: true. */
  enabled?: boolean;
};

export type UseFrameStatsOptions = UseFpsOptions;

export type FrameStats = {
  /** UI frames per second over the last second. null until the first reading. */
  fps: number | null;
  /**
   * Frame rate the display was running at, e.g. 60, 90 or 120. null until
   * the first reading.
   */
  refreshRate: number | null;
  /** Longest gap between two UI frames in the last second, in ms. */
  maxFrameMs: number | null;
  /**
   * Running total of refreshes with no new UI frame since the hook started.
   * Names ending in Count are totals; the others cover the last second.
   */
  droppedFrameCount: number;
  /** Running total of UI frame gaps of 100 ms or more since the hook started. */
  stallCount: number;
};

const INITIAL: FrameStats = {
  fps: null,
  refreshRate: null,
  maxFrameMs: null,
  droppedFrameCount: 0,
  stallCount: 0,
};

/**
 * Live UI (native) frame statistics, updated about once per second.
 * Monitoring runs only while a component is using this hook or useFps with
 * enabled set to true; when disabled, the last values are kept.
 */
export function useFrameStats({
  enabled = true,
}: UseFrameStatsOptions = {}): FrameStats {
  const [stats, setStats] = useState<FrameStats>(INITIAL);

  useEffect(() => {
    if (!enabled) {
      return;
    }

    const subscription = onFrameStats((window) => {
      setStats((prev) => ({
        fps: window.fps,
        refreshRate: window.refreshRate,
        maxFrameMs: window.maxFrameMs,
        droppedFrameCount: prev.droppedFrameCount + window.droppedFrames,
        stallCount: prev.stallCount + window.stalls,
      }));
    });
    retainMonitoring();

    return () => {
      subscription?.remove();
      releaseMonitoring();
    };
  }, [enabled]);

  return stats;
}

/**
 * Live UI frame rate, updated about once per second. null until the first
 * reading. Monitoring runs only while a component is using this hook with
 * enabled set to true; when disabled, the last value is kept.
 */
export function useFps(options: UseFpsOptions = {}): number | null {
  return useFrameStats(options).fps;
}
