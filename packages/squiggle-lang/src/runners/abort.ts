// Run cancellation (fermi fork addition; see FERMI-CHANGES.md).
//
// A run can be given an AbortSignal. When the signal aborts, the run rejects with a
// RunAbortedError (name "AbortError", like the DOM's AbortError) instead of producing an
// output, and nothing is cached for it. Worker-based runners also terminate the worker
// that was busy, so the abandoned computation stops using CPU.

export class RunAbortedError extends Error {
  constructor(message = "Squiggle run aborted") {
    super(message);
    this.name = "AbortError";
  }
}

/** True for RunAbortedError and for any other error named "AbortError" (e.g. a DOMException). */
export function isAbortError(e: unknown): boolean {
  return (
    e instanceof RunAbortedError ||
    (typeof e === "object" &&
      e !== null &&
      (e as { name?: unknown }).name === "AbortError")
  );
}

export function throwIfAborted(signal: AbortSignal | undefined): void {
  if (signal?.aborted) {
    throw new RunAbortedError();
  }
}

/**
 * Resolves or rejects like `promise`, but rejects with RunAbortedError as soon as
 * `signal` aborts. `onAbort` runs once, on abort, before the rejection (e.g. to terminate
 * a worker). Without a signal this returns `promise` unchanged.
 */
export function withAbort<T>(
  promise: Promise<T>,
  signal: AbortSignal | undefined,
  onAbort?: () => void
): Promise<T> {
  if (!signal) {
    return promise;
  }
  if (signal.aborted) {
    onAbort?.();
    return Promise.reject(new RunAbortedError());
  }
  return new Promise<T>((resolve, reject) => {
    const abort = () => {
      onAbort?.();
      reject(new RunAbortedError());
    };
    signal.addEventListener("abort", abort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener("abort", abort);
        resolve(value);
      },
      (error) => {
        signal.removeEventListener("abort", abort);
        reject(error);
      }
    );
  });
}
