/** A small dot flies from one element to another (e.g. a group to the
 * Improvements tab), then the target pulses. Just the pulse when the person
 * prefers reduced motion. */
export function flyTo(from: Element, to: Element | null) {
  if (!to) return;
  const pulse = () => {
    to.classList.remove("fly-pulse");
    void (to as HTMLElement).offsetWidth;
    to.classList.add("fly-pulse");
    to.addEventListener("animationend", () => to.classList.remove("fly-pulse"), { once: true });
  };
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches || !Element.prototype.animate)
    return pulse();
  const a = from.getBoundingClientRect();
  const b = to.getBoundingClientRect();
  const dot = document.createElement("span");
  dot.className = "fly-dot";
  dot.setAttribute("aria-hidden", "true");
  dot.style.left = `${a.left + a.width / 2 - 7}px`;
  dot.style.top = `${a.top + a.height / 2 - 7}px`;
  document.body.append(dot);
  const dx = b.left + b.width / 2 - (a.left + a.width / 2);
  const dy = b.top + b.height / 2 - (a.top + a.height / 2);
  const animation = dot.animate(
    [
      { transform: "translate(0, 0) scale(1)", opacity: 1 },
      {
        transform: `translate(${dx * 0.55}px, ${dy * 0.55 - 70}px) scale(1.15)`,
        opacity: 1,
        offset: 0.55,
      },
      { transform: `translate(${dx}px, ${dy}px) scale(0.4)`, opacity: 0.5 },
    ],
    { duration: 700, easing: "cubic-bezier(0.45, 0, 0.25, 1)" },
  );
  animation.onfinish = () => {
    dot.remove();
    pulse();
  };
}
