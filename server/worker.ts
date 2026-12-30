// A disposable process lets the parent stop synchronous native SQLite work.
import { DatabaseSync, constants as C } from "node:sqlite";
import { products, schema } from "./data.ts";
import { compile } from "./policy.ts";
process.once("message", (input: string) => {
  let reason =
    "Query could not be evaluated. Use the listed tables, columns and supported functions.";
  try {
    let query;
    try {
      query = compile(input);
    } catch (e) {
      reason = (e as Error).message;
      throw e;
    }
    const db = new DatabaseSync(":memory:", {
      enableDoubleQuotedStringLiterals: false,
    });
    for (const [table, columns] of Object.entries(schema))
      db.exec(
        "CREATE TABLE " +
          table +
          " (" +
          Object.entries(columns)
            .map((c) => c.join(" "))
            .join(",") +
          ")",
      );
    const product = db.prepare("INSERT INTO products VALUES (?,?,?)");
    for (const p of products) product.run(p.id, p.name, p.price_cents);
    const order = db.prepare("INSERT INTO orders VALUES (?,?,?,?)");
    const now = new Date();
    const today = Date.UTC(
      now.getUTCFullYear(),
      now.getUTCMonth(),
      now.getUTCDate(),
    );
    for (let i = 0; i < 200; i++)
      order.run(
        i + 1,
        1 + (i % 8),
        1 + ((i * 7) % 5),
        new Date(today - (i % 45) * 86400000).toISOString().replace(".000Z", "Z"),
      );
    db.exec("PRAGMA query_only=ON");
    const functions = new Set([
      "count",
      "sum",
      "min",
      "max",
      "avg",
      "round",
      "date",
      "strftime",
      "coalesce",
      "abs",
      "like",
      "total",
    ]);
    db.setAuthorizer((op, table, detail) => {
      if (op === C.SQLITE_SELECT) return C.SQLITE_OK;
      if (op === C.SQLITE_READ && table && Object.hasOwn(schema, table))
        return C.SQLITE_OK;
      if (
        op === C.SQLITE_FUNCTION &&
        detail &&
        functions.has(detail.toLowerCase())
      )
        return C.SQLITE_OK;
      reason = "Only allowlisted tables and analytics functions may be read.";
      return C.SQLITE_DENY;
    });
    const result = db
      .prepare("SELECT * FROM (" + query.sql + ") LIMIT ?")
      .all(...query.values, 101);
    db.close();
    process.send!({
      ok: true,
      rows: result.slice(0, 100),
      truncated: result.length > 100,
    });
  } catch {
    process.send!({ ok: false, reason });
  }
});
