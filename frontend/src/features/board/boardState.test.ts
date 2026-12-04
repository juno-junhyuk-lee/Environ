import { describe, expect, it } from "vitest";
import {
  createBoardState,
  createDefaultWorld,
  createTimeSimulation,
  DEFAULT_WORLDLY_STATE,
  ELEMENTS,
  type ElementName,
  getDefaultCondition,
  getTile,
  replaceTile,
  serializeWorld,
  setConditionValue,
} from "../../world/index.ts";
import type { ScheduledWorldEvent } from "../events/worldEvents.ts";
import { boardReducer, worldReducer, type BoardWorld } from "./boardState.ts";

const board = createBoardState();

describe("worldReducer climate", () => {
  it("restores a non-default climate from a save and resets to defaults", () => {
    const climate = {
      temperatureC: 19,
      carbon: 71,
      weather: "drought" as const,
    };
    const save = serializeWorld(12, createDefaultWorld(), climate);
    const loaded = worldReducer(createDefaultWorld(), {
      type: "loadWorld",
      save,
    });
    expect(loaded.year).toBe(12);
    expect(loaded.worldly).toEqual(climate);
    expect(worldReducer(loaded, { type: "resetWorld" }).worldly).toEqual(
      DEFAULT_WORLDLY_STATE,
    );
  });

  it("keeps climate unchanged when placing an element", () => {
    const climate = {
      temperatureC: 16.5,
      carbon: 55,
      weather: "rainy" as const,
    };
    const world = { ...createDefaultWorld(), worldly: climate };
    const next = worldReducer(world, {
      type: "placeElement",
      tileId: "0,0",
      element: "forest",
    });
    expect(next.worldly).toEqual(climate);
  });

  it("sanitizes NaN temperature and carbon and unknown weather on setWorldly", () => {
    const next = worldReducer(createDefaultWorld(), {
      type: "setWorldly",
      worldly: {
        temperatureC: Number.NaN,
        carbon: Number.NaN,
        weather: "hail",
      },
    });
    expect(next.worldly).toEqual(DEFAULT_WORLDLY_STATE);
  });
});

describe("worldReducer advanceYear", () => {
  it("advances exactly as the time simulation's step does", () => {
    const world = createDefaultWorld();
    const roll = 0.42;
    const simulation = createTimeSimulation({
      board: world,
      worldly: world.worldly,
      rng: () => roll,
      setIntervalFn: () => 0,
      clearIntervalFn: () => undefined,
    });
    simulation.start();
    simulation.advanceStep();

    const next = worldReducer(world, { type: "advanceYear", roll });

    expect(next.year).toBe(1);
    expect(next.tiles).toEqual(simulation.getBoard().tiles);
    expect(next.worldly).toEqual(simulation.getWorldly());
  });

  it("is pure: same roll, same result, and the old world is untouched", () => {
    const world = createDefaultWorld();
    const snapshot = structuredClone(world);

    const first = worldReducer(world, { type: "advanceYear", roll: 0.9 });
    const second = worldReducer(world, { type: "advanceYear", roll: 0.9 });

    expect(first).toEqual(second);
    expect(world).toEqual(snapshot);
  });

  it("draws the weather from the roll", () => {
    // Base weights at 15 °C: sunny 0–35, rainy 35–60, …, storm 90–100.
    const world = createDefaultWorld();
    expect(
      worldReducer(world, { type: "advanceYear", roll: 0 }).worldly.weather,
    ).toBe("sunny");
    expect(
      worldReducer(world, { type: "advanceYear", roll: 0.95 }).worldly.weather,
    ).toBe("storm");
  });
});

