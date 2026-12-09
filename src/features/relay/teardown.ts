type Owned = { dispose(): void; clear?(): void };

/** Owns a session's stores: `clear` runs in registration order and `dispose`
 * in reverse, so a store is disposed before what it was built from. Like
 * `DisposableStack`, which macOS 12 WebKit lacks: every callback runs and the
 * first error is rethrown after the rest. */
export function createTeardown() {
  const owned: Owned[] = [];
  const run = (steps: (() => void)[]) => {
    let failed = false;
    let error: unknown;
    for (const step of steps) {
      try {
        step();
      } catch (caught) {
        if (!failed) error = caught;
        failed = true;
      }
    }
    if (failed) throw error;
  };
  return {
    /** Registers `value` for `clear` (when it has one) and `dispose`. */
    own<T extends Owned>(value: T): T {
      owned.push(value);
      return value;
    },
    clear() {
      run(
        owned.flatMap((value) => (value.clear ? [() => value.clear?.()] : [])),
      );
    },
    dispose() {
      run(
        owned
          .splice(0)
          .reverse()
          .map((value) => () => value.dispose()),
      );
    },
  };
}
