import { Link } from "@tanstack/react-router";

/** One click switch between the participant and facilitator views. Accounts
 * that can only participate have nothing to switch, so they see nothing. */
export function WorkspaceViewMenu({
  facilitating,
  canSwitch,
}: {
  facilitating: boolean;
  canSwitch: boolean;
}) {
  if (!canSwitch) return null;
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
