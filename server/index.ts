import express from "express";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { inputs, invoke } from "./tools.ts";
import { products } from "./data.ts";

const app = express();
app.disable("x-powered-by");
app.use("/api", express.json({ limit: "16kb" }));
app.get("/api/products", (_req, res) => res.json(products));
type Entry = {
  tool: string;
  sql: string;
  status: string;
  reason: string;
  ms: number;
  rows: number;
};
const logs = new Map<string, Entry[]>();
app.use("/api/:tab", (req, res, next) => {
  if (!z.uuidv4().safeParse(req.params.tab).success) {
    res.sendStatus(404);
    return;
  }
  res.set("Cache-Control", "no-store");
  next();
});
app.get("/api/:tab/audit", (req, res) =>
  res.json(logs.get(req.params.tab) ?? []),
);
app.post("/api/:tab/mcp", async (req, res) => {
  const tab = req.params.tab;
  const server = new Server(
    { name: "guarded-sql", version: "1.0.0" },
    { capabilities: { tools: {} } },
  );
  const descriptions = {
    list_tables: "List available public analytics tables.",
    describe_table: "Return column names and types.",
    run_select:
      "Run one SQLite SELECT. For calendar days, compare date(ordered_on) to SQLite date() bounds. Prices are in cents. Up to 100 rows.",
  };
  server.setRequestHandler(ListToolsRequestSchema, () => ({
    tools: Object.entries(inputs).map(([name, s]) => ({
      name,
      description: descriptions[name as keyof typeof descriptions],
      inputSchema: z.toJSONSchema(s) as { type: "object" },
      annotations: { readOnlyHint: true, openWorldHint: false },
    })),
  }));
  server.setRequestHandler(CallToolRequestSchema, async ({ params }) => {
    const start = performance.now();
    const result = await invoke(params.name, params.arguments ?? {});
    const entries = logs.get(tab) ?? [];
    const sql = params.arguments?.sql;
    entries.unshift({
      tool: params.name.slice(0, 100),
      sql: typeof sql === "string" ? sql.slice(0, 2048) : "",
      status: result.ok ? "Allowed" : "Blocked",
      reason: result.ok
        ? result.truncated
          ? "100-row cap reached"
          : "Passed policy"
        : result.reason,
      ms: Math.round((performance.now() - start) * 10) / 10,
      rows: result.ok ? result.rows.length : 0,
    });
    logs.delete(tab);
    logs.set(tab, entries.slice(0, 100));
    if (logs.size > 100) logs.delete(logs.keys().next().value!);
    return {
      isError: !result.ok,
      content: [{ type: "text", text: JSON.stringify(result) }],
    };
  });
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });
  res.once("close", () => {
    void server.close();
  });
  await server.connect(transport);
  await transport.handleRequest(req, res, req.body);
});
app.all("/api/:tab/mcp", (_req, res) => {
  res.set("Allow", "POST").sendStatus(405);
});
app.use(express.static("dist"));
app.use(((err, _req, res, _next) => {
  res
    .status(err.status === 413 ? 413 : 400)
    .json({ error: "Request could not be processed." });
}) as express.ErrorRequestHandler);
const listener = app.listen(
  Number(process.env.PORT ?? 4310),
  process.env.HOST ?? "127.0.0.1",
  () => {
    const address = listener.address();
    if (address && typeof address === "object") {
      console.log("Guarded SQL listening on port " + address.port);
      process.send?.(address.port);
    }
  },
);
