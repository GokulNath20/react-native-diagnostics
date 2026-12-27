import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from '@jest/globals';

// How the native module is looked up on import. Each test loads the library
// afresh, because the lookup runs once per module registry.
type Api = typeof import('../index');
type ReactNative = typeof import('react-native');

const globals = globalThis as { __turboModuleProxy?: unknown };
const originalProxy = globals.__turboModuleProxy;
let warn: ReturnType<typeof jest.spyOn>;

beforeEach(() => {
  jest.resetModules();
  warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  globals.__turboModuleProxy = originalProxy;
  jest.restoreAllMocks();
});

/** Stubs getEnforcing for this library only, as an app's Jest setup would. */
function stubModule(module: object) {
  const { TurboModuleRegistry } = require('react-native') as ReactNative;
  const original = TurboModuleRegistry.getEnforcing;
  jest
    .spyOn(TurboModuleRegistry, 'getEnforcing')
    .mockImplementation((name) =>
      name === 'NativeDiagnostics' ? (module as never) : original(name)
    );
}

describe('native module lookup', () => {
  it('uses a module that an app stubs through getEnforcing', () => {
    stubModule({ getMemoryUsage: () => 5 });
    const api = require('../index') as Api;

    expect(api.getMemoryUsage()).toBe(5);
    expect(warn).not.toHaveBeenCalled();
  });

  it('survives a lookup that throws, with one warning on first use', () => {
    const proxy = jest.fn((name: string) => {
      if (name === 'NativeDiagnostics') {
        throw new Error('init failed');
      }
      return null;
    });
    globals.__turboModuleProxy = proxy;
    const api = require('../index') as Api;
    expect(proxy).toHaveBeenCalledWith('NativeDiagnostics');
    expect(warn).not.toHaveBeenCalled();

    expect(api.getMemoryUsage()).toBe(-1);
    expect(api.getThermalState()).toBe('unknown');
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('tries again after a first read that failed', () => {
    const failOnce = <T>(value: T) =>
      jest
        .fn(() => value)
        .mockImplementationOnce(() => {
          throw new Error('native read failed');
        });
    const deviceInfo = {
      model: 'Pixel 8',
      manufacturer: 'Google',
      osVersion: '16',
      appVersion: '1.4.0',
      buildNumber: '42',
      bundleId: 'com.example.app',
    };
    stubModule({
      getDeviceInfo: failOnce(deviceInfo),
      getProcessUptime: failOnce(1234),
      wasPrewarmed: failOnce(true),
    });
    const api = require('../index') as Api;
    const metrics = { cpu: false }; // CPU reads the uptime too

    expect(api.getStartupTime()).toBe(-1);
    expect(api.wasPrewarmed()).toBe(false);
    const first = api.getDiagnosticsSnapshot({ metrics });
    expect(first.device.model).toBe('unknown');
    expect(first.startup.timeMs).toBeNull();

    expect(api.getStartupTime()).toBe(1234);
    expect(api.wasPrewarmed()).toBe(true);
    const second = api.getDiagnosticsSnapshot({ metrics });
    expect(second.device.model).toBe('Pixel 8');
    expect(second.app.bundleId).toBe('com.example.app');
    expect(second.startup.timeMs).toBe(1234);
  });
});
