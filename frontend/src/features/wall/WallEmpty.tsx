/** What a tab shows before anyone has written: a calm prompt pointing at the
 * input below, or a plain note once the retro can't take new cards. */
export function WallEmpty({ title, text }: { title: string; text: string }) {
  return (
    <div className="wall-empty-state" role="status">
      <svg
        className="wall-empty-icon"
        viewBox="0 0 48 48"
        width="48"
        height="48"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <rect x="8" y="10" width="22" height="16" rx="4" />
        <rect x="18" y="22" width="22" height="16" rx="4" />
        <path d="M23 29h12M23 33h7" />
      </svg>
      <p className="wall-empty-title">{title}</p>
      <p className="wall-empty-text">{text}</p>
    </div>
  );
}
