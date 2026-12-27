# react-native-diagnostics

Lightweight native diagnostics for React Native: battery, memory, CPU, thermal state, disk space, FPS and startup time via a typed TurboModule.

Add one line to your app and a see-through overlay shows every value live on top of your screens while you develop and test. Or use the hooks to build your own UI. See the [Quick start](#quick-start).

## Requirements

- iOS and Android. Web isn't supported, because the diagnostics come from native code.
- React Native 0.80 or newer
- The New Architecture (the default since React Native 0.76). The old architecture is not supported.

## Installation

```sh
npm install react-native-diagnostics
cd ios && pod install
```

Then rebuild your app. A JS reload is not enough, because the library contains native code.

### Expo

The library doesn't work in Expo Go. Use a [development build](https://docs.expo.dev/develop/development-builds/introduction/):

```sh
npx expo install react-native-diagnostics
npx expo prebuild
```

No config plugin is needed.

### iOS privacy manifest

`getFreeDiskStorage` uses a disk space API that Apple requires a reason for. The library ships its own `PrivacyInfo.xcprivacy` declaring it with reasons `85F4.1` (showing disk space to the user) and `E174.1` (checking for space before writing files), and React Native merges it into your app's manifest during `pod install`. You don't need to do anything unless you use the value for another purpose, such as sending it in a bug report (`7D9E.1`). In that case, add that reason to your app's `PrivacyInfo.xcprivacy`. See [Apple's documentation](https://developer.apple.com/documentation/bundleresources/describing-use-of-required-reason-api) for the full list.

## Quick start

The fastest way to use the library is the built-in overlay: a see-through panel that floats above every screen and shows all the diagnostics live while you use your app.

**1. Install the package** and rebuild your app (see [Installation](#installation)).

**2. Add one line at the root of your app**, after your navigator, so the overlay sits above every screen:

```tsx
import { DiagnosticsOverlay } from 'react-native-diagnostics';

export default function App() {
  return (
    <>
      <NavigationContainer>{/* your screens */}</NavigationContainer>
      <DiagnosticsOverlay enabled={__DEV__} />
    </>
  );
}
```

With Expo Router, put it in your root layout, `app/_layout.tsx`:

```tsx
import { Stack } from 'expo-router';
import { DiagnosticsOverlay } from 'react-native-diagnostics';

export default function RootLayout() {
  return (
    <>
      <Stack />
      <DiagnosticsOverlay enabled={__DEV__} />
    </>
  );
}
```

**3. Run a debug build.** The panel appears in the top-right corner. Navigate through your app and test features as usual; the values update live.

### What the overlay shows

| Value         | Meaning                                                                                    |
| ------------- | ------------------------------------------------------------------------------------------ |
| **UI FPS**    | Native frame rate. Drops when rendering or animations are too heavy.                       |
| **JS FPS**    | How smoothly the JS thread runs. Drops when JavaScript blocks, e.g. a heavy render or loop. |
| **CPU**       | CPU used by your app, as a percentage of one core (can exceed 100 on multi-core devices).  |
| **Memory**    | Memory used by your app process.                                                            |
| **UI frame**  | Longest gap between two UI frames in the last second.                                       |
| **UI stalls** | Number of UI freezes of 100 ms or more since the overlay appeared.                          |
| **JS frame**  | Longest gap between two JS frames in the last second.                                       |
| **JS stalls** | Number of JS freezes of 100 ms or more since the overlay appeared.                          |
| **Thermal**   | How hot the device is: `nominal`, `fair`, `serious` or `critical`.                          |
| **Battery**   | Battery level and charging state. `n/a` on simulators, which have no battery.               |
| **Low power** | Whether iOS Low Power Mode or Android Battery Saver is on.                                  |
| **Disk free** | Free storage available to your app.                                                         |
| **Startup**   | Time from process start until the overlay first rendered. `prewarmed` when iOS started the app ahead of time, which makes the time meaningless. |

Values are green when healthy, amber when worth a look and red when there's a problem. UI FPS is rated against the display's actual refresh rate, so 60 fps is green on a 60 Hz screen but red on a 120 Hz one. JS FPS is rated against at most 60, because a JS thread that keeps up at 60 fps is healthy on any screen. The dot next to **DIAGNOSTICS** shows the worst of FPS, CPU and thermal state, so you can tell at a glance whether something is wrong. The bars under each FPS value show the last 30 seconds.

### Using the overlay

- **Move it:** drag the panel anywhere. It snaps to the nearest side of the screen.
- **Shrink it:** tap the header to collapse it to a small pill showing FPS and memory. Tap the pill to expand it again.
- **See through it:** the panel is see-through so your own screen stays visible underneath, and touches outside the panel go straight to your app.

## Turning the overlay on and off

The overlay is controlled by its `enabled` prop. When `enabled` is `false`, the overlay renders nothing and stops all monitoring: no polling, no native FPS tracking and no frame callbacks. It costs nothing while off.

### Development builds only (recommended)

```tsx
<DiagnosticsOverlay enabled={__DEV__} />
```

`__DEV__` is `true` in debug builds and `false` in release builds, so the overlay never appears for your users.

### Toggle it from the dev menu

Add a **Toggle diagnostics** item to the React Native dev menu (shake the device, or press <kbd>Cmd</kbd>+<kbd>D</kbd> on the iOS simulator or <kbd>Cmd</kbd>+<kbd>M</kbd> on the Android emulator):

```tsx
import { useEffect, useState } from 'react';
import { DevSettings } from 'react-native';
import { DiagnosticsOverlay } from 'react-native-diagnostics';

export default function App() {
  const [showDiagnostics, setShowDiagnostics] = useState(__DEV__);

  useEffect(() => {
    // Does nothing in release builds.
    DevSettings.addMenuItem('Toggle diagnostics', () =>
      setShowDiagnostics((show) => !show)
    );
  }, []);

  return (
    <>
      <NavigationContainer>{/* your screens */}</NavigationContainer>
      <DiagnosticsOverlay enabled={showDiagnostics} />
    </>
  );
}
```

### Internal or QA release builds

To show the overlay in a release build for testers (for example a TestFlight or internal track build) but not in your store build, pass any flag you set at build time. With Expo:

```tsx
<DiagnosticsOverlay
  enabled={process.env.EXPO_PUBLIC_SHOW_DIAGNOSTICS === 'true'}
/>
```

Then set the variable only in the build profile your testers get, in `eas.json`:

```json
{
  "build": {
    "preview": {
      "env": { "EXPO_PUBLIC_SHOW_DIAGNOSTICS": "true" }
    }
  }
}
```

In a bare React Native app, use whatever you already use for build-time configuration, such as [react-native-config](https://github.com/lugg/react-native-config).

### Always on

`enabled` defaults to `true`, so `<DiagnosticsOverlay />` on its own is always shown, including in release builds. Use this only for internal apps.

### Removing it

Delete the `<DiagnosticsOverlay />` line. Nothing else needs to change.

## Customising the overlay

```tsx
<DiagnosticsOverlay
  enabled={__DEV__}
  position="bottom-left" // start in another corner
  initiallyCollapsed // start as the small pill
  backgroundOpacity={0.8} // 0 = fully see-through, 1 = solid
  options={{
    metrics: { disk: false, battery: false }, // hide metrics you don't need
    memoryIntervalMs: 2000, // poll memory more often
  }}
/>
```

The overlay keeps clear of the status bar and home indicator using typical sizes. If your app has a custom header or you use [react-native-safe-area-context](https://github.com/AppAndFlow/react-native-safe-area-context), pass exact insets:

```tsx
import { useSafeAreaInsets } from 'react-native-safe-area-context';

function Diagnostics() {
  const insets = useSafeAreaInsets();
  return (
    <DiagnosticsOverlay
      enabled={__DEV__}
      insets={{ top: insets.top + 8, bottom: insets.bottom + 8 }}
    />
  );
}
```

`useSafeAreaInsets` must be called inside `SafeAreaProvider`. See [`<DiagnosticsOverlay />`](#diagnosticsoverlay-) for every prop.

## Troubleshooting

**The overlay doesn't appear.**

- Check that `enabled` is `true`. `__DEV__` is `false` in release builds.
- Render it at the root of your app, after your navigator, not inside a screen or a `ScrollView`.
- React Native's `Modal` and native modal screens (for example native-stack modals on iOS) are drawn above the overlay, because it lives inside your React tree.

**The console warns that "the native module isn't in this build".**

The native code isn't in your build yet. Your app keeps running, but every native value is unknown (`-1`, `'unknown'` or `false`) and UI FPS has no reading. The warning appears once, in development only, the first time the library needs the native code. To fix it, run `pod install` in `ios/` and rebuild the app; a JS reload isn't enough. The library needs the New Architecture and doesn't work in Expo Go.

**Jest fails with "SyntaxError: Unexpected token 'export'".**

The package ships as ES modules, which Jest has to transform. Add it to the list of packages your Jest config doesn't ignore:

```js
// jest.config.js
module.exports = {
  preset: '@react-native/jest-preset',
  transformIgnorePatterns: [
    'node_modules/(?!((jest-)?react-native|@react-native(-community)?|react-native-diagnostics)/)',
  ],
};
```

If you already set `transformIgnorePatterns`, add `react-native-diagnostics` to your own list instead. Your tests then run without the native module, so values are unknown unless you mock them.

**The panel covers my header or sits under the notch.**

Drag it out of the way, start it in another corner with `position`, or pass exact `insets` (see [Customising the overlay](#customising-the-overlay)).

**A value shows `--`.**

FPS and JS frame need about a second of frames before the first reading. Any other value shows `--` when the device can't report it.

**UI FPS is stuck at 60 on a 120 Hz iPhone.**

iPhones limit apps to 60 Hz unless the app opts in to ProMotion by setting `CADisableMinimumFrameDurationOnPhone` to `true` in `Info.plist`. Low Power Mode also limits every app to 60 Hz. The overlay detects both and rates FPS against 60, so 60 still shows green.

**FPS looks low in development.**

Debug builds run JavaScript much more slowly than release builds. Use the overlay in development to spot relative changes, and check a release build for real-world numbers.

## Using the hooks directly

To build your own UI, log the values or send them to your analytics, use the hooks and functions directly:

```tsx
import { useDiagnostics, useFps } from 'react-native-diagnostics';

function PerformanceBadge() {
  const { memoryUsage, cpuUsage } = useDiagnostics();
  const fps = useFps();

  // ...
}
```

The hooks and functions are described in the [API](#api) below.

## Attaching diagnostics to bug reports

`getDiagnosticsSnapshot()` returns every value plus device and app details in one plain object, ready for `JSON.stringify`:

```tsx
import { getDiagnosticsSnapshot } from 'react-native-diagnostics';

Sentry.setContext('diagnostics', getDiagnosticsSnapshot());
```

```json
{
  "timestamp": "2026-11-30T10:24:03.512Z",
  "device": { "platform": "ios", "model": "iPhone16,1", "manufacturer": "Apple", "osVersion": "26.1", "refreshRate": 120 },
  "app": { "version": "1.4.0", "buildNumber": "42", "bundleId": "com.example.app", "debug": false, "hermes": true, "reactNativeVersion": "0.86.2" },
  "diagnostics": { "batteryLevel": 0.57, "batteryState": "unplugged", "lowPowerMode": false, "memoryUsage": 184549376, "thermalState": "nominal", "cpuUsage": 23.4, "freeDiskStorage": 51539607552 },
  "frames": { "fps": 112.6, "refreshRate": 120, "maxFrameMs": 41.7, "droppedFrames": 8, "stalls": 0 },
  "startup": { "timeMs": 842, "prewarmed": false }
}
```

- `frames` is `null` unless something is monitoring frames at that moment: a mounted `DiagnosticsOverlay`, `useFps` or `useFrameStats`. Every value in it covers the last second only, so `droppedFrames` and `stalls` are not running totals (those are `droppedFrameCount` and `stallCount` in `useFrameStats`).
- `startup.timeMs` is `null` until `getStartupTime()` has measured it, for example by the overlay or `useStartupTime`. Taking a snapshot never records the startup time itself.
- `cpuUsage` is averaged since the previous snapshot (since process start for the first one).
- On iOS, sending free disk space off the device requires the `7D9E.1` reason in your app's privacy manifest (see [iOS privacy manifest](#ios-privacy-manifest)). To leave it out, pass `getDiagnosticsSnapshot({ metrics: { disk: false } })`.

## API

All functions are synchronous. Where a value can't be read, they return `-1` for numbers, `'unknown'` for strings or `false` for booleans instead of throwing.

### Components

#### `<DiagnosticsOverlay />`

| Prop                 | Type                                                           | Default       | Description                                                                                   |
| -------------------- | -------------------------------------------------------------- | ------------- | --------------------------------------------------------------------------------------------- |
| `enabled`            | `boolean`                                                      | `true`        | Shows the overlay. When `false`, nothing renders and all monitoring stops.                    |
| `position`           | `'top-left' \| 'top-right' \| 'bottom-left' \| 'bottom-right'` | `'top-right'` | Corner the overlay starts in.                                                                 |
| `initiallyCollapsed` | `boolean`                                                      | `false`       | Start as the small pill.                                                                      |
| `draggable`          | `boolean`                                                      | `true`        | Let the user drag the overlay.                                                                |
| `options`            | `Omit<UseDiagnosticsOptions, 'enabled'>`                       | –             | Polling options, as for `useDiagnostics`. Metrics turned off in `options.metrics` are hidden. |
| `insets`             | `{ top?: number; bottom?: number }`                            | status bar and home indicator | Space to keep clear, e.g. from `useSafeAreaInsets()` in react-native-safe-area-context. |
| `backgroundOpacity`  | `number`                                                       | `0.65`        | Background opacity, from `0` (see-through) to `1` (solid). Text always stays fully opaque.    |
| `style`              | `StyleProp<ViewStyle>`                                         | –             | Extra styles for the panel.                                                                   |

Notes:

- The overlay measures startup time when it first mounts (see `getStartupTime`). Mounted at the root, that is the time to first render. If you call `getStartupTime()` yourself at a later point, call it before the overlay mounts, because only the first call is recorded.
- It is drawn inside your React tree, so native modals (React Native's `Modal`, native-stack modals on iOS) appear above it.

### Hooks

#### `useDiagnostics(options?)`

Polls the native metrics on separate intervals and returns the latest values. Each value is `null` until its metric has been read once.

```tsx
const diagnostics = useDiagnostics({
  memoryIntervalMs: 2000,
  metrics: { disk: false },
});
```

Returns:

| Field             | Type                                                          |
| ----------------- | ------------------------------------------------------------- |
| `batteryLevel`    | `number \| null`                                              |
| `batteryState`    | `'charging' \| 'full' \| 'unplugged' \| 'unknown' \| null`    |
| `lowPowerMode`    | `boolean \| null`                                             |
| `memoryUsage`     | `number \| null`                                              |
| `thermalState`    | `'nominal' \| 'fair' \| 'serious' \| 'critical' \| 'unknown' \| null` |
| `cpuUsage`        | `number \| null`                                              |
| `freeDiskStorage` | `number \| null`                                              |

See the matching functions below for units.

Options:

| Option              | Type                                          | Default   | Description                                                     |
| ------------------- | --------------------------------------------- | --------- | --------------------------------------------------------------- |
| `enabled`           | `boolean`                                     | `true`    | Turns all polling on or off. Paused metrics keep their last value. |
| `metrics`           | `Partial<Record<DiagnosticsMetric, boolean>>` | all `true` | Turns individual metrics (`battery`, `memory`, `cpu`, `thermal`, `disk`) on or off. |
| `intervalMs`        | `number`                                      | –         | Poll every metric at this rate unless it has its own interval.  |
| `batteryIntervalMs` | `number`                                      | `30000`   | Battery level, state and low power mode.                        |
| `memoryIntervalMs`  | `number`                                      | `5000`    | Memory usage.                                                   |
| `cpuIntervalMs`     | `number`                                      | `2000`    | CPU usage.                                                      |
| `thermalIntervalMs` | `number`                                      | `30000`   | Thermal state.                                                  |
| `diskIntervalMs`    | `number`                                      | `60000`   | Free disk storage.                                              |

Intervals below 250 ms are raised to 250 ms.

#### `useFps(options?)`

```tsx
const fps = useFps({ enabled: true });
```

Returns the UI (native) frame rate as `number | null`. It updates about once per second and is `null` until the first reading. Native monitoring runs only while at least one mounted component uses the hook with `enabled: true`, and it is shared between them.

#### `useFrameStats(options?)`

```tsx
const { fps, refreshRate, maxFrameMs, droppedFrameCount, stallCount } =
  useFrameStats();
```

Detailed UI (native) frame statistics, updated about once per second. Shares the native monitor with `useFps`.

| Field               | Type             | Description                                                                         |
| ------------------- | ---------------- | ----------------------------------------------------------------------------------- |
| `fps`               | `number \| null` | UI frames per second over the last second.                                          |
| `refreshRate`       | `number \| null` | Frame rate the display ran at for your app, e.g. `60`, `90` or `120`.               |
| `maxFrameMs`        | `number \| null` | Longest gap between two UI frames in the last second, in ms.                        |
| `droppedFrameCount` | `number`         | Running total of display refreshes with no new frame from your app since the hook started. |
| `stallCount`        | `number`         | Running total of UI frame gaps of 100 ms or more since the hook started.            |

Fields ending in `Count` are running totals; the others cover the last second. The values are `null` until the first reading. `refreshRate` follows adaptive displays as they switch rates. On iOS it also reflects the ProMotion opt-in and Low Power Mode.

#### `useJsFps(options?)`

```tsx
const { fps, maxFrameMs, stallCount } = useJsFps();
```

Measures how smoothly the JS thread runs, in pure JS. Updates about once per second.

| Field        | Type             | Description                                                    |
| ------------ | ---------------- | -------------------------------------------------------------- |
| `fps`        | `number \| null` | JS frames per second over the last second.                     |
| `maxFrameMs` | `number \| null` | Longest gap between two JS frames in the last second, in ms.   |
| `stallCount` | `number`         | Gaps of 100 ms or more since the hook started.                 |

A low UI FPS with a normal JS FPS points to native rendering work. A low JS FPS points to blocking JavaScript.

#### `useStartupTime()`

Returns the startup time in ms (see `getStartupTime`) measured when the component first mounts, or `null` on the first render. Use it in your root component to measure time to first render.

### Functions

| Function                  | Returns                                                         | Notes                                                                                                                         |
| ------------------------- | --------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `getBatteryLevel()`       | `number`                                                        | `0.0` to `1.0`. `-1` on the iOS simulator.                                                                                    |
| `getBatteryState()`       | `'charging' \| 'full' \| 'unplugged' \| 'unknown'`              | On Android, plugged in but not charging (e.g. a charge limit) is reported as `'charging'`, as on iOS.                         |
| `isLowPowerModeEnabled()` | `boolean`                                                       | iOS Low Power Mode or Android Battery Saver.                                                                                  |
| `getMemoryUsage()`        | `number`                                                        | Bytes used by the app process. iOS: physical footprint (what Xcode shows). Android: total PSS.                                |
| `getCpuUsage()`           | `number`                                                        | Percent of one core, so it can exceed 100 on multi-core devices. Average since the previous call, or since process start on the first call. All callers share one averaging window; use `createCpuSampler()` for your own. |
| `createCpuSampler()`      | `() => number`                                                  | Returns a CPU reader with its own averaging window, so it doesn't shorten anyone else's readings. Same units as `getCpuUsage`. |
| `getThermalState()`       | `'nominal' \| 'fair' \| 'serious' \| 'critical' \| 'unknown'`   | `'unknown'` below Android 10 (API 29).                                                                                        |
| `getFreeDiskStorage()`    | `number`                                                        | Bytes available to the app. On iOS this includes purgeable space the system can free on demand.                               |
| `getStartupTime()`        | `number`                                                        | Ms from process start to the first call; later calls return the same value. If `wasPrewarmed()` is `true`, it includes time before the user opened the app. |
| `wasPrewarmed()`          | `boolean`                                                       | `true` when iOS launched the process ahead of time (pre-warming), so the startup time isn't a real launch time. Always `false` on Android. |
| `getDiagnosticsSnapshot(options?)` | `DiagnosticsSnapshot`                                  | Every value plus device and app details. See [Attaching diagnostics to bug reports](#attaching-diagnostics-to-bug-reports). `options.metrics` leaves out metrics, as in `useDiagnostics`. |

### Types

`BatteryState`, `ThermalState`, `Diagnostics`, `DiagnosticsMetric`, `UseDiagnosticsOptions`, `UseFpsOptions`, `FrameStats`, `UseFrameStatsOptions`, `JsFps`, `UseJsFpsOptions`, `CpuSampler`, `DiagnosticsSnapshot`, `DiagnosticsSnapshotOptions`, `DiagnosticsOverlayProps` and `DiagnosticsOverlayPosition` are exported for use in your own code.

## Upgrading from 0.1

Rebuild your app after upgrading, because the native code changed. The JS API is backwards compatible, but some values behave differently:

- **CPU on iOS** is now averaged since the previous read, as on Android, instead of an instant reading. The two platforms now report comparable numbers.
- **CPU readings no longer interfere with each other.** In 0.1 on Android, each call reset the window for every other caller.
- **FPS colours** are relative to the display's refresh rate. On a 60 Hz screen, green now starts at 54 fps instead of 55.

> **Don't ship 0.2 as an over-the-air update.** CodePush, EAS Update and similar tools only replace the JS bundle. The 0.2 JS calls native methods and events (`getProcessCpuTime`, `onFrameStats`) that a 0.1 build doesn't have. With 0.2.0, an app built with 0.1 crashes when it receives the update. Later versions keep the app running, but values such as CPU and UI FPS are missing, with no warning. Release 0.2 in a new store build, and only send OTA updates that use 0.2 to builds that already include it.

## Contributing

- [Development workflow](CONTRIBUTING.md#development-workflow)
- [Sending a pull request](CONTRIBUTING.md#sending-a-pull-request)
- [Code of conduct](CODE_OF_CONDUCT.md)

## License

MIT

---

Made with [create-react-native-library](https://github.com/callstack/react-native-builder-bob)
