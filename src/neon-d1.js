import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { neon } from "@neondatabase/serverless";

const MIGRATION_FILE = fileURLToPath(new URL("../migrations/neon/0001_tasks.sql", import.meta.url));
const MIGRATION_SQL = readFileSync(MIGRATION_FILE, "utf8");

export function toPostgresQuery(sql) {
  let output = "";
  let count = 0;
  let singleQuote = false;
  let doubleQuote = false;
  let lineComment = false;
  let blockComment = false;

  for (let index = 0; index < sql.length; index += 1) {
    const character = sql[index];
    const next = sql[index + 1];
    if (lineComment) {
      output += character;
      if (character === "\n") lineComment = false;
      continue;
    }
    if (blockComment) {
      output += character;
      if (character === "*" && next === "/") {
        output += next;
        index += 1;
        blockComment = false;
      }
      continue;
    }
    if (!singleQuote && !doubleQuote && character === "-" && next === "-") {
      output += "--";
      index += 1;
      lineComment = true;
      continue;
    }
    if (!singleQuote && !doubleQuote && character === "/" && next === "*") {
      output += "/*";
      index += 1;
      blockComment = true;
      continue;
    }
    if (!doubleQuote && character === "'") {
      output += character;
      if (singleQuote && next === "'") {
        output += next;
        index += 1;
      } else {
        singleQuote = !singleQuote;
      }
      continue;
    }
    if (!singleQuote && character === '"') {
      output += character;
      if (doubleQuote && next === '"') {
        output += next;
        index += 1;
      } else {
        doubleQuote = !doubleQuote;
      }
      continue;
    }
    if (!singleQuote && !doubleQuote && character === "?") {
      count += 1;
      output += `$${count}`;
      continue;
    }
    output += character;
  }

  return { sql: output, placeholders: count };
}

function returningChangedRow(sql) {
  const trimmed = sql.trim().replace(/;\s*$/, "");
  if (!/^(INSERT|UPDATE|DELETE)\b/i.test(trimmed) || /\bRETURNING\b/i.test(trimmed)) return trimmed;
  return `${trimmed} RETURNING 1 AS _buddy_changed`;
}

export function createNeonD1Adapter({ databaseUrl, neonFactory = neon, migrationSql = MIGRATION_SQL } = {}) {
  let query;
  let schemaPromise;

  function getQuery() {
    if (typeof databaseUrl !== "string" || !databaseUrl.startsWith("postgresql://") && !databaseUrl.startsWith("postgres://")) {
      throw new Error("DATABASE_URL is missing or invalid.");
    }
    if (!query) query = neonFactory(databaseUrl);
    return query;
  }

  async function rawQuery(sql, parameters = []) {
    const connection = getQuery();
    if (typeof connection.query !== "function") throw new Error("Neon HTTP query driver is unavailable.");
    return connection.query(sql, parameters);
  }

  async function ensureSchema() {
    if (!schemaPromise) {
      schemaPromise = (async () => {
        for (const statement of migrationSql.split(";").map((item) => item.trim()).filter(Boolean)) {
          await rawQuery(statement);
        }
      })();
      schemaPromise.catch(() => { schemaPromise = undefined; });
    }
    return schemaPromise;
  }

  function prepare(sql) {
    let values = [];
    return {
      bind(...boundValues) { values = boundValues; return this; },
      async first() {
        await ensureSchema();
        const converted = toPostgresQuery(sql);
        if (converted.placeholders !== values.length) throw new Error("Database query parameter count does not match.");
        const rows = await rawQuery(converted.sql, values);
        return rows[0] ?? null;
      },
      async all() {
        await ensureSchema();
        const converted = toPostgresQuery(sql);
        if (converted.placeholders !== values.length) throw new Error("Database query parameter count does not match.");
        const rows = await rawQuery(converted.sql, values);
        return { results: rows };
      },
      async run() {
        await ensureSchema();
        const converted = toPostgresQuery(returningChangedRow(sql));
        if (converted.placeholders !== values.length) throw new Error("Database query parameter count does not match.");
        const rows = await rawQuery(converted.sql, values);
        return { meta: { changes: rows.length } };
      },
    };
  }

  return { prepare, ensureSchema };
}
