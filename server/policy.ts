// A deliberately small SQLite dialect. Only this lexer emits bound values.
export function compile(input: string) {
  const tokens =
    /\s+|'(?:''|[^'])*'|[a-z_]\w*|\d+(?:\.\d+)?|--|\/\*|;|[(),.*+/<>=!-]/giy;
  const values: (string | number)[] = [];
  const parts: string[] = [];
  let pos = 0;
  while (pos < input.length) {
    tokens.lastIndex = pos;
    const match = tokens.exec(input);
    if (!match) throw new Error("Unsupported SQL token.");
    const t = match[0];
    pos = tokens.lastIndex;
    if (!t.trim()) continue;
    if (t === "--" || t === "/*") throw new Error("SQL comments are disabled.");
    if (t === ";") {
      if (input.slice(pos).trim())
        throw new Error("Only one statement is allowed.");
      break;
    }
    if (
      /^(insert|update|delete|drop|alter|create|replace|attach|detach|pragma|vacuum|recursive|returning)$/i.test(
        t,
      )
    )
      throw new Error("Only read-only SELECT queries are allowed.");
    if (t.startsWith("'") || /^\d/.test(t)) {
      values.push(
        t.startsWith("'") ? t.slice(1, -1).replaceAll("''", "'") : Number(t),
      );
      parts.push("?");
    } else parts.push(t);
  }
  if (!/^(select|with)$/i.test(parts[0] ?? ""))
    throw new Error("Start with SELECT or a read-only WITH clause.");
  // Preserve adjacent compound comparison operators without joining other tokens.
  return {
    sql: parts
      .join(" ")
      .replace(/([!<>]) =/g, "$1=")
      .replace(/< >/g, "<>"),
    values,
  };
}
