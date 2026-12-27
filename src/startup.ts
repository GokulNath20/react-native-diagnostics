import { useEffect, useState } from 'react';
import { callNative } from './native';

let startupTimeMs: number | null = null;
let prewarmed: boolean | null = null;

/**
 * Time from process start until the first call, in ms. Call it once your app
 * is ready, e.g. when the first screen has rendered; later calls return the
 * same value. -1 if unknown.
 *
 * iOS may pre-warm an app process before the user launches it, which makes
 * the value larger than what the user experienced. Check wasPrewarmed().
 */
export function getStartupTime(): number {
  if (startupTimeMs === null) {
    startupTimeMs = callNative((native) => native.getProcessUptime(), -1);
  }
  return startupTimeMs;
}

/** The startup time if it has been measured, without measuring it. */
export function peekStartupTime(): number | null {
  return startupTimeMs;
}

/**
 * True when iOS launched this process ahead of time (pre-warming), so
 * getStartupTime() includes time before the user opened the app and should
 * not be used as a launch time. Always false on Android.
 */
export function wasPrewarmed(): boolean {
  if (prewarmed === null) {
    prewarmed = callNative((native) => native.wasPrewarmed(), false);
  }
  return prewarmed;
}

/**
 * Startup time measured when the calling component first mounts. Use it in
 * your root component to measure time to first render.
 */
export function useStartupTime(): number | null {
  const [value, setValue] = useState<number | null>(startupTimeMs);

  useEffect(() => {
    setValue(getStartupTime());
  }, []);

  return value;
}
