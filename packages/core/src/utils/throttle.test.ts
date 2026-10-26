import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { throttle } from "./throttle";

/**
 * `throttle` treats "never ran" as `lastTime = 0`, so the first call only runs
 * immediately once the clock is past the interval. Push the fake clock forward
 * first so the tests do not depend on the epoch it starts at.
 */
const INTERVAL = 1000;

describe("throttle", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.advanceTimersByTime(INTERVAL * 10);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("runs the first call immediately and the last one on the trailing edge", () => {
    const calls: number[] = [];
    const fn = throttle((n: number) => calls.push(n), INTERVAL);

    fn(1);
    fn(2);
    fn(3);
    expect(calls).toEqual([1]);

    vi.advanceTimersByTime(INTERVAL);
    expect(calls).toEqual([1, 3]);
  });

  it("flush runs the pending trailing call immediately", () => {
    const calls: number[] = [];
    const fn = throttle((n: number) => calls.push(n), 5000);

    fn(1);
    fn(2); // queued: the window opened by fn(1) is still running
    fn.flush();
    expect(calls).toEqual([1, 2]);

    // The trailing timer is gone, so the queued call is not delivered twice.
    vi.advanceTimersByTime(10_000);
    expect(calls).toEqual([1, 2]);
  });

  it("flush is a no-op when nothing is pending", () => {
    const calls: number[] = [];
    const fn = throttle((n: number) => calls.push(n), INTERVAL);

    fn.flush();
    expect(calls).toEqual([]);

    fn(1);
    vi.advanceTimersByTime(INTERVAL);
    expect(calls).toEqual([1]);

    fn.flush();
    expect(calls).toEqual([1]);
  });

  it("cancel drops the pending call", () => {
    const calls: number[] = [];
    const fn = throttle((n: number) => calls.push(n), INTERVAL);

    fn(1);
    fn(2);
    fn.cancel();
    vi.advanceTimersByTime(5000);
    expect(calls).toEqual([1]);
  });

  it("reopens the window after a flush", () => {
    const calls: number[] = [];
    const fn = throttle((n: number) => calls.push(n), INTERVAL);

    fn(1);
    fn(2);
    fn.flush();
    expect(calls).toEqual([1, 2]);

    // Still inside the interval that the flush restarted, so this is queued.
    fn(3);
    expect(calls).toEqual([1, 2]);
    vi.advanceTimersByTime(INTERVAL);
    expect(calls).toEqual([1, 2, 3]);
  });
});
