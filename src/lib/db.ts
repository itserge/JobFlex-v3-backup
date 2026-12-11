import { PrismaClient } from "@prisma/client";
import { withAccelerate } from "@prisma/extension-accelerate";
import { assertWriteAllowed } from "@/lib/trialLock";
import { assertDemoWrite, refuseInDemo } from "@/lib/demoLock";

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
};

const useAccelerate = process.env.DATABASE_URL?.startsWith("prisma://");

// NEON DROPS IDLE CONNECTIONS. On Vercel and on `npm run dev:pg` the first
// query after a pause can fail with `Error in PostgreSQL connection: Error {
// kind: Closed }` — the pooled socket was closed server-side and Prisma only
// notices on use. Everything upstream turned that into a generic failure: the
// login page showed "Auth error: Configuration" (2026-09-12, owner) because
// authorize() threw and Auth.js maps any non-client-safe error to that word.
// One retry on exactly that class of error fixes it; the reconnect is
// automatic on the second attempt. Nothing else is retried — a real query
// error is still a real error.
const CONNECTION_DROPPED = /kind: Closed|P1017|ECONNRESET|Connection terminated|server closed the connection|socket hang up|Connection reset by peer/i;
const droppedConnection = (e: unknown): boolean => CONNECTION_DROPPED.test(e instanceof Error ? e.message : String(e));

async function retryOnce<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (e) {
    if (!droppedConnection(e)) throw e;
    console.warn("[db] connection dropped, retrying once:", (e as Error).message.slice(0, 120));
    return run();
  }
}

function withReconnectRetry(client: PrismaClient): PrismaClient {
  return client.$extends({
    query: {
      $allModels: {
        $allOperations({ args, query }) {
          return retryOnce(() => query(args));
        },
      },
      $queryRaw({ args, query }) {
        return retryOnce(() => query(args));
      },
      $queryRawUnsafe({ args, query }) {
        return retryOnce(() => query(args));
      },
      $executeRaw({ args, query }) {
        return retryOnce(() => query(args));
      },
      $executeRawUnsafe({ args, query }) {
        return retryOnce(() => query(args));
      },
    },
  }) as unknown as PrismaClient;
}

/* A REQUEST THAT IS BEING TIMED (2026-12-02, lib/assistant/trace): an AI Operator request counts and times every
   query made on its behalf, whoever made it — the engine, a tool, the dashboard's own code a tool calls. The trace
   leaves one function on globalThis; it answers with the open trace's note-taker, or nothing. No import here (the
   trace imports this client), and for every other request the cost is one property read per query. */
type QueryTimer = (model: string | undefined, operation: string, ms: number) => void;
function queryTimer(): QueryTimer | undefined {
  const current = (globalThis as unknown as { __jobflexQueryTimer?: () => QueryTimer | undefined }).__jobflexQueryTimer;
  if (!current) return undefined;
  try {
    return current();
  } catch {
    return undefined;
  }
}

/* THE CARD-LESS TRIAL'S WRITE LOCK (2026-10-01). Past a card-less trial
   with no card, a server action may read but not write (lib/trialLock): the
   check is here, on the one client every action shares, so no action has to
   remember it. Outside a noted request it costs one header read per write.

   THE INVESTORS' LOOK-ONLY VISIT (2026-12-10, lib/demoLock) is refused here too, for the same reason: a guest of the
   demo company opens everything and changes nothing — every write of a guest's request, a raw statement included,
   whichever page, action or route it came from. A read costs one set lookup. */
function withTrialWriteLock(client: PrismaClient): PrismaClient {
  return client.$extends({
    query: {
      async $executeRaw({ args, query }) {
        await refuseInDemo();
        return query(args);
      },
      async $executeRawUnsafe({ args, query }) {
        await refuseInDemo();
        return query(args);
      },
      $allModels: {
        async $allOperations({ model, operation, args, query }) {
          await assertWriteAllowed(model, operation);
          await assertDemoWrite(model, operation, args);
          const timed = queryTimer();
          if (!timed) return query(args);
          const t0 = performance.now();
          try {
            return await query(args);
          } finally {
            timed(model, operation, performance.now() - t0);
          }
        },
      },
    },
  }) as unknown as PrismaClient;
}

export const db =
  globalForPrisma.prisma ??
  withTrialWriteLock(
    useAccelerate
      ? (new PrismaClient().$extends(withAccelerate()) as unknown as PrismaClient)
      : withReconnectRetry(
          new PrismaClient({
            log: process.env.NODE_ENV === "development" ? ["error", "warn"] : ["error"],
          }),
        ),
  );

// Cached on globalThis in EVERY environment. In production a warm serverless
// instance re-evaluates modules across invocations; without the global cache
// each one could mint a fresh PrismaClient (and its own connection pool)
// against Neon's connection ceiling.
globalForPrisma.prisma = db;
