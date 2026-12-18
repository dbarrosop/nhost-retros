import { Link } from "@tanstack/react-router";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ActionIcon } from "../../components/IconButton";
import { ParticipantAvatar } from "../../components/ParticipantAvatar";
import { useAuth } from "../../lib/auth";
import { readFailed, useRetroQuery } from "../../lib/retro-api";
import { useFacilitating } from "../../lib/view";
import { useGrouping } from "../ai/grouping";
import { RetroChat } from "../ai/RetroChat";
import { type AnswersResult, addAnswer, answersQuery, type SharedAnswer } from "../answers/api";
import { useImprovements } from "../improvements/Improvements";
import type { Question } from "../sessions/api";
import { ConfirmAction, useChange } from "../sessions/controls";
import { CardInput } from "./CardInput";
import { useGroupChanges, useTopics } from "./groups";
import { ImprovementsWall } from "./ImprovementsWall";
import { TopicWall } from "./TopicWall";
import { WallBar } from "./WallBar";
import { WallCard } from "./WallCard";
import { WallEmpty } from "./WallEmpty";

const improvementsTab = "improvements";

/** The retro as a wall: a tab per question, everyone's cards grouped by person,
 * and one input at the bottom to add yours. */
export function Wall({
  sessionId,
  name,
  questions,
  ended,
  readOnly,
}: {
  sessionId: string;
  name: string;
  questions: Question[];
  ended: boolean;
  readOnly: boolean;
}) {
  const facilitator = useFacilitating(useAuth().session?.user?.roles);
  const [tab, setTab] = useState(questions[0]?.id ?? improvementsTab);
  const improvementCount = (
    useImprovements(sessionId).data?.retroSessions[0]?.improvements ?? []
  ).filter((item) => !item.movedToSessionId).length;
  const active = questions.find((question) => question.id === tab);
  const [top, setTop] = useState(0);

  // Full screen below the app header; the wall scrolls, not the page.
  useLayoutEffect(() => {
    const measure = () =>
      setTop(document.querySelector(".site-header")?.getBoundingClientRect().bottom ?? 0);
    measure();
    window.addEventListener("resize", measure);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("resize", measure);
      document.body.style.overflow = overflow;
    };
  }, []);

  return (
    <div className="wall" style={{ top }}>
      <header className="wall-top">
        <div className="wall-title">
          <div className="wall-name">
            <h1 id="session-title" tabIndex={-1}>
              {name}
            </h1>
            {/* Active is the normal state; only an ended retro gets a tag. */}
            {ended && <span className="wall-ended-tag">Ended</span>}
          </div>
          <div className="wall-tabs" role="tablist" aria-label="Questions">
            {questions.map((question, index) => (
              <QuestionTab
                key={question.id}
                question={question}
                number={index + 1}
                selected={tab === question.id}
                onSelect={() => setTab(question.id)}
              />
            ))}
            {questions.length > 0 && (
              <button
                type="button"
                role="tab"
                id={`tab-${improvementsTab}`}
                aria-selected={tab === improvementsTab}
                aria-controls="wall-panel"
                className="wall-tab"
                title="What can we do to improve?"
                onClick={() => setTab(improvementsTab)}
              >
                <span className="wall-tab-text">Improvements</span>
                {/* Everything on this retro's list, carried ones included. */}
                {!!improvementCount && <span className="count-badge">{improvementCount}</span>}
              </button>
            )}
          </div>
          {facilitator && (
            <Link
              className="secondary-button wall-edit"
              to="/facilitate/$sessionId"
              params={{ sessionId }}
            >
              <ActionIcon name="edit" />
              Edit retro
            </Link>
          )}
        </div>
      </header>
      {questions.length === 0 ? (
        <div className="wall-empty">
          <h2>No questions yet</h2>
          <p className="field-hint">
            {ended
              ? "No questions were added to this session."
              : "Your facilitator hasn’t added any questions yet."}
          </p>
        </div>
      ) : active ? (
        <QuestionWall key={active.id} question={active} ended={ended} readOnly={readOnly} />
      ) : (
        <ImprovementsWall sessionId={sessionId} readOnly={readOnly} />
      )}
    </div>
  );
}

const revealQuestion = `mutation RevealQuestion($id: uuid!, $revealed: Boolean!) {
  updateRetroQuestions(where: {id: {_eq: $id}}, _set: {revealed: $revealed}) { affected_rows }
}`;

