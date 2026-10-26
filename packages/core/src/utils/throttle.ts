/**
 * Throttle utility — limits function execution to at most once per `interval` ms.
 * Supports emitLast option to ensure the final call is always executed with the latest args.
 */

/** The throttled function plus the escape hatches a caller needs. */
export type Throttled<T extends (...args: never[]) => unknown> = ((
  ...args: Parameters<T>
) => void) & {
  /**
   * Run the pending trailing call right now, if there is one. Needed when the
   * window in which the timer could fire is about to close: a backgrounded app
   * stops running timers, so anything still queued would be lost.
   */
  flush: () => void;
  /** Drop the pending trailing call without running it. */
  cancel: () => void;
};

// biome-ignore lint: generic function signature needs any for flexibility
export function throttle<T extends (...args: any[]) => any>(
  fn: T,
  interval: number,
  options?: { emitLast?: boolean },
): Throttled<T> {
  let lastTime = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let lastArgs: Parameters<T> | null = null;
  const emitLast = options?.emitLast ?? true;

  const runPending = () => {
    if (!lastArgs) return;
    const argsToUse = lastArgs;
    lastArgs = null;
    lastTime = Date.now();
    fn(...argsToUse);
  };

  const throttled = (...args: Parameters<T>) => {
    const now = Date.now();
    const remaining = interval - (now - lastTime);

    // Always save the latest args
    lastArgs = args;

    if (remaining <= 0) {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      lastTime = now;
      lastArgs = null;
      fn(...args);
    } else if (emitLast && !timer) {
      timer = setTimeout(() => {
        timer = null;
        runPending();
      }, remaining);
    }
  };

  throttled.flush = () => {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    runPending();
  };

  throttled.cancel = () => {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    lastArgs = null;
  };

  return throttled as Throttled<T>;
}
