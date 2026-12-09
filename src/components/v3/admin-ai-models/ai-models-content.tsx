"use client";

// ADMIN → AI MODELS (2026-11-25). OpenAI shuts down the models JobFlex was built on between Jan 6 and Feb 26, 2027.
// On top: the next last day, what the main AI runs on, where the switch stands. Then the switch — the model before /
// the new one for platform admins only / the new one for everyone — with the one-cent check of the new model beside
// it. Then the four groups of use: what stops, the day, what each runs on today, what it moves to, and whether this
// server's OpenAI key may call the replacement (asked of the API on every load; free).
//
// A model's name is shown here and nowhere a contractor can see (owner, 2026-11-21: "Don't show it to users").

import { useRef, useState, useTransition, type ReactNode } from "react";
import { Chip, KpiStrip, Seg, cx, useReveal, type Tone } from "@/components/v3/admin-influencers/admin-ui";
import ui from "@/components/v3/admin-influencers/admin-ui.module.css";
import { hearNewVoice, loadAiModels, runAiModelCheck, setAiModelSwitch, setAiVoiceSwitch, type HeardVoice } from "@/actions/aiModels";
import type { VoiceMode } from "@/lib/sdk/speechShared";
import { pictureModelFor, readableDate, type NewMainModel, type SwitchMode } from "@/lib/sdk/openaiModels";
import type { Access, AiModelsView, GroupView, ProbeResult } from "@/lib/sdk/modelReport";
import s from "./ai-models.module.css";

const MODE_LABEL: Record<SwitchMode, string> = { before: "Model before", admins: "New model — only platform admins", everyone: "New model — everyone" };
const MODEL_WORDS: Record<NewMainModel, string> = {
  "gpt-6-luna": "The replacement OpenAI names for today's model. Much cheaper to run.",
  "gpt-6.1-sol": "The family's larger model. About today's cost.",
};

const daysWords = (days: number) => (days < 0 ? `${-days} day${days === -1 ? "" : "s"} ago` : days === 0 ? "today" : `${days} day${days === 1 ? "" : "s"} left`);
const when = (iso: string) => new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const cents = (c: number) => (c <= 0 ? "no charge" : c < 0.1 ? "under 0.1¢" : `${c.toFixed(1)}¢`);

const ACCESS: Record<Access, { tone: Tone; text: string }> = {
  yes: { tone: "ok", text: "this account can use it" },
  no: { tone: "bad", text: "this account cannot use it yet" },
  unknown: { tone: "mute", text: "OpenAI did not say" },
};

function Group({ g, extra }: { g: GroupView; extra?: ReactNode }) {
  return (
    <section className="card rv" data-ai-group={g.id}>
      <div className={cx("card-head", ui.cardHead)}>
        <div className="card-titles">
          <div className="card-title">{g.name}</div>
          <div className="card-sub">{g.uses}</div>
        </div>
        <Chip tone={g.state.tone}>{g.state.text}</Chip>
      </div>
      <div className={s.when} data-ai-days={g.days}>
        <b>Shut down {readableDate(g.date)}</b>
        <span className={cx(s.days, g.days <= 21 && s.daysSoon)}>{daysWords(g.days)}</span>
      </div>
      <p className={s.pad}>
        <b>If nothing is done:</b> {g.ifNothing}
      </p>
      <div className={cx(ui.tbl, s.tbl)} role="table" aria-label={`${g.name}: what runs on what`}>
        <div className={cx(ui.tr, ui.th, s.cols)} role="row">
          <span role="columnheader">What</span>
          <span role="columnheader">Runs on today</span>
          <span role="columnheader">Stops</span>
          <span role="columnheader">Moves to</span>
        </div>
        {g.rows.map((r) => (
          <div className={cx(ui.tr, s.cols)} role="row" key={`${r.what}-${r.model}`}>
            <span role="cell" data-l="What">
              {r.what}
            </span>
            <span role="cell" data-l="Runs on today" className={s.model}>
              {r.model}
            </span>
            <span role="cell" data-l="Stops">
              {r.ends ? readableDate(r.ends) : <em className={s.stays}>Staying</em>}
            </span>
            <span role="cell" data-l="Moves to" className={s.model}>
              {r.to ?? "—"}
            </span>
          </div>
        ))}
      </div>
      <ul className={s.targets} aria-label="The new models, and whether this account can use them">
        {g.targets.map((t) => (
          <li key={t.model} data-ai-target={t.model} data-access={t.access}>
            <span className={s.model}>{t.model}</span>
            <Chip tone={ACCESS[t.access].tone}>{ACCESS[t.access].text}</Chip>
          </li>
        ))}
      </ul>
      {g.note ? <p className={cx(s.pad, s.note)}>{g.note}</p> : null}
      {extra}
    </section>
  );
}

