import { callNative } from './native';

/** Memory used by this app process, in bytes. -1 if unknown. */
export function getMemoryUsage(): number {
  return callNative((native) => native.getMemoryUsage(), -1);
}
