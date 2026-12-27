import { callNative } from './native';

export type BatteryState = 'charging' | 'full' | 'unplugged' | 'unknown';

/**
 * Battery level as a fraction from 0.0 to 1.0.
 * iOS simulators return -1 because they have no battery.
 */
export function getBatteryLevel(): number {
  return callNative((native) => native.getBatteryLevel(), -1);
}

/** Whether the device is charging, full or running on battery. */
export function getBatteryState(): BatteryState {
  return callNative(
    (native) => native.getBatteryState() as BatteryState,
    'unknown'
  );
}

/** iOS Low Power Mode or Android Battery Saver. False if unknown. */
export function isLowPowerModeEnabled(): boolean {
  return callNative((native) => native.isLowPowerModeEnabled(), false);
}
