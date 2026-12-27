import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from '@jest/globals';
import { createCpuSampler } from '../cpu';

jest.mock('../NativeNativeDiagnostics');

const mock = jest.requireMock<
  typeof import('../__mocks__/NativeNativeDiagnostics')
>('../NativeNativeDiagnostics');
const native = mock.default;

beforeEach(() => {
  mock.resetNativeMock();
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

describe('createCpuSampler', () => {
  it('averages since process start on the first read', () => {
    native.getProcessCpuTime.mockReturnValue(500);
    native.getProcessUptime.mockReturnValue(2_000);

    expect(createCpuSampler()()).toBe(25);
  });

  it('averages since its own previous read afterwards', () => {
    const read = createCpuSampler();
    native.getProcessCpuTime.mockReturnValue(1_000);
    read();

    jest.advanceTimersByTime(1_000);
    native.getProcessCpuTime.mockReturnValue(2_500);

    // 1500 ms of CPU in 1000 ms: one and a half cores busy.
    expect(read()).toBeCloseTo(150);
  });

  it('keeps samplers independent of each other', () => {
    const a = createCpuSampler();
    const b = createCpuSampler();
    native.getProcessCpuTime.mockReturnValue(0);
    a();
    b();

    jest.advanceTimersByTime(500);
    native.getProcessCpuTime.mockReturnValue(100);
    b();

    jest.advanceTimersByTime(500);
    native.getProcessCpuTime.mockReturnValue(400);

    expect(a()).toBeCloseTo(40);
    expect(b()).toBeCloseTo(60);
  });

  it('returns the previous value when read twice in the same millisecond', () => {
    const read = createCpuSampler();
    const first = read();
    native.getProcessCpuTime.mockReturnValue(999_999);

    expect(read()).toBe(first);
  });

  // On a device performance.now() has fractions of a millisecond.
  it.failing(
    'returns the previous value a fraction of a millisecond later',
    () => {
      const now = jest.spyOn(performance, 'now').mockReturnValue(5_000);
      try {
        const read = createCpuSampler();
        const first = read();
        native.getProcessCpuTime.mockReturnValue(
          mock.DEFAULTS.processCpuTime + 1
        );
        now.mockReturnValue(5_000.2);

        expect(read()).toBe(first);
      } finally {
        now.mockRestore();
      }
    }
  );

  it('returns -1 when native CPU time is unknown', () => {
    native.getProcessCpuTime.mockReturnValue(-1);

    expect(createCpuSampler()()).toBe(-1);
  });

  it('returns -1 when process uptime is unknown on the first read', () => {
    native.getProcessUptime.mockReturnValue(-1);

    expect(createCpuSampler()()).toBe(-1);
  });
});
