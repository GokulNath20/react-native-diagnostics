import { expect, it, jest } from '@jest/globals';
import { render, screen } from '@testing-library/react-native';
import { createElement } from 'react';

// No jest.mock here: Jest has no native module, just like an app that was
// not rebuilt, runs in Expo Go or has a unit test of its own.
it('can be imported when the native module is not linked', () => {
  expect(() => require('../index')).not.toThrow();
});

it('reports unknown values and warns once how to link it', () => {
  const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
  try {
    const api = require('../index') as typeof import('../index');
    expect(warn).not.toHaveBeenCalled(); // importing alone stays quiet

    expect(api.getBatteryLevel()).toBe(-1);
    expect(api.getBatteryState()).toBe('unknown');
    expect(api.isLowPowerModeEnabled()).toBe(false);
    expect(api.getMemoryUsage()).toBe(-1);
    expect(api.getThermalState()).toBe('unknown');
    expect(api.getCpuUsage()).toBe(-1);
    expect(api.getFreeDiskStorage()).toBe(-1);
    expect(api.getStartupTime()).toBe(-1);
    expect(api.wasPrewarmed()).toBe(false);
    const snapshot = api.getDiagnosticsSnapshot();
    expect(snapshot.device).toMatchObject({
      model: 'unknown',
      refreshRate: -1,
    });
    expect(snapshot.app.bundleId).toBe('unknown');

    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('pod install'));
  } finally {
    warn.mockRestore();
  }
});

it('renders the overlay and stops it again without the native module', async () => {
  const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
  try {
    const { DiagnosticsOverlay } =
      require('../index') as typeof import('../index');
    const { unmount } = await render(createElement(DiagnosticsOverlay));

    expect(screen.getByText('DIAGNOSTICS')).toBeTruthy();
    await unmount();
  } finally {
    warn.mockRestore();
  }
});
