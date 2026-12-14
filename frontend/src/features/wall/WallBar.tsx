import { type ReactNode, useEffect, useRef, useState } from "react";

/** The bottom input bar. It floats over the wall: cards scroll under it, and
 * while they do, it blurs them and gets a glowing top edge and a shadow, like
 * the dashboard's sticky headers (Rui, 2026-12-14). */
export function WallBar({ children }: { children: ReactNode }) {
  const bar = useRef<HTMLDivElement>(null);
  const [covering, setCovering] = useState(false);
  useEffect(() => {
    const panel = document.getElementById("wall-panel");
    const element = bar.current;
    if (!panel || !element) return;
    const check = () => {
      // Leave room so the last cards can scroll clear of the bar.
      panel.style.paddingBottom = `calc(${element.offsetHeight}px + 2rem)`;
      setCovering(panel.scrollHeight - panel.scrollTop - panel.clientHeight > 1);
    };
    check();
    panel.addEventListener("scroll", check, { passive: true });
    // Missing in test environments; scrolling still updates the bar there.
    const sizes = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(check);
    sizes?.observe(panel);
    sizes?.observe(element);
    for (const child of panel.children) sizes?.observe(child);
    return () => {
      panel.removeEventListener("scroll", check);
      sizes?.disconnect();
      panel.style.paddingBottom = "";
    };
  }, []);
  return (
    <div ref={bar} className="wall-composer" data-covering={covering || undefined}>
      {children}
    </div>
  );
}
