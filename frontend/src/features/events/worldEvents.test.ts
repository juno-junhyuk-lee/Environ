import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createDefaultWorld } from "../../world/index.ts";
import { requestWorldEvent } from "./worldEvents.ts";

const fetchEvent = vi.fn<typeof fetch>();
const world = { ...createDefaultWorld(), year: 10 };
const forest = world.tiles.find((tile) => tile.element === "forest");
if (forest === undefined) throw new Error("no forest tile");

const good = {
  kind: "forest_recovery",
  title: "New Trees Bloom",
  game_effect:
    "Young trees sprout in two of your forests, making them healthier.",
  real_world:
    "Growing forests pull carbon out of the air and shelter wildlife.",
  effects: [{ tile_id: forest.id, delta: 3 }],
};

beforeEach(() => {
  vi.stubGlobal("fetch", fetchEvent);
});

afterEach(() => {
  vi.unstubAllGlobals();
  fetchEvent.mockReset();
});

let recent: string[] = [];

function ask() {
  return requestWorldEvent(world, recent, new AbortController().signal);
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
        kind: "forest_recovery",
        title: good.title,
        gameEffect: good.game_effect,
        realWorld: good.real_world,
        year: 10,
        effects: [{ tileId: forest.id, element: "forest", delta: 3 }],
      },
    });
  });

  it("tidies messy whitespace and tolerates a kind it doesn't know", async () => {
    fetchEvent.mockResolvedValue(
      Response.json({
        ...good,
        kind: "meteor_shower",
        title: "  New\n Trees   Bloom ",
        game_effect: "Young trees\n\nsprout.",
      }),
    );
    expect(await ask()).toMatchObject({
      status: "event",
      event: {
        kind: null,
        title: "New Trees Bloom",
        gameEffect: "Young trees sprout.",
      },
    });
  });

  it("accepts text right up to the server's limits", async () => {
    fetchEvent.mockResolvedValue(
      Response.json({
        ...good,
        title: "t".repeat(60),
        game_effect: "g".repeat(200),
        real_world: "r".repeat(300),
      }),
    );
    expect((await ask()).status).toBe("event");
  });

  it("sends the recently changed tiles, newest first, capped at six", async () => {
    fetchEvent.mockResolvedValue(Response.json(good));
    recent = ["1,-1", "-1,0", "0,1", "1,0", "-1,2", "0,2", "2,0"];
    await ask();
    const sent = fetchEvent.mock.calls[0]?.[1]?.body;
    const body: unknown = JSON.parse(typeof sent === "string" ? sent : "{}");
    expect(body).toMatchObject({
      recentTargets: ["1,-1", "-1,0", "0,1", "1,0", "-1,2", "0,2"],
    });
    recent = [];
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
      { ...good, title: "" },
      { ...good, title: "x".repeat(61) },
      { ...good, game_effect: "x".repeat(201) },
      { ...good, real_world: "   " },
      { ...good, real_world: undefined },
      { name: "Old shape", message: "No longer sent.", effects: good.effects },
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