describe("boardReducer", () => {
  it("places an element on a tile", () => {
    const next = boardReducer(board, {
      type: "placeElement",
      tileId: "0,0",
      element: "human_settlement",
    });

    expect(getTile(next, "0,0")?.element).toBe("human_settlement");
    expect(getTile(next, "1,0")).toBe(getTile(board, "1,0"));
    expect(getTile(board, "0,0")?.element).toBe("forest");
  });

  it("replaces the element and resets the condition to its default", () => {
    const settled = boardReducer(board, {
      type: "placeElement",
      tileId: "0,0",
      element: "human_settlement",
    });
    const next = boardReducer(settled, {
      type: "placeElement",
      tileId: "0,0",
      element: "fresh_water_body",
    });

    expect(getTile(next, "0,0")).toMatchObject({
      element: "fresh_water_body",
      conditionValue: getDefaultCondition(ELEMENTS.fresh_water_body),
    });
  });

  it("keeps the tile's condition when placing the element it already has", () => {
    const tile = getTile(board, "0,0");
    if (tile === undefined) throw new Error("centre tile missing");
    const grown = replaceTile(board, setConditionValue(tile, 90));

    const next = boardReducer(grown, {
      type: "placeElement",
      tileId: "0,0",
      element: tile.element,
    });

    expect(next).toBe(grown);
    expect(getTile(next, "0,0")?.conditionValue).toBe(90);
  });

  it("ignores unknown tile ids", () => {
    const next = boardReducer(board, {
      type: "placeElement",
      tileId: "9,9",
      element: "forest",
    });

    expect(next).toBe(board);
  });
});

