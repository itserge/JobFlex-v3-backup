// What JobFlex has on file about a company, for the desk — server only.
import { db } from "@/lib/db";
import { settingsOf } from "@/lib/bookingBook";
import { parseTradeTypes } from "@/lib/tradeTypes";
import { factsFor, type CompanyFacts } from "./profile";
import { parseDeskSettings } from "./shared";

function prettyPhone(raw: string | null): string | null {
  const d = (raw ?? "").replace(/\D/g, "");
  if (d.length === 11 && d.startsWith("1")) return `(${d.slice(1, 4)}) ${d.slice(4, 7)}-${d.slice(7)}`;
  if (d.length === 10) return `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}`;
  return raw?.trim() || null;
}

/**
 * `name` is the name callers hear: the desk's own (DeskSettings.sayName) when the owner set one, else the account's
 * business name. `accountName` is always the account's.
 */
export async function companyFacts(organizationId: string): Promise<(CompanyFacts & { accountName: string }) | null> {
  const [org, desk] = await Promise.all([
    db.organization.findUnique({
      where: { id: organizationId },
      select: { name: true, phone: true, address: true, website: true, timezone: true, slug: true, tradeTypesJson: true, bookingSettingsJson: true },
    }),
    db.syncState.findUnique({ where: { key: `aidesk:${organizationId}` }, select: { cursor: true } }).catch(() => null),
  ]);
  if (!org) return null;
  const booking = settingsOf(org);
  const sayName = desk ? parseDeskSettings(desk.cursor).sayName : "";
  const facts = factsFor({
    name: sayName || org.name,
    phone: prettyPhone(org.phone),
    address: org.address,
    website: org.website,
    trades: parseTradeTypes(org.tradeTypesJson),
    hours: booking.hours,
    services: booking.services.map((s) => ({ label: s.label, priceText: s.priceText })),
    bookingUrl: booking.enabled ? `https://www.jobflex.app/book/${org.slug}` : null,
    timezone: org.timezone,
  });
  return { ...facts, accountName: org.name };
}
