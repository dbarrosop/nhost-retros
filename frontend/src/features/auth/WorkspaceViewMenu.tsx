import { Link } from "@tanstack/react-router";
import { rememberView } from "../../lib/view";

/** One click switch between the participant and facilitator views. Accounts
 * that can only participate have nothing to switch, so they see nothing. */
export function WorkspaceViewMenu({
  facilitating,
  canSwitch,
  inPlace = false,
}: {
  facilitating: boolean;
  canSwitch: boolean;
  /** Stay on this page and only change what it shows. */
  inPlace?: boolean;
}) {
  if (!canSwitch) return null;
  if (inPlace)
    return (
      <nav className="view-switch" aria-label="View">
        {(["participant", "facilitator"] as const).map((view) => (
          <button
            key={view}
            type="button"
            className="view-switch-option"
            aria-current={(view === "facilitator") === facilitating ? "true" : undefined}
            onClick={() => rememberView(view)}
          >
            {view === "participant" ? "Participant" : "Facilitator"}
          </button>
        ))}
      </nav>
    );
  return (
    <nav className="view-switch" aria-label="View">
      <Link
        className="view-switch-option"
        to="/workspace"
        aria-current={!facilitating ? "true" : undefined}
      >
        Participant
      </Link>
      <Link
        className="view-switch-option"
        to="/facilitate"
        aria-current={facilitating ? "true" : undefined}
      >
        Facilitator
      </Link>
    </nav>
  );
}
