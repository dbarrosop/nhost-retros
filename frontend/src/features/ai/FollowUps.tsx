import { useState } from "react";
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

  async function save(list: string[]) {
    setFailed(false);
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
    <div className="retro-chat-followups">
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
