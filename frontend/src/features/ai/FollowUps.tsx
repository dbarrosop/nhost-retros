import { useRef, useState } from "react";
import { flyTo } from "../../lib/fly";
import { addImprovement } from "../improvements/api";
import { useImprovements } from "../improvements/Improvements";
import { useChange } from "../sessions/controls";

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** The assistant's suggested follow-ups: the facilitator adds them one by one
 * or all at once (Rui, 2026-12-14). Already added ones say so. */
export function FollowUps({ sessionId, ideas }: { sessionId: string; ideas: string[] }) {
  const improvements = useImprovements(sessionId);
  const add = useChange("facilitator");
  const [adding, setAdding] = useState<string[]>([]);
  const [failed, setFailed] = useState(false);
  const existing = improvements.data?.retroSessions[0]?.improvements ?? [];
  const added = (idea: string) => existing.some((item) => same(item.text, idea));
  const left = ideas.filter((idea) => !added(idea));
  const box = useRef<HTMLDivElement>(null);

  // Each idea's dot flies from its Add button to the Improvements tab, like a
  // group's Add to improvements; Add all sends them one after another.
  function fly(list: string[]) {
    const tab = document.getElementById("tab-improvements");
    list.forEach((idea, index) => {
      const button = [...(box.current?.querySelectorAll("button[data-idea]") ?? [])].find(
        (element) => element.getAttribute("data-idea") === idea,
      );
      if (button) setTimeout(() => flyTo(button, tab), index * 120);
    });
  }

  async function save(list: string[]) {
    setFailed(false);
    fly(list);
    setAdding((prior) => [...prior, ...list]);
    try {
      for (const text of list)
        await add.mutateAsync({
          query: addImprovement,
          variables: { sessionId, text },
          field: "insertRetroImprovements",
        });
    } catch {
      setFailed(true);
    } finally {
      setAdding((prior) => prior.filter((idea) => !list.includes(idea)));
    }
  }

  return (
    <div className="retro-chat-followups" ref={box}>
      <p>Here are some follow-ups. Add the ones you want to Improvements.</p>
      <ul aria-label="Suggested follow-ups">
        {ideas.map((idea) => {
          const done = added(idea);
          const busy = adding.includes(idea);
          return (
            <li key={idea}>
              <span>{idea}</span>
              <button
                type="button"
                className="secondary-button"
                data-idea={idea}
                disabled={done || busy || !improvements.isSuccess}
                aria-label={done ? `Added: ${idea}` : `Add: ${idea}`}
                onClick={() => void save([idea])}
              >
                {done ? "Added" : busy ? "Adding…" : "Add"}
              </button>
            </li>
          );
        })}
      </ul>
      {failed && (
        <p role="alert" className="form-error">
          Couldn’t add it. Try again.
        </p>
      )}
      {left.length > 1 && (
        <button
          type="button"
          className="primary-link"
          disabled={adding.length > 0 || !improvements.isSuccess}
          onClick={() => void save(left)}
        >
          Add all
        </button>
      )}
    </div>
  );
}
