import { z } from "zod";

export const proposalAcceptanceSchema = z.object({
  name: z.string().trim().min(1, "Enter your full name to accept the proposal.").max(120, "Use 120 characters or fewer.").regex(/\p{L}/u, "Enter your name, including at least one letter."),
  /** The papers the page showed beside the Accept button (lib/companyDocs) — the ids of the terms, warranty and
   *  policies the client is agreeing to. The accept route refuses when the proposal now carries one they were not shown. */
  documents: z.array(z.string().regex(/^[A-Za-z0-9_-]{1,64}$/)).max(40).optional(),
});
