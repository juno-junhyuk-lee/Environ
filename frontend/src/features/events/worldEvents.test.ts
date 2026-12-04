import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createDefaultWorld } from "../../world/index.ts";
import { requestWorldEvent } from "./worldEvents.ts";

const fetchEvent = vi.fn<typeof fetch>();
const world = { ...createDefaultWorld(), year: 10 };
const forest = world.tiles.find((tile) => tile.element === "forest");
if (forest === undefined) throw new Error("no forest tile");

const good = {
  name: "Forest recovery",
  message: "New growth made a forest healthier.",
  effects: [{ tile_id: forest.id, delta: 3 }],
};

beforeEach(() => {
  vi.stubGlobal("fetch", fetchEvent);
});

afterEach(() => {
  vi.unstubAllGlobals();
  fetchEvent.mockReset();
});

function ask() {
  return requestWorldEvent(world, new AbortController().signal);
}

describe("requestWorldEvent", () => {
  it("sends the world as it is and returns the event for that year", async () => {
    fetchEvent.mockResolvedValue(Response.json(good));
    const result = await ask();

    const [path, options] = fetchEvent.mock.calls[0] ?? [];
    expect(path).toBe("/api/events");
    expect(options?.body).toContain('"year":10');
    expect(result).toEqual({
      status: "event",
      event: {
        name: good.name,
        message: good.message,
        year: 10,
        effects: [{ tileId: forest.id, element: "forest", delta: 3 }],
      },
    });
  });

  it("is a quiet decade when Gemini failed or timed out", async () => {
    fetchEvent.mockResolvedValue(new Response(null, { status: 502 }));
    expect(await ask()).toEqual({ status: "quiet" });
    fetchEvent.mockResolvedValue(new Response(null, { status: 504 }));
    expect(await ask()).toEqual({ status: "quiet" });
  });

  it("is a quiet decade when the event is unusable", async () => {
    const bad = [
      { ...good, effects: [{ tile_id: "9,9", delta: 3 }] },
      { ...good, effects: [{ tile_id: forest.id, delta: 0 }] },
      { ...good, effects: [{ tile_id: forest.id, delta: 7 }] },
      { ...good, effects: [] },
      { ...good, name: "" },
      "nonsense",
    ];
    for (const body of bad) {
      fetchEvent.mockResolvedValue(Response.json(body));
      expect(await ask()).toEqual({ status: "quiet" });
    }
    fetchEvent.mockResolvedValue(new Response("not json", { status: 200 }));
    expect(await ask()).toEqual({ status: "quiet" });
  });

  it("is unavailable when nothing is there to answer", async () => {
    fetchEvent.mockRejectedValue(new TypeError("Failed to fetch"));
    expect(await ask()).toEqual({ status: "unavailable" });
    fetchEvent.mockResolvedValue(new Response(null, { status: 500 }));
    expect(await ask()).toEqual({ status: "unavailable" });
    fetchEvent.mockResolvedValue(new Response(null, { status: 404 }));
    expect(await ask()).toEqual({ status: "unavailable" });
  });
});
