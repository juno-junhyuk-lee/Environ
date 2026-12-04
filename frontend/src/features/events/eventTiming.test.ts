import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { awaitReveal } from "./eventTiming.ts";
import type { WorldEventResult } from "./worldEvents.ts";

const timing = { minMs: 5000, maxMs: 9000 };
const quiet: WorldEventResult = { status: "quiet" };
const event: WorldEventResult = {
  status: "event",
  event: {
    kind: "dry_spell",
    title: "The Lake Recedes",
    gameEffect: "A dry spell lowers a lake.",
    realWorld: "Droughts leave wildlife short of water.",
    year: 10,
    effects: [],
  },
};

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

function track(promise: Promise<WorldEventResult>) {
  const state: { result?: WorldEventResult } = {};
  void promise.then((result) => {
    state.result = result;
  });
  return state;
}

describe("awaitReveal", () => {
  it("holds a fast answer back until the minimum wait", async () => {
    const state = track(
      awaitReveal(Promise.resolve(event), new AbortController().signal, timing),
    );
    await vi.advanceTimersByTimeAsync(4999);
    expect(state.result).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1);
    expect(state.result).toBe(event);
  });

  it("gives an answer that arrives between the limits as soon as it does", async () => {
    const request = new Promise<WorldEventResult>((resolve) => {
      setTimeout(() => {
        resolve(event);
      }, 7000);
    });
    const state = track(
      awaitReveal(request, new AbortController().signal, timing),
    );
    await vi.advanceTimersByTimeAsync(6999);
    expect(state.result).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1);
    expect(state.result).toBe(event);
  });

  it("gives up at the maximum wait and calls it a quiet decade", async () => {
    const state = track(
      awaitReveal(
        new Promise<WorldEventResult>(() => undefined),
        new AbortController().signal,
        timing,
      ),
    );
    await vi.advanceTimersByTimeAsync(8999);
    expect(state.result).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1);
    expect(state.result).toEqual(quiet);
  });

  it("does not make anyone wait when there is no event server", async () => {
    const state = track(
      awaitReveal(
        Promise.resolve<WorldEventResult>({ status: "unavailable" }),
        new AbortController().signal,
        timing,
      ),
    );
    await vi.advanceTimersByTimeAsync(0);
    expect(state.result).toEqual({ status: "unavailable" });
  });

  it("never settles once aborted", async () => {
    const controller = new AbortController();
    const state = track(
      awaitReveal(Promise.resolve(event), controller.signal, timing),
    );
    controller.abort();
    await vi.advanceTimersByTimeAsync(20000);
    expect(state.result).toBeUndefined();
  });
});
