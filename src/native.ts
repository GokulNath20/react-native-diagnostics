import NativeDiagnostics, { type Spec } from './NativeNativeDiagnostics';

let warned = false;

/**
 * Calls the native module and returns the fallback when it isn't in the build
 * or the call throws: a diagnostics library must never take the app down.
 */
export function callNative<T>(call: (native: Spec) => T, fallback: T): T {
  if (NativeDiagnostics == null) {
    if (__DEV__ && !warned) {
      warned = true;
      console.warn(
        "react-native-diagnostics: the native module isn't in this build, so " +
          'every value is reported as unknown. Rebuild the app after ' +
          'installing the library (on iOS, run `pod install` in ios/ first). ' +
          "It needs the New Architecture and doesn't work in Expo Go."
      );
    }
    return fallback;
  }
  try {
    return call(NativeDiagnostics);
  } catch {
    return fallback;
  }
}
