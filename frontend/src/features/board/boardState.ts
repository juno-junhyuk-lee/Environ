import {
  type Board,
  type ElementName,
  type World,
  type WorldSave,
  boardFromSave,
  createDefaultWorld,
  DEFAULT_WORLDLY_STATE,
  getTile,
  replaceTile,
  sanitizeWorldly,
  setConditionValue,
  setNewElement,
  stepWorld,
} from "../../world/index.ts";
import type { ScheduledWorldEvent } from "../events/worldEvents.ts";

export interface BoardWorld extends World {
  /**
   * A Event arrives within 10 years and is shown to the player while
   * the simulation waits. Its effects land only on `applyEvent`.
   */
  pendingEvent?: ScheduledWorldEvent;
}

export interface BoardAction {
  type: "placeElement";
  tileId: string;
  element: ElementName;
}

export type WorldAction =
  | BoardAction
  | { type: "resetWorld" }
  /** Applies the pending event's effects and clear it. */
  | { type: "applyEvent" }
  | { type: "loadWorld"; save: WorldSave }
  /**
   * One simulated year. `roll` is a random number in [0, 1) for the weather
   * draw, made outside so the reducer stays pure (StrictMode runs it twice).
   */
  | {
      type: "advanceYear";
      roll: number;
      /** Debugging only: speeds up tile changes (see `applyToBoard`). */
      deltaScale?: number;
      event?: ScheduledWorldEvent;
    }
  | {
      type: "setWorldly";
      worldly: {
        temperatureC: number;
        carbon: number;
        weather: string;
      };
    };

export function worldReducer(
  world: BoardWorld,
  action: WorldAction,
): BoardWorld {
  if (action.type === "resetWorld") {
    return createDefaultWorld();
  }
  if (action.type === "loadWorld") {
    return {
      ...boardFromSave(action.save),
      year: action.save.year,
      worldly: action.save.worldly
        ? { ...action.save.worldly }
        : { ...DEFAULT_WORLDLY_STATE },
    };
  }
  if (action.type === "setWorldly") {
    return { ...world, worldly: sanitizeWorldly(action.worldly) };
  }
  if (action.type === "advanceYear") {
    const { roll, deltaScale = 1, event } = action;
    const year = world.year + 1;
    const next = stepWorld(world, world.worldly, () => roll, deltaScale);
    const stepped: BoardWorld = {
      tiles: next.board.tiles,
      maxTiles: world.maxTiles,
      year,
      worldly: next.worldly,
    };
    return event?.year === year && targetsMatch(stepped, event)
      ? { ...stepped, pendingEvent: event }
      : stepped;
  }
  if (action.type === "applyEvent") {
    const event = world.pendingEvent;
    if (!event) return world;
    return {
      maxTiles: world.maxTiles,
      year: world.year,
      worldly: world.worldly,
      tiles: world.tiles.map((tile) => {
        const effect = event.effects.find(({ tileId }) => tileId === tile.id);
        // Skip a target that changed element while the popup was open.
        return effect?.element === tile.element
          ? setConditionValue(tile, tile.conditionValue + effect.delta)
          : tile;
      }),
    };
  }

  const board = boardReducer(world, action);
  return board === world ? world : { ...world, ...board };
}

function targetsMatch(world: World, event: ScheduledWorldEvent): boolean {
  return event.effects.every(
    ({ tileId, element }) => getTile(world, tileId)?.element === element,
  );
}

/** Returns the same board when nothing changes, so React can skip re-rendering. */
export function boardReducer(board: Board, action: BoardAction): Board {
  const tile = getTile(board, action.tileId);

  // Re-placing the same element is a no-op, so the tile keeps its condition.
  if (tile === undefined || tile.element === action.element) {
    return board;
  }

  return replaceTile(board, setNewElement(tile, action.element));
}
