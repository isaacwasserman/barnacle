<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://github.com/isaacwasserman/barnacle/raw/main/assets/readme-banner-dark.png">
  <img src="https://github.com/isaacwasserman/barnacle/raw/main/assets/readme-banner-light.png" alt="Barnacle">
</picture>

# Barnacle

**Embedded LLM observability for TypeScript apps. Langfuse-compatible.**

Barnacle is a [futonic](https://github.com/isaacwasserman/futonic) service. It runs in your application's process, keeps its tables in your database, and signs users in through your app's auth. You do not deploy a separate observability server.

- **Langfuse-compatible ingestion.** Point the official Langfuse SDK (`@langfuse/otel`; the tests use v6) at your app. Only the base URL and key pair change.
- **Langfuse-compatible read API.** Langfuse's public read endpoints (`/api/public/v2/observations`, `/api/public/v2/metrics`, `/api/public/projects`), plus endpoints for traces, sessions, and users. They accept the Langfuse key pair or a user who is signed in to the host.
- **User feedback.** Langfuse's scores API (`POST /api/public/scores`, `GET /api/public/v3/scores`, `DELETE /api/public/scores/{id}`) stores feedback on a trace, an observation, or a session. See [User feedback](#user-feedback).
- **React viewer.** One `<ObservabilityPortal>` component that you mount on a page of your app. It looks like a rack of studio hardware, with its own fonts, and it needs no Tailwind or theme setup in your app.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://github.com/isaacwasserman/barnacle/raw/main/assets/portal-dark.png">
  <img src="https://github.com/isaacwasserman/barnacle/raw/main/assets/portal-light.png" alt="The Barnacle portal: a trace waterfall with the details of one generation">
</picture>

## Usage

### 1. Install

```sh
npm install @barnacle/core
npm install @barnacle/drizzle   # optional: Drizzle schema
npm install @barnacle/react     # optional: React viewer
# or: pnpm add / bun add
```

### 2. Create the tables

Barnacle uses seven tables: `barnacle_traces`, `barnacle_observations`, `barnacle_scores` (see [User feedback](#user-feedback)), `barnacle_aliases` (see [Aliases](#aliases)), `barnacle_ingest_queue` (used only in [`queue` mode](#ingestion-modes)), and `barnacle_oauth_records` and `barnacle_oauth_identities` (used only by the [MCP server](#mcp-server)).

#### With Drizzle

If you're using Drizzle, just add our schema generator to your existing `schema.ts`, and let `drizzle-kit` make the migration:

```ts
// schema.ts
import * as pg from "drizzle-orm/pg-core";
import { generateBarnacleSchema } from "@barnacle/drizzle";

export const {
  barnacleTraces, barnacleObservations, barnacleIngestQueue, barnacleAliases,
  barnacleOauthRecords, barnacleOauthIdentities,
} = generateBarnacleSchema("pg", pg);
```

#### Without Drizzle

With other tools, use the SQL files in the package:

- `@barnacle/core/migrations/sqlite.sql`
- `@barnacle/core/migrations/postgres.sql`
- `@barnacle/core/migrations/mysql.sql`

#### Postgres search indexes (optional)

On Postgres, `@barnacle/core/migrations/postgres-search-indexes.sql` adds `pg_trgm` and GIN indexes for trace search and tag filters. On 200k traces, they make a search on name, user id or session id about 40x faster, and a tag filter about 50x faster. Run the file after `postgres.sql`. With Drizzle, run `drizzle-kit generate --custom --name barnacle-search-indexes` and paste the file into the new migration, because the Drizzle schema cannot declare these indexes. `drizzle-kit push` can drop indexes that are not in the schema, so use migrations.

#### Upgrading to the live timeline

The [live timeline](#live-timeline) reads traces by `updated_at`, so the schema has a new index on `barnacle_traces (updated_at)`. With Drizzle, generate a migration. Without Drizzle, run the statement for your database:

```sql
-- Postgres (CONCURRENTLY does not block ingestion; run it outside a transaction)
CREATE INDEX CONCURRENTLY IF NOT EXISTS barnacle_traces_updated_at_idx ON barnacle_traces (updated_at);
-- SQLite
CREATE INDEX IF NOT EXISTS barnacle_traces_updated_at_idx ON barnacle_traces (updated_at);
-- MySQL
ALTER TABLE barnacle_traces MODIFY updated_at varchar(255) NOT NULL, ADD INDEX barnacle_traces_updated_at_idx (updated_at);
```

### 3. Create the service

```ts
// barnacle.ts
import { createBarnacle } from "@barnacle/core";
import { betterAuth } from "@barnacle/core/identity";
import { auth } from "./auth"; // your better-auth instance
import { pool } from "./db";

export const barnacle = createBarnacle({
  database: { connection: pool, provider: "pg" },
  // The public URL of the mount. Its path is the handler's base path.
  baseUrl: "https://your.app/api/observability",
  // Who the user is. See "Sign-in" below for other auth libraries.
  identity: betterAuth(auth, { signInUrl: "/login" }),
  config: {
    apiKey: {
      publicKey: process.env.LANGFUSE_PUBLIC_KEY!,
      secretKey: process.env.LANGFUSE_SECRET_KEY!,
    },
    // Optional. All signed-in users can read the data when you omit it.
    // Gets the identity from `identity`. It decides access for the portal and for MCP.
    canAccess: (identity) => identity.claims.emailVerified === true && !!identity.email?.endsWith("@acme.com"),
    // Optional. Turns on the MCP server. See "MCP server" below.
    mcp: { secret: process.env.BARNACLE_MCP_SECRET! },
    // Optional. Used only when the SDK sends no cost for a generation. See "Cached tokens" below.
    modelPrices: [{ match: /^claude-sonnet-5-5/, inputPerToken: 2e-6, outputPerToken: 1e-5 }],
    // Optional. Limits maximum size of an ingest payload after decompression.
    maxIngestionBytes: 10 * 1024 * 1024,
    // Optional. See "Ingestion modes" below. Default { mode: "inline" }.
    ingestion: { mode: "buffer", flushIntervalMs: 1000, maxBufferedSpans: 50_000 },
    // Optional. See "Live timeline" below. `false` turns it off.
    live: { intervalMs: 2000, windowMs: 15 * 60_000, maxRows: 20, idleMs: 60_000, transport: "sse" },
    // Optional. Limits on read queries (read API, MCP, live timeline). Ingestion has no limit.
    reads: { maxConnections: 4, statementTimeoutMs: 10_000 },
    // Optional. Size limits on requests, stored values and responses. See "Size limits" below.
    limits: { maxRequestBytes: 1024 * 1024, maxValueBytes: 1024 * 1024, maxResponseBytes: 32 * 1024 * 1024 },
  },
  // Optional. Passes your own logging functions.
  logger: { info, warn, error, debug },
});
```

#### Ingestion modes

| Mode | What it does | Use it when |
| --- | --- | --- |
| `{ mode: "inline" }` (default) | Each request writes its spans before it answers. Highest latency and lowest throughput. | You want the easiest setup, for example on a serverless host. |
| `{ mode: "queue" }` | Each request stores its spans in `barnacle_ingest_queue` and answers. A worker or a cron job writes them in batches. | You want better throughput on any host. On a serverless host, drain the queue from a cron job. |
| `{ mode: "buffer", flushIntervalMs?, maxBufferedSpans? }` | Each request keeps its spans in memory and answers at once. A timer writes them every `flushIntervalMs` (default 1000), or sooner when `maxBufferedSpans` (default 50,000) is reached. | You run a long-lived server and want the lowest latency and highest throughput. |

### 4. Mount the handler

```ts
import { barnacle } from "./barnacle";

// The base path comes from `baseUrl`. Without `baseUrl`, pass createHandler({ basePath }).
const handler = barnacle.createHandler();

// Mount on a catch-all route matching the base path.
// For example, in Next.js:
export const GET = (request: Request) => handler.handle(request);
export const POST = GET;
```

### 5. Write queued and buffered spans

Skip this step in `inline` mode.

#### `queue` mode on a long-running server

```ts
// server.ts (or wherever your framework places code that runs once at startup)
import { barnacle } from "./barnacle";

const worker = barnacle.ingestion.startWorker({ pollIntervalMs: 500 });

process.on("SIGTERM", async () => {
  await worker.stop();
  process.exit(0);
});
```

#### `queue` mode on a serverless host

```ts
// cron.ts (or wherever your framework places cron jobs)
import { barnacle } from "./barnacle";

export const cron = async () => {
  await barnacle.ingestion.drain({ timeLimitMs: 25_000 });
}
```

#### `buffer` mode

The timer writes the buffer while the server runs. Drain it on shutdown, or the spans that are not written yet are lost:

```ts
// server.ts (or wherever your framework places code that runs once at startup)
import { barnacle } from "./barnacle";

process.on("SIGTERM", async () => {
  await barnacle.ingestion.drain();
  process.exit(0);
});
```

### 6. Send traces

Choose the setup by where your AI calls run.

#### From the same server (recommended)

If your app runs on the same server process as Barnacle (which is the recommended way to use it), use `createInProcessSpanExporter` from `@barnacle/core/otel`. This OpenTelemetry span exporter gives each batch of spans directly to the handler, in memory, rather than sending it over the network:

- No HTTP request leaves the process, so export does not depend on DNS, TLS certificates, or a public base URL.
- No `LANGFUSE_*` environment variables are necessary. The exporter uses the key pair you gave to `createBarnacle`.
- Spans go through the same authentication, size limit, and ingestion mode as spans from a remote SDK.

```sh
npm install ai @ai-sdk/otel @opentelemetry/sdk-node @opentelemetry/sdk-trace-base @opentelemetry/core @opentelemetry/otlp-transformer
```

```ts
// instrumentation.ts
import { createInProcessSpanExporter } from "@barnacle/core/otel";
import { OpenTelemetry } from "@ai-sdk/otel";
import { NodeSDK } from "@opentelemetry/sdk-node";
import { BatchSpanProcessor } from "@opentelemetry/sdk-trace-base";
import { registerTelemetry } from "ai";
import { barnacle } from "./barnacle";

const exporter = createInProcessSpanExporter({
  handler: barnacle.createHandler(),
  basePath: "/api/observability",
  apiKey: { publicKey: process.env.LANGFUSE_PUBLIC_KEY!, secretKey: process.env.LANGFUSE_SECRET_KEY! },
});

const sdk = new NodeSDK({
  spanProcessors: [new BatchSpanProcessor(exporter)],
});

sdk.start();

registerTelemetry(new OpenTelemetry());
```

Tip: use `new OpenTelemetry({ providerMetadata: true })` to keep the provider's raw usage in each span, for example Anthropic's 5-minute and 1-hour cache-write counts. The AI SDK leaves it out by default.

#### From a different server (Langfuse compatible)

Instrument your application using the Langfuse SDK, the same way you would for Langfuse Cloud. Simply set the base URL to your Barnacle mount path.

Below is an example using the Vercel AI SDK. Find more examples in the [Langfuse Documentation](https://langfuse.com/docs/observability/sdk/instrumentation).

```sh
npm install ai @langfuse/vercel-ai-sdk @langfuse/otel "@opentelemetry/sdk-node@>=0.202.0 <0.300.0"
```

```sh
# .env
LANGFUSE_BASE_URL=https://your-app.example.com/api/observability
LANGFUSE_PUBLIC_KEY=pk-lf-...
LANGFUSE_SECRET_KEY=sk-lf-...
```

```ts
// instrumentation.ts
import { registerTelemetry } from "ai";
import { LangfuseSpanProcessor } from "@langfuse/otel";
import { LangfuseVercelAiSdkIntegration } from "@langfuse/vercel-ai-sdk";
import { NodeSDK } from "@opentelemetry/sdk-node";

const sdk = new NodeSDK({
  spanProcessors: [new LangfuseSpanProcessor()],
});

sdk.start();

registerTelemetry(new LangfuseVercelAiSdkIntegration());
```

### 7. Show the portal

```tsx
import { ObservabilityPortal } from "@barnacle/react";

export default function ObservabilityPage() {
  return <ObservabilityPortal baseUrl="/api/observability" />;
}
```

#### Timeline view

The **Timeline** section (`#/timeline`) shows traces on a time axis. By default it is live: it shows the traces of the last `windowMs` and scrolls, with now at its right edge. It has one row for each session, user, or trace name (**Group by**). A trace clip takes its color from the trace name: each new name gets the least used color, and the portal saves the choice in `localStorage`. Traces that run at the same time get separate full-height lanes, so all of them show. Unfold a row to see the observations of each trace in view directly under the trace, colored by type, with an icon for each type and a space between traces. A trace stays open, up to the now line, until its root span arrives (or for 5 minutes without changes). Row names, trace names, and preview titles show their [aliases](#aliases).

- **Find** filters the traces with the [search syntax](#search-syntax); **?** shows the syntax.
- The **Group** knob sets the rows: session, user, or name.
- The **Rows** switch: **Sticky** keeps each row in its place until it is idle for `idleMs` and a newer row waits. **Newest** always shows the rows with the latest activity.
- The **Errors** switch puts rows with errors first; **Recent** sorts by activity only. **P** pins a row, so it always stays.
- A clip label stays at the visible start of its clip.
- Click a row name, a trace, or an observation to see a small copy of its page: for a trace or an observation, a dense summary, the trace's tracks, and the inspector of the selected track (the clicked observation first); for a session, a dense summary and its traces, where the selected trace shows its input and output. On a phone the preview is a drawer from the bottom. The preview reads the trace again when it changes. Its **Open** key, and the user and session links in it, open the page in a new tab. In the preview of an observation with children, **Unfold** shows the children under it (a ▸ on the clip marks these observations).
- Drag the right edge of the name column to change its width. The portal saves the width in `localStorage`.
- The fader above the row names sets the time on screen, from 10 seconds to `windowMs`. A pinch on the timeline (two fingers, or a trackpad pinch) also zooms, toward the point under the pinch. A pinch away from the right edge stops the timeline at that point; a pinch at the right edge keeps it following now.
- Drag the timeline, or scroll it sideways, to look back in time. The timeline then stops at that time, and the ruler shows clock times. Scroll back to the right edge, or push **Now**, to follow now again.
- **Go to** goes to any date and time: the timeline centers on it and marks it with a dashed line. The URL keeps it (`at`), so you can share the link. While you look back, the field shows the middle of the view, and **Now** beside it goes back to now.

Before the live window, the timeline shows history: the rows with traces nearest the middle of the view. It reads them again when you pan or zoom past what it has, and live requests stop until you go back to now. The **Rows** counter then counts the rows in that read.

The **Range** knob sits in the filter row of the Overview, Traces, Sessions, and Users sections. The Timeline has no **Range** knob: it has its own time controls. The **Environment** selector shows above the sections only when there are two or more environments.

The portal uses the server's `config.live.transport`: an SSE stream, or a poll each `intervalMs`. A hidden page stops all live requests, and goes on from its cursor when it shows again.

#### Styling

The portal has its own look: a rack of studio hardware, with brushed-metal panels, keys, knobs, switches, LEDs, and glass displays. It does not change with your app's theme. Import its stylesheet once:

```ts
import "@barnacle/react/styles.css";
```

Import it from JavaScript, or from a CSS file that Tailwind does not process. If you `@import` it in your Tailwind entry file, `@tailwindcss/postcss` does not correct the font URLs, and the fonts do not load.

The stylesheet is precompiled, so your app does not need Tailwind. All of its rules apply only inside the portal's `.barnacle-hw` root, and it does not change the rest of the page. It includes the portal's fonts (Sixtyfour, Atkinson Hyperlegible Next, Red Hat Mono, DSEG7 Classic, and Doto, each under the SIL Open Font License), so the portal makes no requests to font hosts.

The keys, knobs, and switches get their light and depth from a WebGL2 canvas. A key on a glass display is flat, as a part of the display, and shows its state with a lit fill. Without WebGL2, the portal draws them with CSS only. With `prefers-reduced-motion`, the portal does not animate.

The portal has a dark theme and a light theme. By default it follows the system setting, and a switch in its header lets the user change the theme. The portal saves that choice in `localStorage`. To set the theme from your app, for example to follow your own theme setting, pass `theme`. The switch is then hidden:

```tsx
<ObservabilityPortal baseUrl="/api/observability" theme="light" />
```

To change a color or a font, set a `--hw-*` variable. A `.barnacle-hw` rule changes both themes; a `.barnacle-hw[data-theme="light"]` or `.barnacle-hw[data-theme="dark"]` rule changes one:

```css
.barnacle-hw {
  --hw-face: #2a3340;
  --hw-font-silk: "IBM Plex Sans", sans-serif;
}
```

The main variables are:

- Panels: `--hw-room`, `--hw-face`, `--hw-face-hi`, `--hw-face-lo`, `--hw-rail`, `--hw-seam`, `--hw-steel`, `--hw-steel-hi`, `--hw-steel-lo`.
- Print on the panels: `--hw-silk`, `--hw-silk-dim`, `--hw-silk-accent`.
- Glass displays: `--hw-glass`, `--hw-glass-hi`, `--hw-glass-row`, `--hw-glass-line`, `--hw-glass-ink`, `--hw-glass-dim`, `--hw-glow`, `--hw-lcd-bg`, `--hw-lcd-ink`.
- Keys: `--hw-key-hi`, `--hw-key-lo`, `--hw-key-ink`.
- LEDs: `--hw-led-green`, `--hw-led-amber`, `--hw-led-red`, `--hw-led-blue`.
- Data colors: `--hw-volume`, `--hw-cost`, `--hw-warning`, `--hw-error`.
- Trace name colors on the live timeline: `--hw-name-0` to `--hw-name-7`.
- Fonts: `--hw-font-silk`, `--hw-font-mono`, `--hw-font-seg`, `--hw-font-dot`.

## Read API

Each read endpoint accepts one of these:

- The key pair as `Authorization: Basic base64(publicKey:secretKey)`, the same as Langfuse Cloud. Langfuse API clients work without changes.
- A user who is signed in to the host, as the `identity` provider reads the request. The user must pass `canAccess`.

Without either, the answer is `401`. A signed-in user that `canAccess` refuses gets `403`.

### Sign-in

Barnacle does not read your auth library. You pass an identity provider as `identity`, and it tells Barnacle who sent a request: `{ subject, email?, name?, claims }`. `canAccess(identity)` then decides access, for the portal and for [MCP](#mcp-server). Without `identity`, only the key pair can read.

```ts
import { betterAuth, session } from "@barnacle/core/identity";
import { oidc } from "@barnacle/core/oidc"; // needs `oauth4webapi`

// better-auth in the same process. `claims` holds the better-auth user, with your additional fields.
betterAuth(auth, { signInUrl: "/login" });

// Any other auth in the same process (Clerk, NextAuth, custom).
session({
  identify: async (request) => toIdentity(await getUser(request)),
  refresh: async (subject) => toIdentity(await findUser(subject)), // null when the user was removed; needed for MCP
  signInUrl: "/login",
});

// A remote OpenID Connect host. Barnacle mounts `<basePath>/auth/callback` and keeps an encrypted session cookie.
oidc({
  issuer: "https://id.example.com",
  clientId: "barnacle",
  clientSecret: process.env.OIDC_CLIENT_SECRET!,
  baseUrl: "https://your.app/api/observability",
  secret: process.env.BARNACLE_COOKIE_SECRET!, // 32+ characters
});
```

`GET <basePath>/signin?returnTo=…` sends the browser to the host's sign-in page, and the portal links to it when the user is not signed in. Only a same-origin `returnTo` is kept. If your auth lets users sign in with an email that is not verified, check the verification claim (for better-auth, `identity.claims.emailVerified`) before you trust `identity.email`.

### Langfuse endpoints

These match Langfuse's public read API.

| Endpoint | Returns |
| --- | --- |
| `GET /api/public/projects` | One project, `barnacle`. |
| `GET /api/public/v2/observations` | Observations, newest first, with cursor pagination (`limit` max 1000, `cursor`, `meta.cursor`). `fields` selects field groups: `core`, `basic`, `time`, `io`, `metadata`, `model`, `usage`, `prompt`, `metrics`, `trace_context` (default `core,basic`). Filters: `name`, `userId`, `sessionId`, `type`, `traceId`, `level`, `parentObservationId`, `isRootObservation`, `environment` (repeatable), `fromStartTime`, `toStartTime`, `version`, and `filter` (a JSON array of `{ type, column, operator, value, key? }` conditions, combined with AND). A `filter` condition replaces the query parameter on the same column; a `startTime` condition replaces both `fromStartTime` and `toStartTime`. |
| `GET /api/public/v3/scores` | Scores, newest first, with cursor pagination (`limit` max 100, default 50; `cursor`, `meta.cursor`). The core fields always come back; `fields` adds the groups `details`, `subject`, and `annotation`. Filters (comma-separated lists): `id`, `name`, `source`, `dataType`, `environment`, `traceId`, `sessionId`, `observationId` (needs `traceId`), `value` (needs one `dataType`), `valueMin` and `valueMax` (need `dataType=NUMERIC`), `fromTimestamp` (inclusive), and `toTimestamp` (exclusive). A filter on `experimentId`, `configId`, `queueId`, or `authorUserId` returns no scores. See [User feedback](#user-feedback). |
| `GET /api/public/v2/metrics` | Aggregates. `query` is JSON: `{ view, dimensions, metrics, filters, timeDimension, fromTimestamp, toTimestamp, orderBy, config }`. Aggregations: `sum`, `avg`, `count`, `min`, `max`, `p50`, `p75`, `p90`, `p95`, `p99`, `histogram`. Each result row has the dimensions, `time_dimension`, and `<aggregation>_<measure>`. |

Barnacle has no prompts or bookmarks. Fields for them are `null` or `false`. The `countScores` metrics measure is `0`, because it does not count scores yet.

The `observations` metrics view has the Langfuse dimensions (`environment`, `type`, `name`, `level`, `version`, `tags`, `release`, `traceName`, `traceRelease`, `traceVersion`, `providedModelName`, `promptName`, `promptVersion`, `isRootObservation`, `startTimeMonth`) and measures (`count`, `latency`, `streamingLatency`, `inputTokens`, `outputTokens`, `totalTokens`, `outputTokensPerSecond`, `tokensPerSecond`, `inputCost`, `outputCost`, `totalCost`, `timeToFirstToken`, `countScores`). Barnacle also has a `traces` view: dimensions `environment`, `name`, `release`, `version`, `level`, `tags`, `timestampMonth`; measures `count`, `latency`, `observationCount`, `inputTokens`, `outputTokens`, `totalTokens`, `totalCost`, `uniqueUsers`, `uniqueSessions`. Grouping by an id (`id`, `traceId`, `userId`, `sessionId`, `parentObservationId`) returns `400`.

### Barnacle endpoints

Barnacle adds endpoints on top of what Langfuse provides.

| Endpoint | Returns |
| --- | --- |
| `GET /api/public/v2/traces` | Trace summaries. Also takes `q` ([search syntax](#search-syntax)), `name`, `userId`, `sessionId`, `release`, `version`, `tags` (repeatable; all must match), and `orderBy` (`<field>.<asc\|desc>`; fields `timestamp`, `name`, `userId`, `sessionId`, `latency`, `totalCost`, `totalTokens`, `observationCount`). |
| `GET /api/public/v2/traces/:id` | A trace with all its observations. |
| `GET /api/public/export/traces` | A JSON file of the traces that the `GET /v2/traces` filters select, oldest first, each with its observations. See [Trace export](#trace-export). |
| `GET /api/public/v2/sessions` | Sessions. `q` matches session or user id. |
| `GET /api/public/v2/sessions/:id` | A session with its traces, inputs, and outputs. |
| `GET /api/public/v2/users` | Users. `q` matches user id. |
| `GET /api/public/v2/live` | The [live timeline](#live-timeline): a snapshot, or the changes after `since`. |
| `GET /api/public/v2/live/stream` | The live timeline as server-sent events. |

Lists return `{ data, meta: { page, limit, totalItems, totalPages }, aliases }` and take `page`, `limit` (max 1000), `fromTimestamp`, `toTimestamp`, and `environment` (repeatable). A list's `aliases` are the [aliases](#aliases) whose target is an id in `data` (trace id and name, user id, session id). `GET /traces/:id` also returns `aliases`: those whose target is a token or a whole string value in the trace or its observations, inputs and outputs included. `GET /sessions/:id` does the same for its traces. They return at most 100, longest target first.

### Live timeline

The live endpoints return the traces that arrived in the last `windowMs`, grouped in rows by `groupBy`: `session` (default), `user`, or `name`. Traces without a value for that field share the row `~none`. They do not return inputs or outputs. A trace has `ended: true` when its root span (the observation without a parent) has arrived; until then it can still change.

- `GET /api/public/v2/live` without `since` returns a snapshot: the traces of the `maxRows` rows with the latest activity. With `since` (the `cursor` of the last response), it returns only the traces and observations that changed after it. Merge them by id.
- `GET /api/public/v2/live?from=<ISO>&to=<ISO>` returns a snapshot of that time range in the past, at most `windowMs` long: the traces that run in part in the range, of the `maxRows` rows with traces nearest its middle. It reads through the `timestamp` index (at most `rankSample` traces to rank the rows) and finds traces that start up to `windowMs` before `from`. `activeRows` is the number of rows in that sample. There are no deltas for a range, and `since` cannot go with `from` and `to`.
- `GET /api/public/v2/live/stream` sends a `snapshot` event, then a `delta` event when traces change. Each event id is a cursor, so a client that reconnects with `Last-Event-ID` gets the changes it missed. The server closes the stream after `streamMs`.

Both take `q` ([search syntax](#search-syntax)), `environment` (repeatable), `groupBy`, `errorsFirst=1` (rows with errors come first), and `keys` (repeatable: the rows on screen or pinned; a snapshot always includes them). One response holds at most `maxTraces` traces and `maxObservations` observations (at most `maxObservationsPerTrace` for each trace). When more changed, `truncated` is `true`, and the changes of `keys` rows come first. A delta that would be truncated comes back as a new snapshot (`snapshot: true`), so no change is lost. `activeRows` is the number of rows with traces in the window, on screen or not; the server counts it again after `countIntervalMs` or more. A snapshot ranks rows by the newest `rankSample` traces in the window. Each response has `aliases`: the [aliases](#aliases) of its row keys and of the names, user ids and session ids of its traces (a delta has only those of its changes, so merge them by `target`). `q` searches the raw values, not the aliases.

The server reads the database at most once per `intervalMs` for each filter and set of rows, however many viewers poll or stream, and live reads share the [read limits](#read-limits). These limits apply in each server process: with several processes, each one reads and caches on its own.

A view ends `maxViewMs` after its snapshot, so a tab left open does not read forever. Then a poll answers `410` and a stream sends an `end` event; the client reads a new snapshot to go on. A stream does not buffer events for a client that does not read: it skips them, and the next event holds all changes since the last one the client read. A faster poll gets the last result. `transport` tells the portal how to get updates: `sse` for a long-lived server, `poll` for a serverless host, where a long request costs money and stops at the time limit. New traces appear after `intervalMs`, plus `flushIntervalMs` in `buffer` mode, or the time until the next drain in `queue` mode.

`config.live` options:

| Option | Default | What it does |
| --- | --- | --- |
| `intervalMs` | 2000 | Time between reads of new traces. |
| `windowMs` | 15 min | How far back the timeline goes. |
| `maxRows` | 20 | Most rows on the timeline. |
| `idleMs` | 60 000 | A row idle for this long can give its place to a new row. |
| `transport` | `"sse"` | `sse` or `poll`. |
| `maxKeys` | `2 * maxRows` | Most rows in `keys` or `expand`. |
| `maxTraces` | 500 | Most traces in one response. |
| `maxObservationsPerTrace` | 200 | Most observations of one trace in a response. |
| `maxObservations` | 20 000 | Most observations in one response. |
| `maxRowSummaries` | 100 | Most row summaries in one response. |
| `rankSample` | 2000 | Most newest traces a snapshot reads to rank rows. |
| `overlapMs` | 5000 | How far before its cursor a delta reads, for late commits. |
| `streamMs` | 5 min | When the server closes a stream. |
| `heartbeatMs` | 15 000 | How often a quiet stream sends a comment. |
| `countIntervalMs` | 60 000 | Shortest time between counts of active rows. |
| `maxCountIntervalMs` | 5 min | Longest time between counts of active rows. |
| `countCostFactor` | 50 | After a count that took `d` ms, the next waits at least `countCostFactor * d` ms. |
| `maxViewMs` | 30 min | How long a view gets updates after its snapshot. |
| `maxCachedReads` | 256 | Most cached reads in one process. |

### Read limits

Read queries have low priority. The read API, MCP and the live timeline share `config.reads.maxConnections` connections (default 4) in each process, so ingestion always finds free connections. Ingestion has no limit. On Postgres and MySQL, a read query stops after `config.reads.statementTimeoutMs` (default 10 000 ms) and the request answers `503`. SQLite has no statement timeout. Rate limits are the host's job.

### Size limits

`config.limits` keeps one large request, value or response from using too much memory. The limits apply in each process.

| Option | Default | What it does |
| --- | --- | --- |
| `maxRequestBytes` | 1 MiB | Largest request body on every endpoint but ingestion (ingestion has `maxIngestionBytes`). A larger body answers `413`. |
| `maxValueBytes` | 1 MiB | Largest stored input, output, metadata or model parameters value, as JSON. Ingestion stores a larger value as `{"barnacle.cut": {"bytes": <size>, "preview": "<start of the JSON text>"}}`. |
| `maxStringBytes` | 16 KiB | Largest stored name, model, status message or tag. Ingestion cuts a longer one and adds `…`. User ids, session ids and environments are stored whole, so that lookups and filters match them. |
| `maxResponseBytes` | 32 MiB | Largest JSON response. `GET /v2/traces/:id`, `GET /v2/sessions/:id` and `GET /v2/observations` stop adding items before it. Any other larger response answers `400`. |
| `maxTraceObservations` | 5000 | Most observations in `GET /v2/traces/:id`. |
| `maxSessionTraces` | 500 | Most traces in `GET /v2/sessions/:id`. |
| `maxExportBytes` | 1 GiB | Largest file from `GET /export/traces`. |

When a limit stops a list, `GET /v2/traces/:id` sets `observationsTruncated: true`, `GET /v2/sessions/:id` sets `tracesTruncated: true` (its counts and totals still include all traces), and `GET /v2/observations` returns fewer items than `limit` with a `meta.cursor` for the rest.

### Trace export

`GET /api/public/export/traces` takes the filters of `GET /v2/traces` (not `page`, `limit` or `orderBy`) and streams one JSON file: `{"data": [trace, ...], "truncated": false}`. Each trace has its `metadata` and all its `observations`. The server reads about 8 MiB of rows at a time, and only when the client has taken the last batch, so memory stays small at any export size. Each batch is one read query under the [read limits](#read-limits). The file stops before `maxExportBytes` and then says `"truncated": true`. A file that does not parse was cut by a failed download.

### Search syntax

`q` on `GET /traces` is a Lucene-style query, for example `level:ERROR AND model:sonnet AND latency:>2000`.

- A word without a field matches the trace id, or part of the name, user id, or session id.
- `field:value` matches one field. Use `AND`, `OR`, `NOT` (or `-`), and parentheses to combine terms.
- Number and date fields take `:>`, `:>=`, `:<`, `:<=`, and ranges such as `cost:[0.01 TO 0.1]`.
- An unknown field gets `400`. Text that is not a valid query is a plain free-text search.

| Field | Matches |
| --- | --- |
| `id`, `user`, `session`, `env`, `release`, `version` | The exact value |
| `name` | Part of the trace name |
| `tag` | A trace that has the tag |
| `level` | `DEFAULT`, `WARNING`, or `ERROR` |
| `input`, `output`, `metadata` | Text in the JSON |
| `model` | A trace with a generation whose model name contains the value |
| `timestamp` | Start time, for example `timestamp:>2026-01-01` |
| `latency` | Latency in ms |
| `tokens`, `observations` | Total tokens, observation count |
| `cost` | Total cost in USD |

### Typed client

```ts
import { createBarnacleClient } from "@barnacle/core/client";

const client = createBarnacleClient({ baseURL: "/api/observability", credentials: "include", throw: true });
const page = await client("/api/public/v2/traces", { query: { q: "level:ERROR", limit: "20" } });
```

The module also exports the types of the results, such as `TraceDetail`, `SessionDetail`, and `Score`.

### MCP server

`POST <basePath>/mcp` is a read-only MCP server (Streamable HTTP, stateless). It is off until you set `mcp` in the config; without it, the path answers `404`.

Barnacle is the OAuth 2.1 authorization server for MCP clients, and your app stays the identity provider. MCP clients register themselves (dynamic client registration), and the user signs in through `identity` and allows the client on a consent page. Barnacle then issues an access token that works only for `<basePath>/mcp`. The key pair and the session cookie get `401`.

```ts
createBarnacle({
  // ...
  baseUrl: "https://your.app/api/observability", // required for MCP
  identity: betterAuth(auth, { signInUrl: "/login" }), // needs refresh(); betterAuth and oidc have it
  config: {
    // ...
    mcp: {
      secret: process.env.BARNACLE_MCP_SECRET!, // 32+ characters; keep it stable
      accessTokenTtl: 3600, // optional, seconds; default 1 hour
      refreshTokenTtl: 2592000, // optional, seconds; default 30 days
    },
  },
});
```

MCP needs `baseUrl` and an identity provider with `refresh()`; without them, `createBarnacle` throws.

`canAccess(identity)` runs when the user allows a client and again at each token refresh, after the identity provider's `refresh(subject)`. A user who was removed from your app, or who `canAccess` now refuses, loses access within one access-token lifetime. Access tokens are opaque, and Barnacle stores only their hashes.

Barnacle serves the OAuth endpoints under `<basePath>/oauth` and the protected resource metadata (RFC 9728) at `<basePath>/.well-known/oauth-protected-resource/mcp`. A request without a valid token gets `401` with `WWW-Authenticate: Bearer resource_metadata="…"`, which MCP clients follow. Some clients look for metadata at the root of your app (`/.well-known/oauth-protected-resource<basePath>/mcp` and `/.well-known/oauth-authorization-server<basePath>/oauth`): send `/.well-known/*` to the same handler, and it answers them.

The OAuth server runs on Node only (it uses `oidc-provider`), not on edge runtimes.

The server has one tool, `query`: `{ target, id?, params? }`. `target` is `observations`, `metrics`, `traces`, `trace`, `sessions`, `session`, or `users`. `params` holds the query parameters of that read endpoint; for `metrics` it is the metrics query object. The tool returns the endpoint's JSON.

```json
{ "mcpServers": { "barnacle": { "type": "http", "url": "https://your.app/api/observability/mcp" } } }
```

## Aliases

Trace data identifies users, sessions, and other records by id. Give an id a readable name with `registerAlias`:

```ts
await barnacle.registerAlias({
  target: "8f14e45f-ea8e-4b2d-9c1a-3b5e1f0a2d7c", // the text to replace
  alias: "Ada Lovelace",
  url: "https://admin.acme.com/users/8f14e45f", // optional
  metadata: { plan: "pro", email: "ada@acme.com" }, // optional
});
```

A second call with the same `target` replaces its alias, URL, and metadata. A target has at most 255 characters. It matches a whole token (a run of letters, digits, and `_.@-`) or a whole string value, so `user-1` does not match inside `user-10`. Barnacle skips blobs (strings of 1 KB or more with no whitespace, such as base64) and reads only the first 64 KB of each string. The portal shows `Ada Lovelace (8f14e45f-…)` wherever the target appears: ids, inputs, outputs, and metadata. The alias is underlined. Hover shows `metadata`, and a click opens `url` in a new tab.

## User feedback

Barnacle stores user feedback as Langfuse scores. Send feedback from your server, because the key pair must not go to the browser:

```ts
import { LangfuseClient } from "@langfuse/client";

const langfuse = new LangfuseClient({ publicKey, secretKey, baseUrl: "https://your.app/api/observability" });

langfuse.score.create({
  id: `${traceId}-feedback`, // optional; send the same id again to change the feedback
  traceId,
  observationId, // optional: feedback on one generation or tool call of the trace
  name: "user-feedback",
  value: 1, // with dataType BOOLEAN: 1 or 0
  dataType: "BOOLEAN", // NUMERIC (default for numbers), BOOLEAN, CATEGORICAL (default for strings), or TEXT
  comment: "Wrong answer", // optional
});
await langfuse.score.flush();
```

A score is on a `traceId` (with an optional `observationId`) or on a `sessionId`. The trace does not need to exist yet. `POST /api/public/scores` takes an array and answers `202`, or `207` with `{ accepted, rejected, errors }` when some scores are not valid. One score object (the older form) answers `200` with `{ id }`, or `400`. The body limit is `maxIngestionBytes`. Barnacle has no datasets, score configs, or annotation queues, so a score with `datasetRunId`, `configId`, `queueId`, or source `ANNOTATION` is rejected. `DELETE /api/public/scores/{id}` deletes a score. Both need the key pair. Read scores with [`GET /api/public/v3/scores`](#langfuse-endpoints).

In the portal, **Scores** lists every score, newest first, with a filter by name; a click opens the trace, observation, or session it is on. Each score shows as its name and its value: True or False, a number, or a chip for a category. The traces list shows each trace's scores. A trace page and a session page show their scores in a Scores screen below the summary, one line for each score in order of name: its value, its comment clamped to two lines, and the observation it is on, which a click selects. A click on a comment shows all of it, the time and source of the score, and its metadata. A name that shows more than once on one subject shows the time of each score, and when there are more than nine scores, the screen shows eight and a button for the rest. The inspector of an observation lists its scores, and each turn of a session shows the scores of its trace in its title bar.

## Retention

Call the service method from a scheduled job:

```ts
await barnacle.serviceMethods.deleteTracesBefore({ before: new Date(Date.now() - 30 * 86_400_000) });
```

It also deletes the scores of the deleted traces, and session scores from before `before`.

## Cached tokens

Barnacle reads cache reads and writes from the OTel GenAI, AI SDK, and OpenInference attributes, and stores them as the usage types `input_cache_read` and `input_cache_creation`. Anthropic's cache writes with a 5-minute or 1-hour TTL become `input_cache_creation_5m` and `input_cache_creation_1h` (AI SDK spans need `providerMetadata: true`, see [Send traces](#6-send-traces)). `input` then holds only the uncached input tokens. `inputTokens` still counts all input tokens. The metrics measures `cacheReadTokens` and `cacheWriteTokens` of the `observations` view add them up.

To price them, give `prices` per usage type. Keys are the same as in Langfuse model prices. A TTL type without a price uses the `input_cache_creation` price, and a cache type without a price uses the input price.

```ts
modelPrices: [{
  match: /^claude-sonnet-5-5/,
  prices: { input: 2e-6, output: 1e-5, input_cache_read: 1e-7, input_cache_creation: 2.5e-6, input_cache_creation_1h: 4e-6 },
}],
```

A cache write can have any TTL in seconds, minutes, or hours: an SDK that sends the usage key `input_cache_creation_330s` gets its tokens counted as input and priced the same way. The `cacheWriteTokens` measure counts only the 5-minute, 1-hour, and general types.

Observations stored before this change kept the cache attributes in their metadata. Run `await barnacle.backfillCacheUsage()` once to split and price them. A cost that the SDK sent stays as it is. Run it before you change `modelPrices` for the models of those observations: Barnacle keeps a stored cost that the current prices do not give.

## Cost functions

When a price per token is not enough, give a `cost` function in place of `prices`. For example, Claude Haiku 5.5 costs more when the prompt has more than 100,000 tokens, cached tokens included:

```ts
import { priceUsage } from "@barnacle/core";

modelPrices: [{
  match: /^claude-haiku-5-5/,
  cost: ({ usage, inputTokens }) => {
    const input = inputTokens > 100_000 ? 5e-7 : 1e-7;
    return priceUsage(usage, {
      input,
      output: input * 5,
      input_cache_read: input * 0.1,
      input_cache_creation: input * 1.25,
      input_cache_creation_1h: input * 2,
    });
  },
}],
```

The function gets one observation: `model`, `usage`, `inputTokens` (cache reads and writes included), `outputTokens`, `cacheWrites` (`{ tokens, ttlSeconds }[]`, with `ttlSeconds: null` when the SDK does not send the TTL), `modelParameters`, `metadata`, `startTime`, and `endTime`. The keys of `usage` are the canonical names, such as `input` and `input_cache_read`, also when the SDK sends an alias. Span attributes that Barnacle does not use are in `metadata.attributes`.

It returns USD per line item, or `null` for no cost. The total is the sum of the items, unless you return a `total`. Items that start with `input` or `output` also count in the input or output cost. `priceUsage(usage, prices)` returns the items for a price map, with the same fallbacks as `prices`.

- Barnacle calls the function only for an observation that has a model and usage, and no cost from the SDK.
- The function must be synchronous and deterministic, because Barnacle can price an observation more than once.
- If it throws or returns a value that is not a number, Barnacle logs the error and stores the observation without a cost.
- `inputPrice` and `outputPrice` in the read API are then the stored cost per token.

## Notes

- Costs are stored as floats (USD).
- Trace totals (tokens, cost, observation count, latency) are updated by addition when observations arrive. A trace's level comes only from its root observations, so a failed child such as a tool call does not mark the trace as `ERROR`. The level only goes up: a re-sent root that changes from `ERROR` to `DEFAULT` does not lower it.
- Writes for one trace lock that trace's row. In `inline` mode, an SDK that sends each span in its own request (`exportMode: "immediate"`) makes the requests of one trace wait for each other. `buffer` and `queue` mode write many requests in one batch and avoid this.
- AI SDK agent spans (`gen_ai.operation.name` `invoke_agent` or `agent_step`) repeat the usage of their model calls. Barnacle stores them as `AGENT` observations without model, usage, or cost, so the trace does not count the tokens two times.
- Time buckets in metrics queries use UTC. Weeks start on Monday.
- Metrics queries run fully in the database. Percentiles are exact (linear interpolation, with `row_number()` windows), so SQLite must be 3.25 or newer. Histograms have `bins` equal-width bins from the minimum to the maximum value.
- Trace input and output come from `langfuse.trace.input`/`output` when an SDK sends them, else from the root observation.

## Packages

This is a [Bun](https://bun.sh) workspace monorepo.

| Package | Description |
| --- | --- |
| [`@barnacle/core`](https://github.com/isaacwasserman/barnacle/tree/main/packages/core) | The service (`.`), the typed client (`/client`), the in-process span exporter (`/otel`), and the SQL migrations (`/migrations/*`). |
| [`@barnacle/drizzle`](https://github.com/isaacwasserman/barnacle/tree/main/packages/drizzle) | The Drizzle schema (`generateBarnacleSchema`). |
| [`@barnacle/react`](https://github.com/isaacwasserman/barnacle/tree/main/packages/react) | The React viewer (`ObservabilityPortal`) and its stylesheet (`/styles.css`). |
| [`apps/demo`](https://github.com/isaacwasserman/barnacle/tree/main/apps/demo) | A reference host: better-auth, bun:sqlite, the viewer, and the MCP server. Its tests send traces with the real Langfuse SDK. |
| [`apps/bench`](https://github.com/isaacwasserman/barnacle/tree/main/apps/bench) | Ingestion benchmark: AI SDK agents with mock models send traces through the Langfuse SDK to Barnacle on Postgres. |

See [ROADMAP.md](https://github.com/isaacwasserman/barnacle/blob/main/ROADMAP.md) for planned work.

## Development

```sh
bun install
bun run dev         # build the package and run the demo at http://localhost:3000
bun run --cwd apps/demo seed   # in a second terminal: send sample traces with the Langfuse SDK
bun run --cwd apps/demo simulate   # or: send app-like traffic until you stop it, for the Timeline view
bun run test        # build, then run package and end-to-end tests
bun run typecheck
bun run lint
bun run bench       # needs the Postgres container in apps/bench/README.md
```

The npm page shows this file. `prepack` copies it into each published package, so edit only this file.

## License

MIT
