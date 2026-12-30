import { fork } from "node:child_process";
import { z } from "zod";
import { orderDateDescription, schema } from "./data.ts";
export const inputs = {
  list_tables: z.strictObject({}),
  describe_table: z.strictObject({ table: z.enum(["orders", "products"]) }),
  run_select: z.strictObject({ sql: z.string().trim().min(1).max(2048) }),
};
export type Result =
  | { ok: true; rows: unknown[]; truncated?: boolean }
  | { ok: false; reason: string };
let active = 0;
function query(sql: string, timeout = 1500): Promise<Result> {
  if (active >= 4)
    return Promise.resolve({
      ok: false,
      reason: "Server busy. Retry shortly.",
    });
  return new Promise((resolve) => {
    const child = fork(new URL("./worker.ts", import.meta.url), [], {
      stdio: ["ignore", "ignore", "ignore", "ipc"],
      execArgv: [],
    });
    active++;
    const finish = (r: Result) => {
      clearTimeout(timer);
      child.kill("SIGKILL");
      resolve(r);
    };
    const timer = setTimeout(
      () => finish({ ok: false, reason: "Query time limit exceeded." }),
      timeout,
    );
    child.once("message", (r) => finish(r as Result));
    child.once("error", () =>
      finish({ ok: false, reason: "Query worker unavailable." }),
    );
    child.once("close", () => {
      active--;
      clearTimeout(timer);
      resolve({ ok: false, reason: "Query worker stopped." });
    });
    child.send(sql);
  });
}
export async function invoke(name: string, args: unknown): Promise<Result> {
  if (!Object.hasOwn(inputs, name))
    return { ok: false, reason: "Unknown tool." };
  if (name === "list_tables" && inputs.list_tables.safeParse(args).success)
    return { ok: true, rows: Object.keys(schema) };
  const desc = inputs.describe_table.safeParse(args);
  if (name === "describe_table" && desc.success)
    return {
      ok: true,
      rows: Object.entries(schema[desc.data.table]).map(([column, type]) => ({
        column,
        type,
        ...(desc.data.table === "orders" && column === "ordered_on"
          ? { description: orderDateDescription }
          : {}),
      })),
    };
  const select = inputs.run_select.safeParse(args);
  if (name === "run_select" && select.success) return query(select.data.sql);
  return {
    ok: false,
    reason:
      "Invalid tool arguments. Check the tool schema and table allowlist.",
  };
}
