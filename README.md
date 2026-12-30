# aiconnect-guarded-sql

Ask “Top 5 products by revenue this month” in a TensorPass AI Connect popup, then inspect the actual SQL, decision, latency and row count in the audit panel. The five presets call the same HTTP tool endpoint as the chat. They work before a site key is configured.

The sample shop has eight products and 200 synthetic order lines spanning the last 45 UTC dates. Each order line contains a product ID, unit count and a midnight UTC timestamp such as `2026-12-01T00:00:00Z`. Both SQL paths include the first day of the month. For calendar-day filters, compare `date(ordered_on)` against date-only bounds, with an inclusive lower bound and an exclusive upper bound. Revenue in cents is the sum of units times product price. The preview shows five products.

## Run locally

Use Node.js 24.12 or later with built-in SQLite and npm. From the project directory:

```sh
npm ci
npm run build
npm start
```

Open **http://127.0.0.1:4310**. One process serves the built page and API. Click **Safe query** to see the ranking, then **Try DELETE** to compare the refusal with the recorded SQL. For development, run `npm run server` in one terminal and `npm run dev` in another. Open the Vite URL. Vite proxies /api to port 4310.

### Enable the chat

1. Register your deployed hostname with `npx @tensorpass/aiconnect site-key your-domain.example`, or use [Your sites](https://plan.tensorpass.app/sites). Sign in to obtain the public site key. Follow the domain-proof instructions on the key page for your deployment.
2. Copy `.env.example` to `.env.local`. Set `VITE_TENSORPASS_SITE_KEY` to the issued key. Vite embeds this public value at build time. Restart the dev server or rebuild the production bundle.
3. Open the floating chat and connect an account through AI Wallet. Ask the suggested revenue question. The provider receives the question and tool results. The server needs no provider credential.

The React integration follows the [upstream quickstart](https://github.com/tensorpass/aiconnect/blob/e87f5953b39f130eb02971cff33c6d9eaf55f22d/README.md) and [Next.js example](https://github.com/tensorpass/aiconnect/tree/e87f5953b39f130eb02971cff33c6d9eaf55f22d/examples/nextjs). A single AiConnect client supplies AiConnectProvider. AiChatPopup takes the same-origin MCP URL and the SDK stylesheet supplies its UI.

## Request flow

```text
React page / AiChatPopup --> AI Wallet --> visitor's provider
         ^                                     |
         +------ tool request via wallet <-----+
         |
         +--> POST /api/<tab>/mcp --> validate arguments
presets -+                              |
                                        v
                             SQL worker --> guarded SQLite
                                        |
page <---- tool result + next model turn-+
page <---- GET /api/<tab>/audit <-------- MCP call record
```

The SDK discovers the tools and dispatches model requests from the page. Tool results return through the wallet for the next model turn. The provider never opens a database connection. Presets send tools/call directly, so a blocked statement is visible even if a model would decline to generate it.

## Guardrail decisions

| Control               | Enforcement and reason                                                                                                                                                                                                                                                                                        |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Three read-only tools | list_tables returns the fixed catalog. describe_table accepts only orders or products. run_select accepts one SQL string up to 2,048 characters. Strict Zod objects reject extra fields. MCP descriptions and read-only hints inform the model.                                                               |
| One statement         | A contiguous lexer consumes the entire input. It accepts SELECT and read-only WITH, rejects comments and write keywords, and permits one optional final semicolon. Quoted strings remain data, including doubled apostrophes. Unknown token forms fail closed.                                                |
| Parameter binding     | The worker emits placeholders for string and numeric literals, prepares the rewritten statement, and binds the values separately. Identifiers remain SQL so SQLite can resolve them under its authorizer. Use column names or aliases for grouping and ordering because numeric literals are bound as values. |
| SQLite authorization  | After trusted seed inserts, query_only is enabled. SQLite's authorizer permits SELECT, reads of the two named tables and a small set of analytics functions. Other actions default to denial, including schema reads and PRAGMA. Each database is in memory and private to its worker.                        |
| Bounded execution     | A parent process enforces a 1.5-second deadline including startup and kills the disposable worker even during native SQLite execution. Four workers may run concurrently. An outer limit fetches at most 101 rows, returning 100 and a truncation flag. Aggregation happens before the cap.                   |
| Errors and audit      | Tool failures return MCP isError with a JSON payload containing ok and a refusal reason. Database messages and stack traces stay internal. Latency is measured at dispatch. The server keeps the latest 100 calls in each of the 100 most recently written tab logs. The page polls once per second.          |

Supported SQL includes joins, aggregates, nonrecursive CTEs, single-quoted literals, and date functions. Use unquoted identifiers. The supported functions are count, sum, min, max, avg, round, date, strftime, coalesce, abs, like and total. Unsupported queries can return a general schema or syntax refusal.

## Threat model

- A visitor can skip the UI and call MCP directly. The server validates the tool name, arguments, and database action on every dispatched call.
- A model can emit writes or follow an instruction embedded in its context. The SQLite authorizer and read-only connection policy operate independently of model behavior.
- Someone can request database metadata or use a subquery to read other tables. Authorization checks resolved reads during statement preparation. The catalog exposes only public synthetic data.
- Expensive joins can consume CPU and memory. Worker deadlines, concurrency limits, a request body limit and bounded responses constrain each instance. For public hosting, set container memory and CPU limits and an ingress rate limit.
- Audit records contain supplied SQL. Each page gets a random UUID capability, generated on load. Anyone with that URL can read or append through that tab's endpoint. Use HTTPS, avoid logging capability paths, and enter only demo data. Reloading starts a fresh log. Process restarts clear logs.

## Verify

```sh
npm test
npm run build
```

The tests cover accepted literals, blocked writes and stacked statements, schema access, read-only CTE policy, argument validation, row limits and cancellation of an expensive join. The HTTP integration test opens a loopback port, discovers all three tools using TensorPass McpToolSource, executes the revenue query and four refusals, and checks audit isolation. A real wallet and site key are needed to verify a provider-generated answer.

## Deploy with Vercel

The Vite frontend can run on Vercel. The MCP backend needs a persistent Node process that can fork and kill SQLite workers. Keep one backend replica for the in-memory audit log.

1. Deploy this repository to a Node container or VM running Node 24.12 or later. Run `npm ci --omit=dev` and `npm start`, set `HOST=0.0.0.0` and set `PORT` to the host's assigned port. Enable HTTPS at the proxy. Verify /api/products returns the synthetic catalog.
2. Import the same repository into Vercel using the Vite preset, `npm run build` and output directory `dist`. Set the public site key for your frontend domain.
3. Add the following vercel.json at the project root, replacing the example origin with the deployed backend. Redeploy. This forwards both the tool requests and audit reads through the frontend origin. [Vercel external rewrites](https://vercel.com/docs/routing/rewrites)

```json
{
  "rewrites": [
    {
      "source": "/api/:path*",
      "destination": "https://your-backend.example/api/:path*"
    }
  ]
}
```

4. Open the frontend, try all five presets and inspect the log. Then connect a wallet and ask the suggested question. A Vite-only deployment requires the backend and rewrite for these actions.

## What I would build next

I would add per-account query budgets and container-level memory limits before expanding beyond synthetic data. For multiple replicas, I would move audit records to a shared store with expiry and replace the tab capability with an authenticated session. A scheduled browser test with a dedicated test wallet would cover the remaining provider handoff.
