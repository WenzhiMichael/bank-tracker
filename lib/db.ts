import "server-only";
import { DatabaseSync } from "node:sqlite";
import { randomBytes } from "node:crypto";
import {
  mkdirSync,
  existsSync,
  readFileSync,
  writeFileSync,
  chmodSync,
} from "node:fs";
import path from "node:path";
import { encrypt, decrypt } from "./crypto";
import type { Account, DataSet, ItemView, Transaction } from "./types";

export type StoredItem = ItemView & { token: string; cursor: string | null };
let database: DatabaseSync | undefined;
let encryptionKey: Buffer;
export function environment() {
  const env = process.env.PLAID_ENV ?? "sandbox";
  if (!["sandbox", "production"].includes(env))
    throw new Error("环境必须是 sandbox 或 production");
  return env as "sandbox" | "production";
}
export function db() {
  if (database) return database;
  process.umask(0o077);
  const root = path.resolve(
    /* turbopackIgnore: true */ process.env.BANK_TRACKER_DATA_DIR ?? ".data",
  );
  mkdirSync(root, { recursive: true, mode: 0o700 });
  chmodSync(root, 0o700);
  const keyPath = path.join(root, "key");
  if (process.env.TOKEN_ENCRYPTION_KEY)
    encryptionKey = Buffer.from(process.env.TOKEN_ENCRYPTION_KEY, "base64");
  else {
    if (!existsSync(keyPath))
      writeFileSync(keyPath, randomBytes(32), { mode: 0o600, flag: "wx" });
    chmodSync(keyPath, 0o600);
    encryptionKey = readFileSync(keyPath);
  }
  if (encryptionKey.length !== 32) throw new Error("加密密钥必须为 32 字节");
  const dbPath = path.join(root, `${environment()}.db`);
  database = new DatabaseSync(dbPath);
  chmodSync(dbPath, 0o600);
  database.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;
 CREATE TABLE IF NOT EXISTS items(id TEXT PRIMARY KEY,institution_id TEXT NOT NULL UNIQUE,institution TEXT NOT NULL,token TEXT NOT NULL,cursor TEXT,last_synced TEXT,status TEXT NOT NULL DEFAULT 'healthy',history_status TEXT NOT NULL DEFAULT 'NOT_READY');
 CREATE TABLE IF NOT EXISTS accounts(id TEXT PRIMARY KEY,item_id TEXT REFERENCES items(id) ON DELETE CASCADE,payload TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS transactions(id TEXT PRIMARY KEY,item_id TEXT REFERENCES items(id) ON DELETE CASCADE,payload TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS overrides(id TEXT PRIMARY KEY,category TEXT,treatment TEXT NOT NULL DEFAULT 'auto');
 CREATE TABLE IF NOT EXISTS sessions(id TEXT PRIMARY KEY,token TEXT NOT NULL,expires INTEGER NOT NULL,update_item TEXT,completed INTEGER NOT NULL DEFAULT 0);
 CREATE TABLE IF NOT EXISTS diagnostics(id INTEGER PRIMARY KEY,created TEXT NOT NULL,request_id TEXT,code TEXT,link_session_id TEXT);
 CREATE TABLE IF NOT EXISTS webhook_jobs(id TEXT PRIMARY KEY,item_id TEXT NOT NULL,payload TEXT NOT NULL,created TEXT NOT NULL,done INTEGER NOT NULL DEFAULT 0);
 CREATE INDEX IF NOT EXISTS tx_item ON transactions(item_id);`);
  return database;
}
export function protect(value: string) {
  db();
  return encrypt(value, encryptionKey);
}
export function reveal(value: string) {
  db();
  return decrypt(value, encryptionKey);
}
export function items(): StoredItem[] {
  return (
    db().prepare("SELECT * FROM items").all() as Record<string, string | null>[]
  ).map((r) => ({
    id: r.id!,
    institution: r.institution!,
    institutionId: r.institution_id!,
    token: r.token!,
    cursor: r.cursor,
    lastSynced: r.last_synced,
    status: r.status!,
    historyStatus: r.history_status!,
  }));
}
export function dataSet(): DataSet {
  const overrides = new Map(
    (
      db().prepare("SELECT * FROM overrides").all() as {
        id: string;
        category: Transaction["categoryOverride"];
        treatment: Transaction["treatment"];
      }[]
    ).map((o) => [o.id, o]),
  );
  return {
    items: items().map(({ token: _, cursor: __, ...item }) => item),
    accounts: db()
      .prepare("SELECT payload FROM accounts")
      .all()
      .map((r) => JSON.parse(r.payload as string) as Account),
    transactions: db()
      .prepare("SELECT payload FROM transactions")
      .all()
      .map((r) => {
        const t = JSON.parse(r.payload as string) as Transaction;
        const o = overrides.get(t.id);
        return {
          ...t,
          categoryOverride: o?.category ?? null,
          treatment: o?.treatment ?? "auto",
        };
      }),
  };
}
export function diagnostic(
  requestId?: string,
  code?: string,
  linkSessionId?: string,
) {
  db()
    .prepare(
      "INSERT INTO diagnostics(created,request_id,code,link_session_id) VALUES(?,?,?,?)",
    )
    .run(
      new Date().toISOString(),
      requestId ?? null,
      code ?? null,
      linkSessionId ?? null,
    );
  db()
    .prepare(
      "DELETE FROM diagnostics WHERE id NOT IN (SELECT id FROM diagnostics ORDER BY id DESC LIMIT 200)",
    )
    .run();
}
