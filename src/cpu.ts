import { callNative } from './native';

// Android counts CPU time in whole milliseconds, so over a shorter gap than
// this the rounding alone would swing the result by more than 10%.
const MIN_WINDOW_MS = 10;

/**
 * Reads CPU usage as a percentage of one core, averaged since the previous
 * read of the same sampler (since process start on the first read). -1 if
 * unknown.
 */
export type CpuSampler = () => number;

/**
 * Creates an independent CPU usage reader. Each sampler remembers its own
 * previous reading, so several of them (e.g. the overlay and your own
 * logging) never shorten each other's averaging window.
 */
export function createCpuSampler(): CpuSampler {
  let last: { cpuMs: number; wallMs: number } | null = null;
  let lastUsage = -1;

  return () => {
    const cpuMs = callNative((native) => native.getProcessCpuTime(), -1);
    const wallMs = performance.now();
    if (cpuMs < 0) {
      return -1;
    }

    if (last === null) {
      const uptimeMs = callNative((native) => native.getProcessUptime(), -1);
      lastUsage = uptimeMs > 0 ? (cpuMs * 100) / uptimeMs : -1;
    } else {
      const wallDelta = wallMs - last.wallMs;
      if (wallDelta < MIN_WINDOW_MS) {
        // Called again almost at once: too little time to measure.
        return lastUsage;
      }
      lastUsage = Math.max(0, ((cpuMs - last.cpuMs) * 100) / wallDelta);
    }

    last = { cpuMs, wallMs };
    return lastUsage;
  };
}

const defaultSampler = createCpuSampler();

/**
 * CPU used by this app, as a percentage of one core, averaged since the
 * previous call (since process start on the first call). Can exceed 100 on
 * multi-core devices. -1 if unknown.
 *
 * Calls from different places share one averaging window. Use
 * createCpuSampler() to get a reader of your own.
 */
export function getCpuUsage(): number {
  return defaultSampler();
}
