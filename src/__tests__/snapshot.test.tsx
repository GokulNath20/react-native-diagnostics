import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, renderHook } from '@testing-library/react-native';
import { useFps } from '../fps';
import { getDiagnosticsSnapshot } from '../snapshot';
import { getStartupTime } from '../startup';

jest.mock('../NativeNativeDiagnostics');

const mock = jest.requireMock<
  typeof import('../__mocks__/NativeNativeDiagnostics')
>('../NativeNativeDiagnostics');
const native = mock.default;

beforeEach(() => {
  mock.resetNativeMock();
});

// startup.ts and snapshot.ts cache values at module level, so these tests run
// in order against one module registry (Jest gives each file its own).
describe('getDiagnosticsSnapshot', () => {
  it('collects every metric with device and app details', () => {
    const snapshot = getDiagnosticsSnapshot();

    expect(snapshot).toEqual({
      timestamp: expect.any(String),
      device: {
        platform: 'ios',
        model: 'iPhone16,1',
        manufacturer: 'Apple',
        osVersion: '26.1',
        refreshRate: 60,
      },
      app: {
        version: '1.4.0',
        buildNumber: '42',
        bundleId: 'com.example.app',
        debug: true,
        hermes: expect.any(Boolean),
        reactNativeVersion: expect.stringMatching(/^\d+\.\d+\.\d+/),
      },
      diagnostics: {
        batteryLevel: mock.DEFAULTS.batteryLevel,
        batteryState: mock.DEFAULTS.batteryState,
        lowPowerMode: mock.DEFAULTS.lowPowerMode,
        memoryUsage: mock.DEFAULTS.memoryUsage,
        thermalState: mock.DEFAULTS.thermalState,
        cpuUsage: mock.DEFAULTS.cpuUsage,
        freeDiskStorage: mock.DEFAULTS.freeDiskStorage,
      },
      frames: null,
      startup: { timeMs: null, prewarmed: false },
    });
    expect(new Date(snapshot.timestamp).toISOString()).toBe(snapshot.timestamp);
  });

  it('is JSON-serializable without losing anything', () => {
    const snapshot = getDiagnosticsSnapshot();

    expect(JSON.parse(JSON.stringify(snapshot))).toEqual(snapshot);
  });

  it('leaves out metrics that are turned off, without reading them', () => {
    const snapshot = getDiagnosticsSnapshot({
      metrics: { disk: false, battery: false },
    });

    expect(snapshot.diagnostics.freeDiskStorage).toBeNull();
    expect(snapshot.diagnostics.batteryLevel).toBeNull();
    expect(snapshot.diagnostics.lowPowerMode).toBeNull();
    expect(native.getFreeDiskStorage).not.toHaveBeenCalled();
    expect(native.getBatteryLevel).not.toHaveBeenCalled();
    expect(snapshot.diagnostics.memoryUsage).toBe(mock.DEFAULTS.memoryUsage);
  });

  it('reuses device info instead of asking native again', () => {
    getDiagnosticsSnapshot();
    getDiagnosticsSnapshot();

    expect(native.getDeviceInfo).not.toHaveBeenCalled();
  });

  it.failing('is not affected by edits to an earlier snapshot', () => {
    const first = getDiagnosticsSnapshot();
    const { bundleId } = first.app;
    first.app.bundleId = '[redacted]';
    const second = getDiagnosticsSnapshot().app.bundleId;
    first.app.bundleId = bundleId; // the cache is shared by the tests below

    expect(second).toBe(bundleId);
  });

  it('includes the latest UI frames while something is monitoring them', async () => {
    const { unmount } = await renderHook(() => useFps());
    await act(() =>
      mock.emitFrameStats({ fps: 58, refreshRate: 120, droppedFrames: 3 })
    );

    expect(getDiagnosticsSnapshot().frames).toEqual({
      fps: 58,
      refreshRate: 120,
      maxFrameMs: 16.7,
      droppedFrames: 3,
      stalls: 0,
    });

    await unmount();
    expect(getDiagnosticsSnapshot().frames).toBeNull();
  });

  it('reports startup time only once it has been measured', () => {
    // Taking a snapshot must not record "now" as the startup time.
    expect(getDiagnosticsSnapshot().startup.timeMs).toBeNull();
    expect(getDiagnosticsSnapshot().startup.timeMs).toBeNull();

    getStartupTime();

    expect(getDiagnosticsSnapshot().startup.timeMs).toBe(
      mock.DEFAULTS.processUptime
    );
  });
});
