-- PRODUCTION SCHEMA, 2026-11-20 — paying a sub by card through JobFlex (lib/subPay; owner: "keep Ramp and let the user
-- just pay subs with a regular card", the company pays the card fee). Two new tables:
--   SubPayoutAccount — the sub's Stripe Express account on JobFlex's platform (one per sub per Stripe mode), set up
--                      once by the sub on Stripe's page, and whether it can take a payment yet;
--   SubCardPayment   — one card payment started from an invoice's panel: the Checkout session, the amount the sub
--                      gets, the retainage kept, the card fee and the total charged, and the payment it recorded.
-- Apply BEFORE the deploy that reads these.
-- Postgres (Neon).
--
-- ADDITIONS ONLY: two new tables with their indexes and foreign keys (ON DELETE CASCADE from Organization, Project,
-- Contractor and SubInvoice). No existing table or row is changed. Re-runnable: every statement guards itself.
--
-- Prisma names: quoted camelCase.

BEGIN;

CREATE TABLE IF NOT EXISTS "SubPayoutAccount" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "contractorId" TEXT NOT NULL,
    "livemode" BOOLEAN NOT NULL,
    "stripeAccountId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ONBOARDING',
    "detailsSubmitted" BOOLEAN NOT NULL DEFAULT false,
    "payoutsEnabled" BOOLEAN NOT NULL DEFAULT false,
    "transfersActive" BOOLEAN NOT NULL DEFAULT false,
    "dueWords" TEXT,
    "readyAt" TIMESTAMP(3),
    "linkSentAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "SubPayoutAccount_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "SubCardPayment" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "contractorId" TEXT NOT NULL,
    "quoteId" TEXT NOT NULL,
    "invoiceId" TEXT NOT NULL,
    "stripeAccountId" TEXT NOT NULL,
    "livemode" BOOLEAN NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "heldCents" INTEGER NOT NULL DEFAULT 0,
    "feeCents" INTEGER NOT NULL,
    "totalCents" INTEGER NOT NULL,
    "stripeSessionId" TEXT,
    "paymentIntentId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "paymentId" TEXT,
    "createdById" TEXT,
    "paidAt" TIMESTAMP(3),
    "disputedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "SubCardPayment_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "SubPayoutAccount_stripeAccountId_key" ON "SubPayoutAccount"("stripeAccountId");
CREATE INDEX IF NOT EXISTS "SubPayoutAccount_organizationId_idx" ON "SubPayoutAccount"("organizationId");
CREATE UNIQUE INDEX IF NOT EXISTS "SubPayoutAccount_contractorId_livemode_key" ON "SubPayoutAccount"("contractorId", "livemode");
CREATE UNIQUE INDEX IF NOT EXISTS "SubCardPayment_stripeSessionId_key" ON "SubCardPayment"("stripeSessionId");
CREATE INDEX IF NOT EXISTS "SubCardPayment_invoiceId_idx" ON "SubCardPayment"("invoiceId");
CREATE INDEX IF NOT EXISTS "SubCardPayment_organizationId_status_idx" ON "SubCardPayment"("organizationId", "status");
CREATE INDEX IF NOT EXISTS "SubCardPayment_paymentIntentId_idx" ON "SubCardPayment"("paymentIntentId");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'SubPayoutAccount_organizationId_fkey') THEN
    ALTER TABLE "SubPayoutAccount" ADD CONSTRAINT "SubPayoutAccount_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'SubPayoutAccount_contractorId_fkey') THEN
    ALTER TABLE "SubPayoutAccount" ADD CONSTRAINT "SubPayoutAccount_contractorId_fkey" FOREIGN KEY ("contractorId") REFERENCES "Contractor"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'SubCardPayment_organizationId_fkey') THEN
    ALTER TABLE "SubCardPayment" ADD CONSTRAINT "SubCardPayment_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'SubCardPayment_projectId_fkey') THEN
    ALTER TABLE "SubCardPayment" ADD CONSTRAINT "SubCardPayment_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'SubCardPayment_contractorId_fkey') THEN
    ALTER TABLE "SubCardPayment" ADD CONSTRAINT "SubCardPayment_contractorId_fkey" FOREIGN KEY ("contractorId") REFERENCES "Contractor"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'SubCardPayment_invoiceId_fkey') THEN
    ALTER TABLE "SubCardPayment" ADD CONSTRAINT "SubCardPayment_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "SubInvoice"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

COMMIT;
