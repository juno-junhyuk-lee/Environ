import { useBoard, useBoardActions } from "../board/boardContext.ts";
import { Modal } from "../ui/Modal.tsx";
import "./worldEventPopup.css";

/**
 * LLM Event Popup, shown like the intro card when it arrives at a 10-year
 * milestone. The simulation waits while it is open; Continue applies the
 * event to the island and starts the clock again.
 */
export function WorldEventPopup() {
  const { pendingEvent } = useBoard();
  const { continueAfterEvent } = useBoardActions();
  if (!pendingEvent) return null;

  return (
    <Modal
      title={pendingEvent.title}
      closeLabel="Continue"
      onClose={continueAfterEvent}
    >
      <ul className="event-sections">
        <li className="event-section">
          <h3>On your island</h3>
          <p>{pendingEvent.gameEffect}</p>
        </li>
        <li className="event-section">
          <h3>In the real world</h3>
          <p>{pendingEvent.realWorld}</p>
        </li>
      </ul>
    </Modal>
  );
}
