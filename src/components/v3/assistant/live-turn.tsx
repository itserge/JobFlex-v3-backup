"use client";
// A REQUEST AS IT HAPPENS (2026-11-22, lib/assistant/stream): under the person's own words, each look-up the moment
// it starts ("Checking · Projects overview") and a tick when it ends, a change's read-back the moment it is planned,
// and the answer's words as they are written — where "Working on it…" used to stand alone until everything was done.
// The phone's sheet and the desk panel share it; each hands it its own class names.
import { AudioLines, Check } from "lucide-react";
import { stepLine, type LiveTurn } from "@/lib/assistant/stream";

export interface LiveTurnClasses {
  /** the block */
  live: string;
  /** one step's line; `stepDone` is added when it ended */
  step: string;
  stepDone: string;
  /** the turning mark beside a step that is running */
  spin: string;
  /** a read-back just planned */
  early: string;
  /** the answer so far (the look of an answer's line) */
  words: string;
  /** "Working on it…" */
  working: string;
}

export function LiveTurnLines({ turn, classes: c }: { turn: LiveTurn | null; classes: LiveTurnClasses }) {
  const steps = turn?.steps ?? [];
  const cards = turn?.cards ?? [];
  const running = steps.some((s) => !s.done);
  return (
    <div className={c.live} role="status" data-operator-live>
      {steps.map((s) => (
        <p key={s.id} className={s.done ? `${c.step} ${c.stepDone}` : c.step} data-operator-step={s.done ? "done" : "running"}>
          {s.done ? <Check aria-hidden="true" /> : <span className={c.spin} aria-hidden="true" />}
          {stepLine(s)}
        </p>
      ))}
      {cards.map((a) => (
        <p key={a.id} className={c.early} data-operator-early>
          {a.readback}
        </p>
      ))}
      {turn?.words ? (
        <p className={c.words} data-operator-words>
          {turn.words}
        </p>
      ) : running ? null : (
        <p className={c.working}>
          <AudioLines aria-hidden="true" /> {cards.length ? "Reading it back…" : steps.length ? "Writing the answer…" : "Working on it…"}
        </p>
      )}
    </div>
  );
}