/** Facilitator switch: show everyone's answers to this question, or hide them again. */
function RevealToggle({ on, onChange }: { on: boolean; onChange: (on: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      className="reveal-toggle"
      onClick={() => onChange(!on)}
    >
      <span className="reveal-toggle-track" aria-hidden="true">
        <span className="reveal-toggle-thumb" />
      </span>
      Reveal answers
    </button>
  );
}

/** What a participant sees while others are still writing. */
function Waiting({ empty }: { empty: boolean }) {
  return (
    <div className="wall-waiting" role="status">
      <span className="wall-waiting-dots" aria-hidden="true">
        <span />
        <span />
        <span />
      </span>
      <strong>{empty ? "Write your answers below" : "Waiting for everyone"}</strong>
      <span>
        Only you can see your cards. Everyone's answers show up when the facilitator reveals them.
      </span>
    </div>
  );
}

function useAnswers(questionId: string) {
  return useRetroQuery<AnswersResult>("user", ["answers", questionId], answersQuery, {
    questionId,
  });
}

function QuestionTab({
  question,
  number,
  selected,
  onSelect,
}: {
  question: Question;
  number: number;
  selected: boolean;
  onSelect: () => void;
}) {
  // Same cache as the wall, so the count follows the cards as they arrive.
  const count = useAnswers(question.id).data?.retroAnswers.length;
  return (
    <button
      type="button"
      role="tab"
      id={`tab-${question.id}`}
      aria-selected={selected}
      aria-controls="wall-panel"
      className="wall-tab"
      title={question.text}
      onClick={onSelect}
    >
      {/* Short label; the full question is the big title below (and the hover). */}
      <span className="wall-tab-text">Question {number}</span>
      <span className="sr-only">: {question.text}</span>
      {!!count && <span className="count-badge">{count}</span>}
    </button>
  );
}

type Group = { id: string; name: string; email?: string; answers: SharedAnswer[] };

function QuestionWall({
  question,
  ended,
  readOnly,
}: {
  question: Question;
  ended: boolean;
  readOnly: boolean;
}) {
  const me = useAuth().session?.user;
  const query = useAnswers(question.id);
  const locked = ended || readOnly || query.isError || query.isPending;
  const facilitating = useFacilitating(me?.roles);
  // Answers stay private while people write (David's design): each person sees
  // only their own until the facilitator reveals the question (Rui, 2026-12-17).
  // The server enforces it; the Participant view of a facilitator mirrors it.
  const shown = ended || !!question.revealed;
  const hidden = !shown && !facilitating;
  const live = useTopics(question.id, facilitating, shown);
  const topics = useHeldWhileGrouping(question.id, live);
  const changes = useGroupChanges(question.id);
  const reveal = useChange("facilitator");
  // The toggle moves at once; the server catches up.
  const [revealing, setRevealing] = useState<boolean>();
  const revealedNow = revealing ?? !!question.revealed;
  // Let go once the refreshed question agrees, so the switch never flicks back.
  useEffect(() => {
    if (revealing === !!question.revealed) setRevealing(undefined);
  }, [revealing, question.revealed]);
  const answers = (query.data?.retroAnswers ?? []).filter(
    (answer) => !hidden || answer.author?.id === me?.id,
  );
  const hasTopics = !hidden && (topics.data?.retroTopics.length ?? 0) > 0;
  // Grouped means by topic; Ungroup goes back to people (Rui, 2026-12-14).
  const view = hasTopics ? "topic" : "person";
  // Facilitators group at any time, also after the retro ends, with the assistant.
  const canGroup = facilitating && query.isSuccess && topics.isSuccess;
  // One group per person, in the order they first wrote; yours always first.
  const groups = new Map<string, Group>();
  for (const answer of answers) {
    const id = answer.author?.id ?? "unknown";
    const group = groups.get(id) ?? {
      id,
      name: answer.author?.displayName || answer.author?.email || "Someone",
      email: answer.author?.email,
      answers: [],
    };
    group.answers.push(answer);
    groups.set(id, group);
  }
  const list = [...groups.values()].sort(
    (a, b) => Number(b.id === me?.id) - Number(a.id === me?.id),
  );
  return (
    <>
      <div
        className="wall-scroll"
        id="wall-panel"
        role="tabpanel"
        aria-labelledby={`tab-${question.id}`}
      >
        <div className="wall-question-bar">
          <h2 className="wall-question">{question.text}</h2>
          <div className="wall-question-tools">
            {facilitating && !ended && !readOnly && (
              <RevealToggle
                on={revealedNow}
                onChange={(on) => {
                  setRevealing(on);
                  reveal
                    .mutateAsync({
                      query: revealQuestion,
                      variables: { id: question.id, revealed: on },
                      field: "updateRetroQuestions",
                    })
                    .catch(() => setRevealing(undefined));
                }}
              />
            )}
            {canGroup && hasTopics && view === "topic" && (
              <ConfirmAction
                label="Ungroup"
                title="Ungroup all answers?"
                description="Every group for this question is removed. The answers stay on the board."
                onConfirm={() => changes.ungroup()}
              />
            )}
          </div>
        </div>
        {query.isPending && <p role="status">Loading cards…</p>}
        {query.isError && <p role="alert">{readFailed}</p>}
        {query.isSuccess && !hidden && list.length === 0 && (
          <WallEmpty
            title={locked ? "No answers" : "No answers yet"}
            text={
              locked
                ? "Nobody answered this question."
                : facilitating && !shown
                  ? "Answers show up here as people write. Only you can see them until you reveal them."
                  : "Be the first: write below and press Enter."
            }
          />
        )}
        {view === "topic" && topics.data ? (
          <TopicWall
            sessionId={question.sessionId}
            answers={answers}
            topics={topics.data}
            me={me?.id}
            locked={locked}
            canEdit={canGroup}
            changes={changes}
          />
        ) : (
          <div className="wall-groups">
            {list.map((group) => (
              <PersonGroup
                key={group.id}
                group={group}
                mine={group.id === me?.id}
                locked={locked}
              />
            ))}
          </div>
        )}
        {query.isSuccess && hidden && <Waiting empty={list.length === 0} />}
      </div>
      <WallInput
        question={question}
        locked={locked}
        ended={ended}
        facilitating={facilitating}
        failed={query.isError}
      />
    </>
  );
}

/** The card input plus the assistant: Facilitation for facilitators, Reflection
 * for everyone else, whose suggestion can fill the input. */
export function WallInput({
  question,
  locked,
  ended,
  facilitating,
  failed,
}: {
  question: Pick<Question, "id" | "sessionId" | "text">;
  locked: boolean;
  ended: boolean;
  facilitating: boolean;
  failed: boolean;
}) {
  // The version remounts the input with the assistant's suggestion.
  const [suggestion, setSuggestion] = useState({ text: "", version: 0 });
  const [typing, setTyping] = useState(false);
  return (
    <>
      {!locked && (
        <Composer
          key={suggestion.version}
          questionId={question.id}
          question={question.text}
          initial={suggestion.text}
          onTextChange={(text) => setTyping(!!text.trim())}
        />
      )}
      {facilitating ? (
        <RetroChat
          appRole="facilitator"
          sessionId={question.sessionId}
          questionId={question.id}
          disabled={failed}
        />
      ) : (
        !ended && (
          <RetroChat
            appRole="user"
            sessionId={question.sessionId}
            questionId={question.id}
            disabled={locked}
            draftBlocked={typing}
            onDraft={(text) => {
              if (typing || locked) return;
              setSuggestion(({ version }) => ({ text, version: version + 1 }));
              setTyping(true);
            }}
          />
        )
      )}
    </>
  );
}

function PersonGroup({ group, mine, locked }: { group: Group; mine: boolean; locked: boolean }) {
  const me = useAuth().session?.user?.id;
  return (
    <section
      className={`wall-group ${mine ? "mine" : ""}`}
      aria-label={mine ? "Your cards" : `${group.name}’s cards`}
    >
      <header className="wall-group-head" title={group.email}>
        <ParticipantAvatar name={group.name} userId={group.id} />
        <span className="wall-group-name">{mine ? "You" : group.name}</span>
      </header>
      {group.answers.map((answer) => (
        <WallCard key={answer.id} answer={answer} mine={mine} me={me} locked={locked} />
      ))}
    </section>
  );
}

/** The chat-style input at the bottom: type, press Enter, your card appears. */
export function Composer({
  questionId,
  question,
  initial = "",
  onTextChange,
}: {
  questionId: string;
  question: string;
  initial?: string;
  onTextChange?: (text: string) => void;
}) {
  const change = useChange("user");
  return (
    <WallBar>
      <CardInput
        label="Your answer"
        // The question itself, as a prompt: "What went well…"
        placeholder={`${question.trim().replace(/[?.!:…\s]+$/, "")}…`}
        submit="Add card"
        initial={initial}
        // Never focused on its own (Rui, 2026-12-14); only when the assistant
        // just put a draft in it.
        autoFocus={Boolean(initial)}
        big
        onTextChange={onTextChange}
        onSend={(text) =>
          change.mutateAsync({
            query: addAnswer,
            variables: { questionId, text },
            field: "insertRetroAnswers",
          })
        }
      />
    </WallBar>
  );
}

/** While the assistant groups this question, the board keeps showing what it
 * showed before, then switches to the finished groups in one go. */
function useHeldWhileGrouping(questionId: string, topics: ReturnType<typeof useTopics>) {
  const grouping = useGrouping(questionId);
  const [waiting, setWaiting] = useState(false);
  const held = useRef(topics.data);
  const { refetch } = topics;
  const was = useRef(false);
  useEffect(() => {
    if (grouping) {
      was.current = true;
      setWaiting(true);
      return;
    }
    if (!was.current) return;
    was.current = false;
    // Fetch the finished groups before letting go of the old view.
    let current = true;
    void refetch().finally(() => {
      if (current) setWaiting(false);
    });
    return () => {
      current = false;
    };
  }, [grouping, refetch]);
  const hold = grouping || waiting;
  if (!hold) held.current = topics.data;
  return hold ? { ...topics, data: held.current } : topics;
}
