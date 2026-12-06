import {
  type ReactNode,
  useEffect,
  useEffectEvent,
  useMemo,
  useReducer,
  useRef,
  useState,
} from "react";
import {
  type Board,
  createDefaultWorld,
  DEFAULT_TIME_STEP_INTERVAL_MS,
  DEFAULT_WORLDLY_STATE,
} from "../../world/index.ts";
import { settleWorldEvent } from "../events/eventTiming.ts";
import {
  type BoardActions,
  BoardActionsContext,
  BoardStateContext,
  type SimulationState,
  SimulationStateContext,
} from "./boardContext.ts";
import { type BoardWorld, worldReducer } from "./boardState.ts";

interface BoardProviderProps {
  children: ReactNode;
  initialBoard?: Board | undefined;
  /** Milliseconds per simulated year. */
  timeStepInterval?: number;
  /** Debugging only: multiplies each tile's yearly change (see debug.ts). */
  debugSpeed?: number;
}

export function BoardProvider({
  children,
  initialBoard,
  timeStepInterval = DEFAULT_TIME_STEP_INTERVAL_MS,
  debugSpeed = 1,
}: BoardProviderProps) {
  const [board, dispatch] = useReducer(
    worldReducer,
    initialBoard,
    (start): BoardWorld =>
      start
        ? { ...start, year: 0, worldly: { ...DEFAULT_WORLDLY_STATE } }
        : createDefaultWorld(),
  );
  const [isRunning, setIsRunning] = useState(false);

  // Read by the stable actions below, so they can refuse reset and load while
  // running without being recreated on every play and pause. Only play and
  // pause change it, alongside the state.
  const isRunningRef = useRef(false);

  // When the current year started, so animations can follow the clock
  // exactly instead of keeping their own time.
  const yearStartedAt = useRef(0);
  // Every tenth year the clock stops and an event card is drawn (see
  // EventCard). `eventActive` holds the clock still from the moment the year
  // lands until the card is closed.
  const eventActive = board.eventMoment !== undefined;
  const waitingYear =
    board.eventMoment?.phase === "waiting" ? board.eventMoment.year : null;

  const drawEvent = useEffectEvent((signal: AbortSignal) =>
    settleWorldEvent(board, board.recentEventTargets ?? [], signal),
  );

  // Ask for the event as the card goes down, and turn it over when the
  // answer is in (never before the card's minimum wait, never after its cap).
  useEffect(() => {
    if (waitingYear === null) return;

    const controller = new AbortController();
    void drawEvent(controller.signal).then((result) => {
      if (controller.signal.aborted) return;
      // Drops a request still in flight when the cap came first.
      controller.abort();
      dispatch(
        result.status === "unavailable"
          ? { type: "finishEvent" }
          : {
              type: "revealEvent",
              ...(result.status === "event" && { event: result.event }),
            },
      );
    });

    return () => {
      controller.abort();
    };
  }, [waitingYear]);

  // The clock: one year per interval while running. Pausing clears it, so
  // the year in progress restarts from zero on resume. It also stops while
  // an event card is up and starts afresh when the card is closed.
  useEffect(() => {
    if (!isRunning || eventActive) return;
    yearStartedAt.current = performance.now();
    const timer = window.setInterval(() => {
      yearStartedAt.current = performance.now();
      dispatch({
        type: "advanceYear",
        roll: Math.random(),
        deltaScale: debugSpeed,
      });
    }, timeStepInterval);
    return () => {
      window.clearInterval(timer);
    };
  }, [isRunning, eventActive, timeStepInterval, debugSpeed]);

  // `dispatch` and the setter are stable, so no dependencies.
  const actions = useMemo<BoardActions>(
    () => ({
      loadWorld: (save) => {
        if (isRunningRef.current) return false;
        dispatch({ type: "loadWorld", save });
        return true;
      },
      resetWorld: () => {
        if (isRunningRef.current) return false;
        dispatch({ type: "resetWorld" });
        return true;
      },
      placeElement: (tileId, element) => {
        dispatch({ type: "placeElement", tileId, element });
      },
      setWorldly: (worldly) => {
        dispatch({ type: "setWorldly", worldly });
      },
      play: () => {
        isRunningRef.current = true;
        setIsRunning(true);
      },
      pause: () => {
        isRunningRef.current = false;
        setIsRunning(false);
      },
      continueEvent: () => {
        dispatch({ type: "finishEvent" });
      },
    }),
    [],
  );

  const simulation = useMemo<SimulationState>(
    () => ({
      // Play state stays true while the event card is up so Continue can
      // resume the years without the player pressing Play again. The year
      // timer reads yearProgress, which freezes at 0 for the hold so the
      // bar doesn't fill and pop as though the next year had arrived.
      isRunning,
      timeStepInterval,
      yearProgress: () => {
        if (eventActive) return 0;
        return Math.min(
          1,
          Math.max(
            0,
            (performance.now() - yearStartedAt.current) / timeStepInterval,
          ),
        );
      },
    }),
    [isRunning, eventActive, timeStepInterval],
  );

  return (
    <BoardActionsContext value={actions}>
      <SimulationStateContext value={simulation}>
        <BoardStateContext value={board}>{children}</BoardStateContext>
      </SimulationStateContext>
    </BoardActionsContext>
  );
}