describe("event moments", () => {
  function tileOf(world: BoardWorld, element: ElementName) {
    const tile = world.tiles.find((candidate) => candidate.element === element);
    if (tile === undefined) throw new Error(`no ${element} tile`);
    return tile;
  }

  function atYear(year: number): BoardWorld {
    return { ...createDefaultWorld(), year };
  }

  function eventFor(world: BoardWorld, delta: number): ScheduledWorldEvent {
    const tile = tileOf(world, "forest");
    return {
      kind: "forest_recovery",
      title: "New Trees Bloom",
      gameEffect: "Young trees sprout in your forests.",
      realWorld: "Growing forests pull carbon out of the air.",
      year: world.year,
      effects: [{ tileId: tile.id, element: "forest", delta }],
    };
  }

  function waitingAtTen(): BoardWorld {
    return worldReducer(atYear(9), { type: "advanceYear", roll: 0.5 });
  }

  it("stops at every tenth year and waits for the card", () => {
    const world = waitingAtTen();
    expect(world.year).toBe(10);
    expect(world.eventMoment).toEqual({ phase: "waiting", year: 10 });
    expect(
      worldReducer(atYear(8), { type: "advanceYear", roll: 0.5 }).eventMoment,
    ).toBeUndefined();
    expect(
      worldReducer(atYear(19), { type: "advanceYear", roll: 0.5 }).eventMoment,
    ).toEqual({ phase: "waiting", year: 20 });
  });

  it("holds the year still while the card is up", () => {
    const world = waitingAtTen();
    expect(worldReducer(world, { type: "advanceYear", roll: 0.5 })).toBe(world);
  });

  it("works out exactly what each tile goes from and to when revealed", () => {
    const waiting = waitingAtTen();
    const tile = tileOf(waiting, "forest");
    const revealed = worldReducer(waiting, {
      type: "revealEvent",
      event: eventFor(waiting, 3),
    });

    expect(revealed.eventMoment).toEqual({
      phase: "revealed",
      year: 10,
      event: {
        kind: "forest_recovery",
        title: "New Trees Bloom",
        gameEffect: "Young trees sprout in your forests.",
        realWorld: "Growing forests pull carbon out of the air.",
        changes: [
          {
            tileId: tile.id,
            element: "forest",
            q: tile.q,
            r: tile.r,
            before: tile.conditionValue,
            after: tile.conditionValue + 3,
          },
        ],
      },
    });
    // Nothing is applied until the card is closed.
    expect(getTile(revealed, tile.id)?.conditionValue).toBe(
      tile.conditionValue,
    );
  });

  it("shows only the tiles that really change", () => {
    const waiting = waitingAtTen();
    const tile = tileOf(waiting, "forest");
    const full = {
      ...waiting,
      tiles: replaceTile(waiting, setConditionValue(tile, 100)).tiles,
    };
    const revealed = worldReducer(full, {
      type: "revealEvent",
      event: eventFor(full, 3),
    });
    expect(revealed.eventMoment).toMatchObject({
      phase: "revealed",
      event: { changes: [] },
    });
  });

  it("reveals a quiet decade when there is no event, or it no longer fits", () => {
    const waiting = waitingAtTen();
    expect(worldReducer(waiting, { type: "revealEvent" }).eventMoment).toEqual({
      phase: "revealed",
      year: 10,
      event: null,
    });

    const wrongElement: ScheduledWorldEvent = {
      ...eventFor(waiting, 3),
      effects: [
        {
          tileId: tileOf(waiting, "forest").id,
          element: "fresh_water_body",
          delta: 3,
        },
      ],
    };
    expect(
      worldReducer(waiting, { type: "revealEvent", event: wrongElement })
        .eventMoment,
    ).toEqual({ phase: "revealed", year: 10, event: null });
  });

  it("ignores a reveal when no card is waiting", () => {
    const world = atYear(3);
    expect(worldReducer(world, { type: "revealEvent" })).toBe(world);
  });

  it("applies the changes and marks the tiles when the card is closed", () => {
    const waiting = waitingAtTen();
    const tile = tileOf(waiting, "forest");
    const revealed = worldReducer(waiting, {
      type: "revealEvent",
      event: eventFor(waiting, 3),
    });
    const finished = worldReducer(revealed, { type: "finishEvent" });

    expect(finished.eventMoment).toBeUndefined();
    expect(finished.eventHighlight).toEqual([tile.id]);
    expect(getTile(finished, tile.id)?.conditionValue).toBe(
      tile.conditionValue + 3,
    );
    expect(finished.year).toBe(10);
    // The clock can run again.
    expect(
      worldReducer(finished, { type: "advanceYear", roll: 0.5 }).year,
    ).toBe(11);
  });

  it("closing a quiet card changes nothing and highlights nothing", () => {
    const revealed = worldReducer(waitingAtTen(), { type: "revealEvent" });
    const finished = worldReducer(revealed, { type: "finishEvent" });
    expect(finished.eventMoment).toBeUndefined();
    expect(finished.eventHighlight).toBeUndefined();
    expect(finished.tiles).toEqual(revealed.tiles);
  });

  it("skips a change when the board moved on under the card", () => {
    const waiting = waitingAtTen();
    const tile = tileOf(waiting, "forest");
    const revealed = worldReducer(waiting, {
      type: "revealEvent",
      event: eventFor(waiting, 3),
    });
    const replaced = worldReducer(revealed, {
      type: "placeElement",
      tileId: tile.id,
      element: "fresh_water_body",
    });
    const finished = worldReducer(replaced, { type: "finishEvent" });
    expect(getTile(finished, tile.id)?.element).toBe("fresh_water_body");
    expect(finished.eventHighlight).toBeUndefined();
  });

  it("remembers the tiles an event changed, newest first, through the next year", () => {
    const waiting = waitingAtTen();
    const tile = tileOf(waiting, "forest");
    const revealed = worldReducer(waiting, {
      type: "revealEvent",
      event: eventFor(waiting, 3),
    });
    const finished = worldReducer(revealed, { type: "finishEvent" });
    expect(finished.recentEventTargets).toEqual([tile.id]);

    const nextYear = worldReducer(finished, { type: "advanceYear", roll: 0.5 });
    expect(nextYear.recentEventTargets).toEqual([tile.id]);
  });

  it("does not remember a quiet decade's tiles, and starts fresh on reset", () => {
    const quiet = worldReducer(
      worldReducer(waitingAtTen(), { type: "revealEvent" }),
      { type: "finishEvent" },
    );
    expect(quiet.recentEventTargets).toBeUndefined();
    const waiting = waitingAtTen();
    const finished = worldReducer(
      worldReducer(waiting, {
        type: "revealEvent",
        event: eventFor(waiting, 3),
      }),
      { type: "finishEvent" },
    );
    expect(
      worldReducer(finished, { type: "resetWorld" }).recentEventTargets,
    ).toBeUndefined();
  });

  it("clears the moment on reset and on load", () => {
    const waiting = waitingAtTen();
    expect(
      worldReducer(waiting, { type: "resetWorld" }).eventMoment,
    ).toBeUndefined();
    const save = serializeWorld(12, createDefaultWorld(), waiting.worldly);
    expect(
      worldReducer(waiting, { type: "loadWorld", save }).eventMoment,
    ).toBeUndefined();
  });
});