const VOICE_LABEL: Record<VoiceMode, string> = { admins: "Only platform admins", everyone: "Everyone" };

/** THE SPEAKING VOICE (2026-12-09, lib/sdk/speech): who hears the new voice, and one real sentence of it to hear. */
function VoiceControls({ view, onView }: { view: AiModelsView; onView: (v: AiModelsView) => void }) {
  const [mode, setMode] = useState<VoiceMode>(view.voice.mode);
  const [busy, setBusy] = useState<"save" | "hear" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [heard, setHeard] = useState<Extract<HeardVoice, { ok: true }> | null>(null);
  const [, start] = useTransition();
  const go = (what: "save" | "hear", fn: () => Promise<void>) => {
    setBusy(what);
    setError(null);
    setSaved(null);
    start(async () => {
      try {
        await fn();
      } catch {
        setError("That did not go through. Check the connection and try again.");
      } finally {
        setBusy(null);
      }
    });
  };
  const save = () =>
    go("save", async () => {
      const got = await setAiVoiceSwitch({ mode });
      if (!got.ok) return setError(got.error);
      onView(got.view);
      setMode(got.view.voice.mode);
      setSaved(got.view.voice.mode === "everyone" ? "Saved. Everyone hears the new voice now." : "Saved. Platform admins hear the new voice; everyone else the old one until Jan 6.");
    });
  const hear = () =>
    go("hear", async () => {
      const got = await hearNewVoice({});
      if (!got.ok) return setError(got.error);
      setHeard(got);
      try {
        await new Audio(`data:${got.type};base64,${got.audio}`).play();
      } catch {
        /* the player below plays it on a tap */
      }
    });
  return (
    <div className={s.pad} data-ai-voice data-voice-mode={view.voice.mode}>
      <div className={s.field}>
        <div className={s.label}>Who hears the new voice</div>
        <Seg<VoiceMode> label="Who hears the new voice" value={mode} onChange={setMode} options={(["admins", "everyone"] as const).map((m) => ({ value: m, label: VOICE_LABEL[m] }))} />
      </div>
      <div className={s.actions}>
        <button className="btn btn-accent" type="button" onClick={save} disabled={busy !== null || mode === view.voice.mode} data-ai-voice-save>
          {busy === "save" ? "Saving…" : "Save"}
        </button>
        <button className={cx("btn", ui.btnGhost)} type="button" onClick={hear} disabled={busy !== null || !view.key} data-ai-voice-hear>
          {busy === "hear" ? "Making it…" : "Hear the new voice (costs under 1 cent)"}
        </button>
        <span className={s.sub} data-ai-voice-set>
          {view.voice.at ? `Set to “${VOICE_LABEL[view.voice.mode]}” by ${view.voice.by ?? "an admin"}, ${when(view.voice.at)}.` : "Never changed: platform admins hear the new voice, everyone else the old one."} On Jan 6 everyone moves by itself.
        </span>
      </div>
      {error ? (
        <p className={s.error} role="alert" data-ai-voice-error>
          {error}
        </p>
      ) : null}
      {saved ? (
        <p className={s.done} role="status" data-ai-voice-saved>
          {saved}
        </p>
      ) : null}
      {heard ? (
        <div className={s.results} data-ai-voice-heard data-model={heard.model}>
          <div className={s.label}>
            {heard.model} · {(heard.ms / 1000).toFixed(1)} s · {cents(heard.cents)}
            {heard.asWritten !== null ? ` · ${Math.round(heard.asWritten * 100)}% of the words read as written` : ""}
          </div>
          <audio controls src={`data:${heard.type};base64,${heard.audio}`} />
          {heard.said ? <p className={s.sub}>What it said, written down: “{heard.said}”</p> : null}
        </div>
      ) : null}
    </div>
  );
}

