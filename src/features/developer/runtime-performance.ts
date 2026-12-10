/** One on-demand page capture. Only numeric aggregates survive a callback. */
type Total = { count: number; totalMs: number; maxMs: number };
const total = (): Total => ({ count: 0, totalMs: 0, maxMs: 0 });
const add = (entry: Total, value: number) => {
  entry.count++;
  entry.totalMs += value;
  entry.maxMs = Math.max(entry.maxMs, value);
};
const lagThresholdMs = 50;
/** Read names kept per capture for the by-request breakdown, and how many it shows. */
const requestLimit = 1024;
const requestTop = 10;
type RequestRead = Total & {
  codeUnits: number;
  failed: number;
  background: number;
  relay: number;
  name: string;
  /** Waiting in the session's reader before the send. */
  queued: { totalMs: number; maxMs: number };
  /** From the send to the response headers; the rest of `totalMs` is body
   * and verify. Reads that failed before an answer are not counted. */
  answered: Total;
};
const workStages = ["fold", "verify.read", "verify.restore"] as const;
type WorkStage = (typeof workStages)[number];

export function createRuntimePerformance() {
  let sessionId: string | undefined;
  let active: ReturnType<typeof counters> | undefined;
  const counters = () => ({
    work: Object.fromEntries(
      workStages.map((stage) => [stage, { ...total(), items: 0 }]),
    ) as Record<WorkStage, Total & { items: number }>,
    reads: { ...total(), codeUnits: 0, failed: 0, background: 0 },
    mcpReplies: { ...total(), codeUnits: 0, failed: 0 },
    rosterCache: { aborted: 0, disabled: 0 },
    // Keyed by relay and read name: an endpoint label or a filter shape.
    requests: new Map<string, RequestRead>(),
    relays: new Map<string, number>(),
    untracked: 0,
  });
  return {
    work(stage: string, ms: number, count: number) {
      if (!active || !workStages.includes(stage as WorkStage)) return;
      const entry = active.work[stage as WorkStage];
      add(entry, ms);
      entry.items += count;
    },
    read(input: {
      ms: number;
      bytes: number;
      ok: boolean;
      priority: string;
      session?: string;
      name?: string | undefined;
      queuedMs?: number | undefined;
      answerMs?: number | undefined;
    }) {
      if (!active) return;
      add(active.reads, input.ms);
      active.reads.codeUnits += input.bytes;
      if (!input.ok) active.reads.failed++;
      if (input.priority === "background") active.reads.background++;
      const name = input.name ?? "read";
      const session = input.session ?? "";
      let relay = active.relays.get(session);
      if (relay === undefined) {
        relay = active.relays.size;
        active.relays.set(session, relay);
      }
      const key = `${relay} ${name}`;
      let entry = active.requests.get(key);
      if (!entry) {
        if (active.requests.size >= requestLimit) {
          active.untracked++;
          return;
        }
        entry = {
          name,
          relay,
          ...total(),
          codeUnits: 0,
          failed: 0,
          background: 0,
          queued: { totalMs: 0, maxMs: 0 },
          answered: total(),
        };
        active.requests.set(key, entry);
      }
      add(entry, input.ms);
      entry.codeUnits += input.bytes;
      if (!input.ok) entry.failed++;
      if (input.priority === "background") entry.background++;
      if (input.queuedMs !== undefined) {
        entry.queued.totalMs += input.queuedMs;
        entry.queued.maxMs = Math.max(entry.queued.maxMs, input.queuedMs);
      }
      if (input.answerMs !== undefined) add(entry.answered, input.answerMs);
    },
    rosterCache(outcome: "aborted" | "disabled") {
      if (active) active.rosterCache[outcome]++;
    },
    /** Same serialization as the transport, with no second payload traversal. */
    serializeMcpReply(value: unknown) {
      const current = active;
      if (!current) return JSON.stringify(value);
      const start = performance.now();
      let encoded: string | undefined;
      try {
        encoded = JSON.stringify(value);
        return encoded;
      } finally {
        add(current.mcpReplies, performance.now() - start);
        if (encoded === undefined) current.mcpReplies.failed++;
        else current.mcpReplies.codeUnits += encoded.length;
      }
    },
    capture(
      durationMs: number,
      subscribe: (changed: () => void) => () => void,
      signals: readonly AbortSignal[] = [],
    ) {
      if (
        !Number.isInteger(durationMs) ||
        durationMs < 1000 ||
        durationMs > 10000
      )
        throw new Error("duration_ms must be an integer from 1000 to 10000.");
      if (active) throw new Error("A performance snapshot is already running.");
      for (const signal of signals) signal.throwIfAborted();
      if (typeof document === "undefined")
        throw new Error("Performance snapshots require the Buzz app page.");
      sessionId ??= crypto.randomUUID();
      const current = counters();
      active = current;
      const start = performance.now();
      const startedAt = new Date().toISOString();
      const lag = total();
      const longTasks = total();
      let updates = 0;
      let visibleMs = 0;
      let visibilityAt = start;
      let hidden = document.hidden;
      let expected = start + 100;
      let samples = 0;
      const supported =
        typeof PerformanceObserver !== "undefined" &&
        PerformanceObserver.supportedEntryTypes.includes("longtask");
      return new Promise<object>((resolve, reject) => {
        const cleanups: (() => void)[] = [];
        const visibility = () => {
          const at = performance.now();
          if (!hidden) visibleMs += at - visibilityAt;
          visibilityAt = at;
          hidden = document.hidden;
          expected = at + 100;
        };
        const sampleLag = (at: number) => {
          if (hidden) return;
          samples++;
          const delay = at - expected;
          if (delay >= lagThresholdMs) add(lag, delay);
        };
        const finish = (failure?: { reason: unknown }) => {
          if (active !== current) return;
          const end = performance.now();
          // The deadline can run before an interval delayed by the same stall.
          if (!failure && end - expected >= lagThresholdMs) sampleLag(end);
          active = undefined;
          for (const cleanup of cleanups.reverse()) cleanup();
          if (!hidden) visibleMs += end - visibilityAt;
          if (failure) return reject(failure.reason);
          const { requests, relays, untracked, ...totals } = current;
          resolve({
            version: 1,
            sessionId,
            startedAt,
            requestedMs: durationMs,
            elapsedMs: end - start,
            visibility: {
              visibleMs,
              hiddenMs: end - start - visibleMs,
              end: document.visibilityState,
            },
            mainThread: {
              timerLag: {
                ...lag,
                intervalMs: 100,
                samples,
                thresholdMs: lagThresholdMs,
              },
              longTasks: {
                supported,
                ...(supported
                  ? longTasks
                  : { reason: "Engine does not expose longtask entries." }),
              },
            },
            agentUpdates: updates,
            ...totals,
            reads: {
              ...totals.reads,
              // The read names with the most time, queued or sent. Relays are
              // numbered in order of first read, so no address leaves the page.
              byRequest: {
                distinct: requests.size,
                untracked,
                top: [...requests.values()]
                  .sort(
                    (a, b) =>
                      b.totalMs +
                      b.queued.totalMs -
                      a.totalMs -
                      a.queued.totalMs,
                  )
                  .slice(0, requestTop),
              },
            },
            unsupported: [
              "process CPU",
              "heap bytes",
              "layout time",
              "style time",
              "all JavaScript time",
              "JSON outside plugin MCP replies",
              "subscriber count",
            ],
          });
        };
        try {
          cleanups.push(
            subscribe(() => {
              updates++;
            }),
          );
          document.addEventListener("visibilitychange", visibility);
          cleanups.push(() =>
            document.removeEventListener("visibilitychange", visibility),
          );
          const timer = setInterval(() => {
            const at = performance.now();
            sampleLag(at);
            expected = at + 100;
          }, 100);
          cleanups.push(() => clearInterval(timer));
          if (supported) {
            const observer = new PerformanceObserver((list) => {
              for (const entry of list.getEntries()) {
                if (entry.startTime >= start) add(longTasks, entry.duration);
              }
            });
            observer.observe({ type: "longtask" });
            cleanups.push(() => observer.disconnect());
          }
          for (const signal of signals) {
            const cancel = () => finish({ reason: signal.reason });
            signal.addEventListener("abort", cancel, { once: true });
            cleanups.push(() => signal.removeEventListener("abort", cancel));
          }
          for (const signal of signals) signal.throwIfAborted();
          const deadline = setTimeout(() => finish(), durationMs);
          cleanups.push(() => clearTimeout(deadline));
        } catch (error) {
          finish({ reason: error });
        }
      });
    },
  };
}

export const runtimePerformance = createRuntimePerformance();
