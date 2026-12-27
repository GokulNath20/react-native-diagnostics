import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { StyleSheet, Text } from 'react-native';
import { DiagnosticsOverlay } from '../DiagnosticsOverlay';

jest.mock('../NativeNativeDiagnostics');

const mock = jest.requireMock<
  typeof import('../__mocks__/NativeNativeDiagnostics')
>('../NativeNativeDiagnostics');
const native = mock.default;

beforeEach(() => {
  mock.resetNativeMock();
});

function panelBackground() {
  const style = StyleSheet.flatten(
    screen.getByTestId('diagnostics-overlay').props.style
  );
  return style.backgroundColor;
}

function textColor(text: string) {
  return StyleSheet.flatten(screen.getByText(text).props.style).color;
}

function panelProps() {
  return screen.getByTestId('diagnostics-overlay').props;
}

function statusDotColor() {
  const dot = screen.getByTestId('diagnostics-overlay-header').children[0];
  if (!dot || typeof dot === 'string') {
    throw new Error('No status dot');
  }
  return StyleSheet.flatten(dot.props.style).backgroundColor;
}

async function layoutPanel(width: number, height: number) {
  await act(() =>
    panelProps().onLayout({ nativeEvent: { layout: { width, height } } })
  );
}

let nextFps = 30;

/** Re-renders with a new reading, so the animated position reaches the props. */
async function panelPosition() {
  await act(() => mock.emitFps(++nextFps));
  return StyleSheet.flatten(panelProps().style).transform;
}

let lastTouch = { x: 600, y: 100 };

/** A one-finger touch event in the shape PanResponder reads. */
function touchAt(x: number, y: number, time: number) {
  const previous = lastTouch;
  lastTouch = { x, y };
  return {
    nativeEvent: { touches: [{}], changedTouches: [], pageX: x, pageY: y },
    touchHistory: {
      touchBank: [
        {
          touchActive: true,
          startPageX: 600,
          startPageY: 100,
          startTimeStamp: 0,
          currentPageX: x,
          currentPageY: y,
          currentTimeStamp: time,
          previousPageX: previous.x,
          previousPageY: previous.y,
          previousTimeStamp: time - 1,
        },
      ],
      numberActiveTouches: 1,
      indexOfSingleActiveTouch: 0,
      mostRecentTimeStamp: time,
    },
  };
}

