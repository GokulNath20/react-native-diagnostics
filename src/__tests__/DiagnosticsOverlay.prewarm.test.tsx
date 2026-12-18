import { expect, it, jest } from '@jest/globals';
import { render, screen } from '@testing-library/react-native';
import { DiagnosticsOverlay } from '../DiagnosticsOverlay';

jest.mock('../NativeNativeDiagnostics');

const mock = jest.requireMock<
  typeof import('../__mocks__/NativeNativeDiagnostics')
>('../NativeNativeDiagnostics');

// In its own file because startup.ts caches the pre-warm flag for the life
// of the module registry.
it('shows "prewarmed" instead of a misleading startup time', async () => {
  mock.default.wasPrewarmed.mockReturnValue(true);

  await render(<DiagnosticsOverlay />);

  expect(screen.getByText('prewarmed')).toBeTruthy();
  expect(screen.queryByText('1.23 s')).toBeNull();
});