export function AiModelsContent({ initial }: { initial: AiModelsView | null }) {
  const rootRef = useRef<HTMLDivElement>(null);
  useReveal(rootRef);
  const [view, setView] = useState(initial);
  const [mode, setMode] = useState<SwitchMode>(initial?.switch.mode ?? "before");
  const [model, setModel] = useState<NewMainModel>(initial?.switch.model ?? "gpt-6-luna");
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [results, setResults] = useState<{ model: NewMainModel; rows: ProbeResult[] } | null>(null);
  const [busy, setBusy] = useState<"save" | "check" | "load" | null>(null);
  const [, start] = useTransition();

  const run = (what: "save" | "check" | "load", fn: () => Promise<void>) => {
    setBusy(what);
    setError(null);
    setSaved(null);
    start(async () => {
      try {
        await fn();
      } catch {
        setError("That did not go through. Check the connection and try again.");
      } finally {
        setBusy(null);
      }
    });
  };

  const reload = () =>
    run("load", async () => {
      const got = await loadAiModels();
      if (!got.ok) return setError(got.error);
      setView(got.view);
    });

  if (!view) {
    return (
      <div ref={rootRef} className={s.root} data-ai-models>
        <div className="page-head rv">
          <div>
            <div className="page-kicker">Platform · Setup</div>
            <h1 className="page-title">AI models</h1>
          </div>
        </div>
        <p className={s.error} role="alert">
          {error ?? "The figures could not be read."}
        </p>
        <div className={s.actions}>
          <button className="btn" type="button" onClick={reload} disabled={busy !== null}>
            {busy === "load" ? "Reading…" : "Try again"}
          </button>
        </div>
      </div>
    );
  }

  const sw = view.switch;
  const changed = mode !== sw.mode || model !== sw.model;
  const next = [...view.groups].filter((g) => g.days >= 0).sort((a, b) => a.days - b.days)[0] ?? view.groups[0];
  const mainAccess = view.groups.find((g) => g.id === "main")?.targets.find((t) => t.model === model)?.access ?? "unknown";

  const save = () =>
    run("save", async () => {
      const got = await setAiModelSwitch({ mode, model });
      if (!got.ok) return setError(got.error);
      setView(got.view);
      setMode(got.view.switch.mode);
      setModel(got.view.switch.model);
      setSaved(
        got.view.switch.mode === "before"
          ? `Saved. Everyone runs on ${got.view.base}.`
          : got.view.switch.mode === "admins"
            ? `Saved. Platform admins now run on ${got.view.switch.model}; everyone else stays on ${got.view.base}.`
            : `Saved. Everyone now runs on ${got.view.switch.model}.`,
      );
    });

  const check = () =>
    run("check", async () => {
      const got = await runAiModelCheck({ model });
      if (!got.ok) return setError(got.error);
      setResults({ model, rows: got.results });
    });

  const passed = results ? results.rows.filter((r) => r.ok).length : 0;
  const spent = results ? results.rows.reduce((a, r) => a + r.cents, 0) : 0;

  return (
    <div ref={rootRef} className={s.root} data-ai-models data-switch={sw.mode}>
      <div className="page-head rv">
        <div>
          <div className="page-kicker">Platform · Setup</div>
          <h1 className="page-title">AI models</h1>
          <p className={s.hint}>
            OpenAI is shutting down the models JobFlex was built on, between Jan 6 and Feb 26, 2027. This page shows what runs on what and how many days are left, and it moves the main AI to the new model: for you first, then for
            everyone.
          </p>
        </div>
      </div>

      {!view.key ? (
        <p className={s.error} role="alert">
          This server has no OpenAI key, so nothing could be asked of OpenAI.
        </p>
      ) : null}
      {error ? (
        <p className={s.error} role="alert" data-ai-error>
          {error}
        </p>
      ) : null}

      <KpiStrip
        cols={4}
        cells={[
          { label: `Next shutdown · ${readableDate(next.date)}`, value: daysWords(next.days), tone: next.days <= 21 ? "bad" : "warn" },
          { label: "The main AI runs on", value: sw.mode === "everyone" ? sw.model : view.base },
          { label: "The new model", value: sw.model },
          { label: "The switch", value: sw.mode === "before" ? "Model before" : sw.mode === "admins" ? "Only admins" : "Everyone", tone: sw.mode === "everyone" ? "ok" : undefined },
        ]}
      />

      <section className="card rv" data-ai-switch>
        <div className={cx("card-head", ui.cardHead)}>
          <div className="card-titles">
            <div className="card-title">The main AI: try the new model, then move everyone</div>
            <div className="card-sub">Every estimator, Smart Proposal, SmartHelp, the inbox, and reading photos and plans.</div>
          </div>
        </div>
        <ol className={s.steps}>
          <li>
            <b>Check the new model.</b> Three small real requests, to see that OpenAI accepts what JobFlex sends it.
          </li>
          <li>
            <b>Choose “only platform admins” and save.</b> Then use JobFlex as you always do: an estimate, a proposal, a SmartHelp question, a photo. Every contractor stays on {view.base}.
          </li>
          <li>
            <b>When it is as good, choose “everyone”.</b> One click brings the model before back.
          </li>
        </ol>

        <div className={s.field}>
          <div className={s.label}>Who gets the new model</div>
          <Seg<SwitchMode> label="Who gets the new model" value={mode} onChange={setMode} options={(["before", "admins", "everyone"] as const).map((m) => ({ value: m, label: MODE_LABEL[m] }))} />
        </div>
        <div className={s.field}>
          <div className={s.label}>Which new model</div>
          <Seg<NewMainModel> label="Which new model" value={model} onChange={setModel} options={(["gpt-6-luna", "gpt-6.1-sol"] as const).map((m) => ({ value: m, label: m }))} />
          <p className={s.sub}>
            {MODEL_WORDS[model]} Pictures would be read by {pictureModelFor(model)}. <Chip tone={ACCESS[mainAccess].tone}>{ACCESS[mainAccess].text}</Chip>
          </p>
        </div>

        <div className={s.actions}>
          <button className="btn btn-accent" type="button" onClick={save} disabled={busy !== null || !changed} data-ai-save>
            {busy === "save" ? "Saving…" : "Save the switch"}
          </button>
          <button className={cx("btn", ui.btnGhost)} type="button" onClick={check} disabled={busy !== null || !view.key} data-ai-check>
            {busy === "check" ? "Checking…" : "Check the new model (costs under 1 cent)"}
          </button>
          <span className={s.sub} data-ai-set>
            {sw.at ? `Set to “${MODE_LABEL[sw.mode]}” by ${sw.by ?? "an admin"}, ${when(sw.at)}.` : "Never changed: everyone runs on the model before."} A change reaches every server within 30 seconds.
          </span>
        </div>
        {saved ? (
          <p className={s.done} role="status" data-ai-saved>
            {saved}
          </p>
        ) : null}

        {results ? (
          <div className={s.results} data-ai-results data-passed={passed}>
            <div className={s.label}>
              {results.model}: {passed} of {results.rows.length} passed · {cents(spent)} spent
            </div>
            <ul>
              {results.rows.map((r) => (
                <li key={r.id} data-ai-probe={r.id} data-ok={r.ok ? "yes" : "no"}>
                  <Chip tone={r.ok ? "ok" : "bad"}>{r.ok ? "Passed" : "Failed"}</Chip>
                  <span>
                    <b>{r.name}</b> <span className={s.model}>{r.model}</span>
                    <span className={s.how}>
                      {r.detail} · {(r.ms / 1000).toFixed(1)} s
                    </span>
                  </span>
                </li>
              ))}
            </ul>
            {passed < results.rows.length ? <p className={s.sub}>A failed line is OpenAI&apos;s own answer. Send a picture of this box and nothing needs to be switched until it is fixed.</p> : null}
          </div>
        ) : null}
      </section>

      {view.groups.map((g) => (
        <Group g={g} key={g.id} extra={g.id === "voice" ? <VoiceControls view={view} onView={setView} /> : null} />
      ))}

      <div className={s.actions}>
        <button className={cx("btn", ui.btnGhost)} type="button" onClick={reload} disabled={busy !== null} data-ai-reload>
          {busy === "load" ? "Asking OpenAI…" : "Ask OpenAI again"}
        </button>
        <span className={s.sub}>Asked {when(view.at)}. The dates were read on OpenAI&apos;s own list on Nov 13 and Nov 24, 2026.</span>
      </div>
    </div>
  );
}
