import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

const migration = readFileSync(new URL("../migrations/0001_tasks.sql", import.meta.url), "utf8");

export class LocalD1 {
  constructor(path = ":memory:") {
    this.sqlite = new DatabaseSync(path);
    this.sqlite.exec(migration);
  }

  prepare(sql) {
    const db = this.sqlite;
    let values = [];
    return {
      bind(...boundValues) { values = boundValues; return this; },
      first() { return db.prepare(sql).get(...values) ?? null; },
      all() { return { results: db.prepare(sql).all(...values) }; },
      run() {
        const result = db.prepare(sql).run(...values);
        return { meta: { changes: Number(result.changes) } };
      },
    };
  }

  close() { this.sqlite.close(); }
}
