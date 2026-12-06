import {
  type CSSProperties,
  type PointerEvent,
  type RefObject,
  useEffect,
  useEffectEvent,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { ELEMENTS } from "../../world/index.ts";
import { useBoard, useBoardActions } from "../board/boardContext.ts";
import type { EventMoment, TileChange } from "../board/boardState.ts";
import { prefersReducedMotion } from "../board/motion.ts";
import { MEASURE_NAMES } from "../inspector/tileInsight.ts";
import "../ui/modal.css";
import "./eventCard.css";
import { EVENT_KIND_LABELS } from "./worldEvents.ts";
import { describeChanges, formatCondition, formatDelta } from "./eventText.ts";
import { EVENT_MIN_WAIT_MS } from "./eventTiming.ts";
import { EventIcon } from "./EventIcon.tsx";
import { HEX_POINTS, hexPointsAt } from "./hexShape.ts";
import { IslandMap } from "./IslandMap.tsx";
import { describeTilePosition, tileLetter } from "./tilePosition.ts";

/**
 * Held back before the card shows, so an event server that isn't running
 * (it answers at once) never makes the card flash up and vanish.
 */
const SHOW_DELAY_MS = 250;
/** How long the card takes to leave once closed. */
const EXIT_MS = 260;
/** How often the face-down card changes what it says it is up to. */
const STIR_MS = 1500;

const STIRRING = [
  "Eavesdropping on the forests…",
  "Asking the lakes how they're holding up…",
  "Peeking into the town hall…",
  "Bribing the clouds for gossip…",
  "Counting rings on the oldest tree…",
  "Shaking out the weather report…",
] as const;
const TEASES = [
  "Hey, hands off!",
  "Ooh, ticklish!",
  "No peeking!",
  "Almost, almost…",
  "Patience, explorer!",
  "Easy, you'll make me dizzy!",
] as const;
const WAITING_HINT = "Psst… tap the card. It's ticklish.";
const OVERTIME_HINT = "Still brewing. Good news takes a moment…";
const QUIET_TITLE = "Not a leaf stirred";
const QUIET_MESSAGE =
  "Ten calm years. The forests hummed, the lakes glittered, and the island had no news for you.";
const NOTHING_CHANGED =
  "The island shrugged it off: every tile it touched was already at its limit.";

type Vars = CSSProperties & Record<`--${string}`, string | number>;

// A ring of small hexagons thrown out when the card turns over. Fixed, not
// random, so the burst is the same every time and renders purely.
const BURST = Array.from({ length: 14 }, (_, i) => {
  const angle = (i / 14) * Math.PI * 2 + (i % 2) * 0.2;
  const distance = 140 + ((i * 37) % 80);
  return {
    dx: Math.round(Math.cos(angle) * distance),
    dy: Math.round(Math.sin(angle) * distance * 0.85),
    spin: (i % 2 === 0 ? 1 : -1) * (120 + i * 25),
    delay: (i % 4) * 45,
  };
});

// The honeycomb on the card's back: one repeating cell of pointy-top hexagons.
const CELL_RADIUS = 15;
const CELL_WIDTH = CELL_RADIUS * Math.sqrt(3);
const CELL_HEIGHT = CELL_RADIUS * 3;
const CELL_CENTRES: readonly (readonly [number, number])[] = [
  [0, 0],
  [CELL_WIDTH, 0],
  [CELL_WIDTH / 2, CELL_RADIUS * 1.5],
  [0, CELL_HEIGHT],
  [CELL_WIDTH, CELL_HEIGHT],
];

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function Honeycomb() {
  const id = useId().replaceAll(":", "");
  return (
    <svg className="event-honeycomb" aria-hidden="true" focusable="false">
      <defs>
        <pattern
          id={id}
          patternUnits="userSpaceOnUse"
          width={CELL_WIDTH}
          height={CELL_HEIGHT}
        >
          {CELL_CENTRES.map(([cx, cy]) => (
            <polygon
              key={`${String(cx)},${String(cy)}`}
              points={hexPointsAt(cx, cy, CELL_RADIUS)}
            />
          ))}
        </pattern>
      </defs>
      <rect width="100%" height="100%" fill={`url(#${id})`} />
    </svg>
  );
}

/** Three tile-coloured hexagons that bounce in turn: the card is working. */
function StirDots() {
  return (
    <span className="event-dots" aria-hidden="true">
      {(["forest", "fresh_water_body", "human_settlement"] as const).map(
        (element, i) => (
          <svg
            key={element}
            className="event-dot"
            data-element={element}
            viewBox="-1.15 -1.15 2.3 2.3"
            style={{ animationDelay: `${String(i * 150)}ms` }}
          >
            <polygon points={HEX_POINTS} />
          </svg>
        ),
      )}
    </span>
  );
}

interface FrontProps {
  moment: Extract<EventMoment, { phase: "revealed" }>;
  bodyRef: RefObject<HTMLDivElement | null>;
}

/** Longer titles get smaller lettering, so any title the server may send fits. */
function titleSize(title: string): "short" | "medium" | "long" {
  if (title.length <= 24) return "short";
  if (title.length <= 40) return "medium";
  return "long";
}

/** What's on the card once it's turned over: the event, the map and the list. */
function EventFront({ moment, bodyRef }: FrontProps) {
  const { tiles } = useBoard();
  const [activeTile, setActiveTile] = useState<string | null>(null);
  const { event } = moment;
  const changes: readonly TileChange[] = event?.changes ?? [];
  const accent = changes[0]?.element ?? null;
  const title = event ? event.title : QUIET_TITLE;
  const kind = event?.kind ? EVENT_KIND_LABELS[event.kind] : null;

  return (
    <>
      <header className="event-head">
        <EventIcon element={accent} />
        <div className="event-head-text">
          <span className="event-eyebrow">
            Year {moment.year}
            {kind && ` · ${kind}`}
          </span>
          <h3 className="event-title" data-size={titleSize(title)}>
            {title}
          </h3>
        </div>
      </header>
      <div
        ref={bodyRef}
        className="event-body"
        role="region"
        aria-label="Event details"
        tabIndex={-1}
      >
        <section className="event-section">
          <h4 className="event-section-title">On your island</h4>
          <p className="event-message">
            {event ? event.gameEffect : QUIET_MESSAGE}
          </p>
        </section>
        <IslandMap
          tiles={tiles}
          changes={changes}
          activeId={activeTile}
          onActive={setActiveTile}
        />
        {changes.length > 0 ? (
          <ul className="event-changes">
            {changes.map((change, index) => {
              const delta = change.after - change.before;
              return (
                <li
                  key={change.tileId}
                  className={
                    change.tileId === activeTile
                      ? "event-change is-active"
                      : "event-change"
                  }
                  data-element={change.element}
                  onPointerEnter={() => {
                    setActiveTile(change.tileId);
                  }}
                  onPointerLeave={() => {
                    setActiveTile(null);
                  }}
                >
                  <span className="event-chip">{tileLetter(index)}</span>
                  <span className="event-change-text">
                    <span className="event-change-title">
                      <strong>{ELEMENTS[change.element].label}</strong>
                      <span className="event-where">
                        {describeTilePosition(change.q, change.r)}
                      </span>
                    </span>
                    <span className="event-measure">
                      {MEASURE_NAMES[change.element]}{" "}
                      <span className="event-values">
                        {formatCondition(change.before)} →{" "}
                        {formatCondition(change.after)}
                      </span>
                    </span>
                  </span>
                  <span
                    className={
                      delta < 0 ? "event-delta is-down" : "event-delta is-up"
                    }
                  >
                    {formatDelta(delta)}
                  </span>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="event-nochange">
            {event ? NOTHING_CHANGED : "Every tile stayed just as it was."}
          </p>
        )}
        {event && (
          <section className="event-section is-real">
            <h4 className="event-section-title">In the real world</h4>
            <p className="event-message">{event.realWorld}</p>
          </section>
        )}
      </div>
    </>
  );
}

/**
 * Every ten years the clock stops and a card is dealt, face down, while
 * Gemini picks an event. Poke it while you wait: it tilts towards the pointer
 * and wobbles. Once the answer is in (after at least a few seconds, at most
 * a few more) it flips to show what happened, with the tiles it changed
 * lettered on a map of the island and listed with their exact before and
 * after. Closing it applies the event and the years run again.
 */
export function EventCard() {
  const { eventMoment } = useBoard();
  if (!eventMoment) return null;
  return <EventCardView key={eventMoment.year} moment={eventMoment} />;
}

function EventCardView({ moment }: { moment: EventMoment }) {
  const { continueEvent } = useBoardActions();
  const reduced = useMemo(() => prefersReducedMotion(), []);
  const statusId = useId();
  const stage = useRef<HTMLDivElement>(null);
  const tilt = useRef<HTMLDivElement>(null);
  const backButton = useRef<HTMLButtonElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const continueButton = useRef<HTMLButtonElement>(null);

  const [visible, setVisible] = useState(false);
  const [overtime, setOvertime] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [teases, setTeases] = useState(0);
  const [stirring, setStirring] = useState(0);

  const revealed = moment.phase === "revealed";
  const event = moment.phase === "revealed" ? moment.event : null;
  const changes: readonly TileChange[] = event?.changes ?? [];

  // Show the card shortly after the clock stops; past the minimum wait, show
  // the card is taking longer than usual.
  useEffect(() => {
    const show = window.setTimeout(() => {
      setVisible(true);
    }, SHOW_DELAY_MS);
    const late = window.setTimeout(() => {
      setOvertime(true);
    }, EVENT_MIN_WAIT_MS);
    return () => {
      window.clearTimeout(show);
      window.clearTimeout(late);
    };
  }, []);

  // What the face-down card says it's up to changes every moment or so.
  useEffect(() => {
    if (!visible || revealed) return;
    const timer = window.setInterval(() => {
      setStirring((index) => (index + 1) % STIRRING.length);
    }, STIR_MS);
    return () => {
      window.clearInterval(timer);
    };
  }, [visible, revealed]);

  // Closing: the card leaves, then the event is applied and the clock runs.
  useEffect(() => {
    if (!leaving) return;
    const timer = window.setTimeout(continueEvent, reduced ? 0 : EXIT_MS);
    return () => {
      window.clearTimeout(timer);
    };
  }, [leaving, reduced, continueEvent]);

  // Once turned over the card holds still to be read (and its button stays
  // put under the pointer).
  useEffect(() => {
    if (!revealed) return;
    tilt.current?.style.removeProperty("--tilt-x");
    tilt.current?.style.removeProperty("--tilt-y");
  }, [revealed]);

  // Keyboard focus lives on the card while it's up, and goes back to where it
  // was (the pause button, usually) after.
  useEffect(() => {
    const returnTo =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    return () => {
      returnTo?.focus();
    };
  }, []);

  useEffect(() => {
    if (!visible) return;
    (revealed ? continueButton : backButton).current?.focus({
      preventScroll: true,
    });
  }, [visible, revealed]);

  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (event.key === "Escape" && revealed) {
      event.preventDefault();
      setLeaving(true);
    } else if (event.key === "Tab") {
      // Keep focus on the card: the face-down card has one thing to focus,
      // the face-up one has its text (which may scroll) and Continue.
      event.preventDefault();
      const stops = revealed
        ? [bodyRef.current, continueButton.current]
        : [backButton.current];
      const at = stops.findIndex((stop) => stop === document.activeElement);
      const step = event.shiftKey ? -1 : 1;
      stops[(at + step + stops.length) % stops.length]?.focus();
    }
  });

  // Only trap keys once the dialog is on screen. During the short show delay
  // (and if the event server is about to report unavailable) Tab must still
  // move focus around the page as usual.
  useEffect(() => {
    if (!visible) return;
    function listen(event: KeyboardEvent) {
      onKeyDown(event);
    }
    document.addEventListener("keydown", listen);
    return () => {
      document.removeEventListener("keydown", listen);
    };
  }, [visible]);

  function aim(event: PointerEvent<HTMLDivElement>) {
    const card = stage.current;
    const layer = tilt.current;
    if (!card || !layer || reduced || leaving || revealed) return;
    const box = card.getBoundingClientRect();
    const dx = clamp(
      (event.clientX - (box.left + box.width / 2)) / (box.width * 1.2),
      -1,
      1,
    );
    const dy = clamp(
      (event.clientY - (box.top + box.height / 2)) / (box.height * 1.2),
      -1,
      1,
    );
    layer.style.setProperty("--tilt-x", `${(-dy * 9).toFixed(2)}deg`);
    layer.style.setProperty("--tilt-y", `${(dx * 12).toFixed(2)}deg`);
    card.style.setProperty("--glare-x", `${(50 + dx * 45).toFixed(0)}%`);
    card.style.setProperty("--glare-y", `${(50 + dy * 45).toFixed(0)}%`);
    card.style.setProperty("--glare", "1");
  }

  function relax() {
    tilt.current?.style.removeProperty("--tilt-x");
    tilt.current?.style.removeProperty("--tilt-y");
    stage.current?.style.removeProperty("--glare");
  }

  if (!visible) return null;

  const heading = revealed
    ? (event?.title ?? QUIET_TITLE)
    : `Year ${String(moment.year)}: the island has news`;
  const announcement = revealed
    ? `${event ? `${event.title}. ${event.gameEffect}` : QUIET_MESSAGE} ${describeChanges(changes)}${event ? ` In the real world: ${event.realWorld}` : ""}`
    : "The island is gathering its news.";

  // Alternating names restart the wobble on every poke.
  const wobble = teases === 0 ? undefined : teases % 2 === 0 ? "b" : "a";

  return createPortal(
    <div
      className={leaving ? "event-backdrop is-leaving" : "event-backdrop"}
      onPointerMove={aim}
      onPointerLeave={relax}
    >
      <div
        ref={stage}
        className={leaving ? "event-stage is-leaving" : "event-stage"}
        role="dialog"
        aria-modal="true"
        aria-label={heading}
        aria-describedby={statusId}
      >
        <p id={statusId} className="visually-hidden" role="status">
          {announcement}
        </p>
        <div className={revealed ? "event-float is-still" : "event-float"}>
          <div ref={tilt} className="event-tilt">
            <div className="event-jiggle" data-wobble={wobble}>
              <div
                className={
                  revealed ? "event-flipper is-flipped" : "event-flipper"
                }
              >
                <button
                  ref={backButton}
                  type="button"
                  className={
                    overtime
                      ? "event-face event-back is-overtime"
                      : "event-face event-back"
                  }
                  aria-label={`Year ${String(moment.year)} event card, face down. Not ready yet.`}
                  inert={revealed}
                  onClick={() => {
                    setTeases((count) => count + 1);
                  }}
                >
                  <Honeycomb />
                  <span className="event-year-hex" aria-hidden="true">
                    <svg viewBox="-1.1 -1.1 2.2 2.2" focusable="false">
                      <polygon points={HEX_POINTS} />
                    </svg>
                    <span className="event-year-label">Year</span>
                    <span className="event-year-number">{moment.year}</span>
                  </span>
                  <span className="event-back-title" aria-hidden="true">
                    The island has news
                  </span>
                  <span className="event-back-line" aria-hidden="true">
                    {STIRRING[stirring]}
                  </span>
                  <StirDots />
                  <span className="event-progress" aria-hidden="true">
                    <span
                      className="event-progress-fill"
                      style={
                        {
                          "--wait": `${String(EVENT_MIN_WAIT_MS - SHOW_DELAY_MS)}ms`,
                        } as Vars
                      }
                    />
                  </span>
                  <span className="event-back-hint" aria-hidden="true">
                    {overtime ? OVERTIME_HINT : WAITING_HINT}
                  </span>
                  <span className="event-glare" aria-hidden="true" />
                </button>
                <div
                  className="event-face event-front"
                  data-element={changes[0]?.element}
                  inert={!revealed}
                  aria-hidden={!revealed}
                >
                  {moment.phase === "revealed" && (
                    <>
                      <EventFront moment={moment} bodyRef={bodyRef} />
                      <div className="event-foot" aria-hidden="true" />
                    </>
                  )}
                  <span className="event-glare" aria-hidden="true" />
                </div>
              </div>
            </div>
          </div>
        </div>
        {revealed && (
          <div className="event-continue">
            <button
              ref={continueButton}
              type="button"
              className="modal-button"
              onClick={() => {
                setLeaving(true);
              }}
            >
              Continue
            </button>
          </div>
        )}
        {teases > 0 && !revealed && (
          <span key={teases} className="event-tease" aria-hidden="true">
            {TEASES[(teases - 1) % TEASES.length]}
          </span>
        )}
        {revealed && changes.length > 0 && !reduced && (
          <span
            className="event-burst"
            data-element={changes[0]?.element}
            aria-hidden="true"
          >
            {BURST.map((piece) => (
              <span
                key={piece.spin}
                className="event-burst-hex"
                style={
                  {
                    "--dx": `${String(piece.dx)}px`,
                    "--dy": `${String(piece.dy)}px`,
                    "--spin": `${String(piece.spin)}deg`,
                    animationDelay: `${String(520 + piece.delay)}ms`,
                  } as Vars
                }
              />
            ))}
          </span>
        )}
      </div>
    </div>,
    document.body,
  );
}