describe('DiagnosticsOverlay', () => {
  it('renders nothing and reads nothing when disabled', async () => {
    await render(<DiagnosticsOverlay enabled={false} />);

    expect(screen.queryByText('DIAGNOSTICS')).toBeNull();
    for (const fn of Object.values(native)) {
      expect(fn).not.toHaveBeenCalled();
    }
  });

  it('shows every metric, formatted', async () => {
    await render(<DiagnosticsOverlay />);

    expect(screen.getByText('DIAGNOSTICS')).toBeTruthy();
    expect(screen.getByText('12.5%')).toBeTruthy(); // CPU
    expect(screen.getByText('143 MB')).toBeTruthy(); // 150,000,000 bytes
    expect(screen.getByText('7.5 GB')).toBeTruthy(); // free disk
    expect(screen.getByText('50% ⚡')).toBeTruthy(); // charging
    expect(screen.getByText('nominal')).toBeTruthy();
    expect(screen.getByText('off')).toBeTruthy(); // low power
    expect(screen.getByText('1.23 s')).toBeTruthy(); // startup
  });

  it('starts native FPS monitoring and shows live readings', async () => {
    await render(<DiagnosticsOverlay />);
    expect(native.startFpsMonitoring).toHaveBeenCalledTimes(1);

    await act(() => mock.emitFps(47.4));

    expect(screen.getByText('47')).toBeTruthy();
  });

  it('rates UI FPS against the display refresh rate', async () => {
    await render(<DiagnosticsOverlay />);

    await act(() => mock.emitFrameStats({ fps: 60, refreshRate: 60 }));
    expect(textColor('60')).toBe('#34D399'); // good

    // The same 60 fps is janky on a 120 Hz display.
    await act(() => mock.emitFrameStats({ fps: 60, refreshRate: 120 }));
    expect(textColor('60')).toBe('#F87171'); // bad
  });

  it('shows the longest UI frame and counts UI stalls', async () => {
    await render(<DiagnosticsOverlay />);

    await act(() => mock.emitFrameStats({ maxFrameMs: 212.4, stalls: 2 }));
    await act(() => mock.emitFrameStats({ maxFrameMs: 18, stalls: 1 }));

    expect(screen.getByText('UI frame')).toBeTruthy();
    expect(screen.getByText('18 ms')).toBeTruthy();
    expect(screen.getByText('3')).toBeTruthy(); // UI stalls, cumulative
  });

  it('shows "n/a" for a missing battery instead of a negative percentage', async () => {
    native.getBatteryLevel.mockReturnValue(-1);
    native.getBatteryState.mockReturnValue('unknown');

    await render(<DiagnosticsOverlay />);

    expect(screen.getByText('n/a')).toBeTruthy();
  });

  it('hides metrics that are turned off', async () => {
    await render(
      <DiagnosticsOverlay
        options={{ metrics: { disk: false, battery: false } }}
      />
    );

    expect(screen.queryByText('Disk free')).toBeNull();
    expect(screen.queryByText('Battery')).toBeNull();
    expect(screen.queryByText('Low power')).toBeNull();
    expect(screen.getByText('CPU')).toBeTruthy();
    expect(native.getFreeDiskStorage).not.toHaveBeenCalled();
  });

  it('collapses to a pill and expands again', async () => {
    await render(<DiagnosticsOverlay />);

    await fireEvent.press(screen.getByTestId('diagnostics-overlay-header'));
    expect(screen.queryByText('DIAGNOSTICS')).toBeNull();
    expect(screen.getByTestId('diagnostics-overlay-pill')).toBeTruthy();
    expect(screen.getByText('143 MB')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('diagnostics-overlay-pill'));
    expect(screen.getByText('DIAGNOSTICS')).toBeTruthy();
  });

  it('has a see-through background by default', async () => {
    await render(<DiagnosticsOverlay />);

    expect(panelBackground()).toBe('rgba(12, 16, 24, 0.65)');
  });

  it.each([
    [0.3, 'rgba(12, 16, 24, 0.3)'],
    [1, 'rgba(12, 16, 24, 1)'],
    [5, 'rgba(12, 16, 24, 1)'],
    [-1, 'rgba(12, 16, 24, 0)'],
    [NaN, 'rgba(12, 16, 24, 0.65)'],
  ])('uses backgroundOpacity %p as %p', async (opacity, color) => {
    await render(<DiagnosticsOverlay backgroundOpacity={opacity} />);

    expect(panelBackground()).toBe(color);
  });

  it('can start collapsed', async () => {
    await render(<DiagnosticsOverlay initiallyCollapsed />);

    expect(screen.getByTestId('diagnostics-overlay-pill')).toBeTruthy();
  });

  it.failing('keeps the app on screen when a native read throws', async () => {
    native.getFreeDiskStorage.mockImplementation(() => {
      throw new Error('native read failed');
    });

    await render(
      <>
        <Text>Host app</Text>
        <DiagnosticsOverlay />
      </>
    );

    expect(screen.getByText('Host app')).toBeTruthy();
  });

  it.failing(
    'leaves a metric that was turned off out of the status dot',
    async () => {
      // 1111 ms of CPU in 1234 ms of uptime: 90%, rated bad.
      native.getProcessCpuTime.mockReturnValue(1_111);
      const { rerender } = await render(<DiagnosticsOverlay />);
      expect(statusDotColor()).toBe('#F87171');

      await rerender(
        <DiagnosticsOverlay options={{ metrics: { cpu: false } }} />
      );

      expect(screen.queryByText('CPU')).toBeNull();
      expect(statusDotColor()).toBe('#34D399');
    }
  );

  it.failing(
    'stays under the finger when it resizes during a drag',
    async () => {
      await render(<DiagnosticsOverlay initiallyCollapsed />);
      await layoutPanel(150, 30);

      await act(() => panelProps().onResponderGrant(touchAt(600, 100, 1)));
      await act(() => panelProps().onResponderMove(touchAt(500, 200, 2)));
      const held = await panelPosition();
      // The pill got wider, e.g. from "99.9 MB" to "100.4 MB".
      await layoutPanel(158, 30);

      expect(await panelPosition()).toEqual(held);
    }
  );

  it('stops native monitoring when turned off', async () => {
    const { rerender } = await render(<DiagnosticsOverlay />);

    await rerender(<DiagnosticsOverlay enabled={false} />);

    expect(native.stopFpsMonitoring).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('DIAGNOSTICS')).toBeNull();
  });
});
