// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useSayHi } from "./FirstAgentWelcome";

afterEach(() => {
  cleanup();
  localStorage.clear();
});

type Rows = readonly { id: string; delivery?: "sending" | "seen" }[];

it("says hi once until the relay showed that hello and the DM is verified empty again", () => {
  let sent = 0;
  const send = vi.fn(() => `hello-${++sent}`);
  const mount = () =>
    renderHook(
      ({ rows, empty }: { rows: Rows; empty: boolean }) =>
        useSayHi("community:a", "dm-1", rows, empty, send),
      { initialProps: { rows: [] as Rows, empty: true } },
    );
  const first = mount();
  const sayHi = first.result.current;
  act(() => {
    sayHi?.();
    sayHi?.();
  });
  expect(send).toHaveBeenCalledOnce();
  expect(first.result.current).toBeUndefined();
  first.unmount();
  // A restart or reconnect whose outbox hasn't loaded reads the DM as empty.
  const second = mount();
  expect(second.result.current).toBeUndefined();
  second.rerender({
    rows: [{ id: "hello-1", delivery: "sending" }],
    empty: false,
  });
  second.rerender({ rows: [], empty: true });
  second.rerender({ rows: [{ id: "someone-else" }], empty: false });
  second.rerender({ rows: [], empty: true });
  expect(second.result.current).toBeUndefined();
  // The relay shows the hello, then it is deleted.
  second.rerender({
    rows: [{ id: "hello-1", delivery: "seen" }],
    empty: false,
  });
  second.rerender({ rows: [], empty: false });
  expect(second.result.current).toBeUndefined();
  second.rerender({ rows: [], empty: true });
  act(() => second.result.current?.());
  expect(send).toHaveBeenCalledTimes(2);
});
