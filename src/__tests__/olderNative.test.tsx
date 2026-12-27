import { expect, it, jest } from '@jest/globals';
import { render, screen } from '@testing-library/react-native';
import { DiagnosticsOverlay, getCpuUsage } from '../index';

// A native build from before 0.2 that received newer JavaScript over the air:
// the module is there, but without methods such as getProcessCpuTime and
// events such as onFrameStats.
jest.mock('../NativeNativeDiagnostics', () => ({
  __esModule: true,
  default: { getMemoryUsage: () => 150_000_000 },
}));

it('keeps the overlay running when newer native methods are missing', async () => {
  const { unmount } = await render(<DiagnosticsOverlay />);

  expect(screen.getByText('143 MB')).toBeTruthy();
  expect(getCpuUsage()).toBe(-1);
  await unmount();
});
