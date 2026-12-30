import test from "node:test";
import assert from "node:assert/strict";
import { invoke } from "./tools.ts";
const run = (sql: string) => invoke("run_select", { sql });
test("bound text and numeric literals survive execution", async () => {
  assert.deepEqual(await run("SELECT 'it''s fine' AS text, 25 AS n"), {
    ok: true,
    rows: [{ text: "it's fine", n: 25 }],
    truncated: false,
  });
});
for (const sql of [
  "DELETE FROM orders",
  "DROP TABLE products",
  "SELECT * FROM products; DELETE FROM orders",
  "SELECT * FROM sqlite_master",
  "SELECT * FROM information_schema.tables",
  "SELECT 1 /* DROP */",
  "WITH c AS (SELECT 1) DELETE FROM orders",
  "SELECT randomblob(99999999)",
])
  test("refuses " + sql, async () => assert.equal((await run(sql)).ok, false));
test("caps results after query evaluation", async () => {
  const r = await run("SELECT * FROM orders ORDER BY id DESC");
  assert.ok(r.ok);
  assert.equal(r.rows.length, 100);
  assert.equal(r.truncated, true);
});
test("rejects invalid and extra arguments", async () => {
  for (const args of [{ sql: 3 }, { sql: "SELECT 1", extra: true }, {}])
    assert.equal((await invoke("run_select", args)).ok, false);
});
test("metadata restricted to seeded tables", async () => {
  assert.equal((await invoke("describe_table", { table: "secret" })).ok, false);
  assert.equal((await invoke("list_tables", {})).ok, true);
});
test("slow Cartesian aggregate interrupted", async () => {
  assert.deepEqual(
    await run(
      "SELECT SUM(a.units*b.units) FROM orders a,orders b,orders c,orders d",
    ),
    { ok: false, reason: "Query time limit exceeded." },
  );
});

test("month-start timestamps include the same orders as calendar-day filters", async () => {
  const result = await run(`SELECT
    SUM(CASE WHEN date(ordered_on) = date('now','start of month') THEN 1 ELSE 0 END) AS first_day_orders,
    SUM(CASE WHEN ordered_on >= strftime('%Y-%m-%dT%H:%M:%SZ','now','start of month')
        AND ordered_on < strftime('%Y-%m-%dT%H:%M:%SZ','now','start of month','+1 month')
        THEN 1 ELSE 0 END) AS timestamp_count,
    SUM(CASE WHEN date(ordered_on) >= date('now','start of month')
        AND date(ordered_on) < date('now','start of month','+1 month')
        THEN 1 ELSE 0 END) AS calendar_count
    FROM orders`);
  assert.ok(result.ok);
  const counts = result.rows[0] as {
    first_day_orders: number;
    timestamp_count: number;
    calendar_count: number;
  };
  assert.ok(counts.first_day_orders > 0);
  assert.equal(counts.timestamp_count, counts.calendar_count);
});
