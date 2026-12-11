// THE LOOK OF A KIND OF HVAC WORK (2026-12-10; the modern look of the HVAC workspace).
//
// Each of the nine kinds of work has one icon and one colour family, said once here, so the home's tile, the job's
// row in "My HVAC jobs" and the band on top of the job file always agree: cooling is blue, heating is warm, a job
// that is both is the two together, air is green, a repair is violet. Only a look — nothing reads it to decide.

import * as React from "react";
import { AirVent, Droplets, Fan, Flame, Repeat, Snowflake, ThermometerSnowflake, Wind, Wrench } from "lucide-react";
import type { JobKind } from "@/lib/hvac/jobs";

export type KindLook = {
  icon: React.ReactNode;
  /** The badge's colours (hvac-home.module.css `.tone-*`). */
  tone: "tone-blue" | "tone-warm" | "tone-mix" | "tone-green" | "tone-violet" | "tone-slate";
  /** The colour behind the tile's drawing (`.tile-*`). */
  tile: "tile-cool" | "tile-warm" | "tile-mix" | "tile-air" | "tile-tool";
  /** The glow in the corner of the job file's band (`.hero-*`). */
  hero: "hero-cool" | "hero-warm" | "hero-air" | "hero-tool";
};

export const KIND_LOOK: Record<JobKind, KindLook> = {
  "replace-system": { icon: <Fan />, tone: "tone-mix", tile: "tile-mix", hero: "hero-warm" },
  "replace-outdoor": { icon: <Snowflake />, tone: "tone-blue", tile: "tile-cool", hero: "hero-cool" },
  "replace-furnace": { icon: <Flame />, tone: "tone-warm", tile: "tile-warm", hero: "hero-warm" },
  "heat-pump-conversion": { icon: <Repeat />, tone: "tone-mix", tile: "tile-mix", hero: "hero-warm" },
  "water-heater": { icon: <Droplets />, tone: "tone-warm", tile: "tile-warm", hero: "hero-warm" },
  "add-ac": { icon: <ThermometerSnowflake />, tone: "tone-blue", tile: "tile-cool", hero: "hero-cool" },
  ductless: { icon: <AirVent />, tone: "tone-blue", tile: "tile-cool", hero: "hero-cool" },
  ducts: { icon: <Wind />, tone: "tone-green", tile: "tile-air", hero: "hero-air" },
  service: { icon: <Wrench />, tone: "tone-violet", tile: "tile-tool", hero: "hero-tool" },
};

/** A job whose kind is not one of the nine (an old estimate): the plain fan, in grey. */
export const PLAIN_LOOK: KindLook = { icon: <Fan />, tone: "tone-slate", tile: "tile-cool", hero: "hero-cool" };

export function kindLook(kind: string | null | undefined): KindLook {
  return (kind && (KIND_LOOK as Record<string, KindLook>)[kind]) || PLAIN_LOOK;
}
