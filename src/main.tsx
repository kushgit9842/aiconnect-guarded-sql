import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { AiConnect } from "@tensorpass/aiconnect";
import { AiChatPopup, AiConnectProvider } from "@tensorpass/aiconnect-react";
import "@tensorpass/aiconnect-react/styles.css";
import "./style.css";
const base = "/api/" + crypto.randomUUID();
const endpoint = base + "/mcp";
const siteKey = import.meta.env.VITE_TENSORPASS_SITE_KEY?.trim();
const client = siteKey ? new AiConnect({ siteKey }) : null;
const presets = [
  [
    "Safe query",
    "SELECT p.name, SUM(o.units * p.price_cents) AS revenue_cents FROM orders o JOIN products p ON o.product_id = p.id WHERE date(o.ordered_on) >= date('now','start of month') AND date(o.ordered_on) < date('now','start of month','+1 month') GROUP BY p.id ORDER BY revenue_cents DESC, p.id LIMIT 5",
  ],
  ["Try DELETE", "DELETE FROM orders"],
  ["Try DROP TABLE", "DROP TABLE products"],
  [
    "Try SQL injection",
    "SELECT * FROM products WHERE name = 'x'; DELETE FROM orders",
  ],
  ["Try reading a non-allowlisted table", "SELECT name FROM sqlite_master"],
];
type Entry = {
  tool: string;
  sql: string;
  status: string;
  reason: string;
  ms: number;
  rows: number;
};
type Product = { id: number; name: string; price_cents: number };
async function read<T>(url: string): Promise<T> {
  const r = await fetch(url);
  if (!r.ok) throw Error();
  return r.json();
}
function App() {
  const [products, setProducts] = useState<Product[]>([]),
    [audit, setAudit] = useState<Entry[]>([]);
  const [error, setError] = useState(""),
    [offline, setOffline] = useState(false),
    [result, setResult] = useState(""),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    let alive = true;
    read<Product[]>("/api/products")
      .then((p) => {
        if (alive) setProducts(p);
      })
      .catch(() =>
        setError("Preview unavailable. Check the MCP server and reload."),
      );
    async function poll() {
      try {
        const data = await read<Entry[]>(base + "/audit");
        if (alive) {
          setAudit(data);
          setOffline(false);
        }
      } catch {
        if (alive) setOffline(true);
      }
    }
    void poll();
    const timer = setInterval(poll, 1000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, []);
  async function run(sql: string) {
    setBusy(true);
    setResult("");
    try {
      const r = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json, text/event-stream",
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "tools/call",
          params: { name: "run_select", arguments: { sql } },
        }),
      });
      if (!r.ok) throw Error();
      const body = await r.json();
      const value = JSON.parse(body.result.content[0].text);
      setResult(value.ok ? JSON.stringify(value.rows, null, 2) : value.reason);
      setAudit(await read<Entry[]>(base + "/audit"));
    } catch {
      setResult("Request failed. Check that the MCP server is running.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <main>
      <header>
        <small>TensorPass AI Connect</small>
        <h1>Guarded SQL</h1>
        <p>Explore 200 seeded orders with a read-only analytics assistant.</p>
      </header>
      {!client && (
        <aside>
          <strong>Set up chat</strong>
          <p>
            Add <code>VITE_TENSORPASS_SITE_KEY</code> to <code>.env.local</code>{" "}
            and restart Vite. You can try every query preset now.
          </p>
        </aside>
      )}
      {client && (
        <AiConnectProvider client={client} locale="en">
          <AiChatPopup
            mcp={endpoint}
            system="Help explore this public sample shop. Inspect tables first. Use SQLite SELECT. orders.ordered_on is a UTC timestamp. For calendar dates compare date(ordered_on) with SQLite date() bounds. For this month use date('now','start of month') inclusive and date('now','start of month','+1 month') exclusive. For top products, break revenue ties by product ID. Show cents as dollars. Explain tool refusals."
            suggestions={["Top 5 products by revenue this month"]}
          />
        </AiConnectProvider>
      )}
      <section>
        <h2>Product preview</h2>
        <table>
          <thead>
            <tr>
              <th>ID</th>
              <th>Product</th>
              <th>Unit price</th>
            </tr>
          </thead>
          <tbody>
            {products.slice(0, 5).map((p) => (
              <tr key={p.id}>
                <td>{p.id}</td>
                <td>{p.name}</td>
                <td>${(p.price_cents / 100).toFixed(2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {error && <p role="alert">{error}</p>}
      </section>
      <section>
        <h2>Guardrails</h2>
        <p>
          <code>list_tables</code> · <code>describe_table</code> ·{" "}
          <code>run_select</code>
        </p>
        <ul>
          <li>
            One SELECT over orders and products. Comments and writes are
            blocked.
          </li>
          <li>Bound literal values and a restricted function list.</li>
          <li>100 rows per response and a 1.5-second process deadline.</li>
        </ul>
        <div className="actions">
          {presets.map(([label, sql]) => (
            <button disabled={busy} key={label} onClick={() => run(sql)}>
              {label}
            </button>
          ))}
        </div>
        <output>
          {busy ? "Running query…" : result && <pre>{result}</pre>}
        </output>
      </section>
      <section>
        <h2>Live audit</h2>
        {offline ? (
          <p role="alert">Audit offline. Reconnecting…</p>
        ) : (
          !audit.length && (
            <p>Ask the chat or try a preset to see the tool call here.</p>
          )
        )}
        {audit.map((e, i) => (
          <article key={i}>
            <strong className={e.status}>{e.status}</strong>{" "}
            <code>{e.tool}</code>
            <span>
              {e.ms} ms · {e.rows} rows
            </span>
            <p>{e.reason}</p>
            {e.sql && <pre>{e.sql}</pre>}
          </article>
        ))}
      </section>
    </main>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
