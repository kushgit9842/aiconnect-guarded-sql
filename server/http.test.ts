import test from "node:test";
import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { once } from "node:events";
import { McpToolSource } from "@tensorpass/aiconnect";
test(
  "AI Connect discovers and executes tools over HTTP with an isolated audit trail",
  { timeout: 10000 },
  async (t) => {
    const child = fork(new URL("./index.ts", import.meta.url), [], {
      env: { ...process.env, PORT: "0", HOST: "127.0.0.1" },
      stdio: ["ignore", "ignore", "inherit", "ipc"],
      execArgv: [],
    });
    t.after(() => child.kill());
    const [port] = await once(child, "message");
    const base = "http://127.0.0.1:" + port + "/api/";
    const tab = base + crypto.randomUUID();
    const source = new McpToolSource(tab + "/mcp");
    assert.deepEqual(
      (await source.listTools()).map((tool) => tool.name).sort(),
      ["describe_table", "list_tables", "run_select"],
    );
    await source.callTool("list_tables", {});
    await source.callTool("describe_table", { table: "orders" });
    const answer = await source.callTool("run_select", {
      sql: "SELECT p.name, SUM(o.units*p.price_cents) AS revenue FROM orders o JOIN products p ON p.id=o.product_id WHERE date(o.ordered_on)>=date('now','start of month') AND date(o.ordered_on)<date('now','start of month','+1 month') GROUP BY p.id ORDER BY revenue DESC, p.id LIMIT 5",
    });
    assert.ok(JSON.parse(String(answer)).rows.length > 0);
    for (const sql of [
      "DELETE FROM orders",
      "DROP TABLE products",
      "SELECT 1; DELETE FROM orders",
      "SELECT name FROM sqlite_master",
    ]) {
      await source.callTool("run_select", { sql }).catch(() => {});
    }
    const log = await (await fetch(tab + "/audit")).json();
    assert.equal(log.length, 7);
    assert.deepEqual(
      log.map((e: { status: string }) => e.status),
      [
        "Blocked",
        "Blocked",
        "Blocked",
        "Blocked",
        "Allowed",
        "Allowed",
        "Allowed",
      ],
    );
    assert.deepEqual(
      await (await fetch(base + crypto.randomUUID() + "/audit")).json(),
      [],
    );
  },
);
