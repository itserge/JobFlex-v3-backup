// ADMIN → AI MODELS (2026-11-25; owner chose "OpenAI switch" when told the models JobFlex runs on are shut down in
// January and February 2027). Platform admin only. The four groups of use with their last days, whether this
// server's key may call each replacement (asked of the API on every load — free), and the switch that moves the
// main AI: the model before / the new one for platform admins only / the new one for everyone.
import type { Metadata } from "next";
import { requirePlatformAdmin } from "@/lib/orgContext";
import { buildAiModelsView, type AiModelsView } from "@/lib/sdk/modelReport";
import { AiModelsContent } from "@/components/v3/admin-ai-models/ai-models-content";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
export const metadata: Metadata = { title: "JobFlex Admin · AI models", description: "The OpenAI models JobFlex runs on, the day each is shut down, and the switch to the new ones." };

export default async function AdminAiModelsPage() {
  await requirePlatformAdmin();
  const view: AiModelsView | null = await buildAiModelsView().catch((err) => {
    console.error("[admin/ai-models]", err instanceof Error ? err.message : err);
    return null;
  });
  return <AiModelsContent initial={view} />;
}
