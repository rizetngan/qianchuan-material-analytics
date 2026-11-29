import Database from 'better-sqlite3';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { config } from './config.js';

export function openDatabase(): Database.Database {
  const path = join(config.dataDir, 'state', 'workflow.sqlite');
  mkdirSync(dirname(path), { recursive: true });
  const db = new Database(path);
  db.pragma('journal_mode = WAL');
  db.exec(`
    CREATE TABLE IF NOT EXISTS tasks (
      id TEXT PRIMARY KEY,
      status TEXT NOT NULL,
      selection_json TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS export_snapshots (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      account_alias TEXT NOT NULL,
      filter_type TEXT NOT NULL,
      start_date TEXT NOT NULL,
      end_date TEXT NOT NULL,
      file_path TEXT NOT NULL,
      sha256 TEXT NOT NULL,
      captured_at TEXT NOT NULL,
      UNIQUE(account_alias, filter_type, start_date, end_date, sha256)
    );
    CREATE TABLE IF NOT EXISTS script_results (
      account_alias TEXT NOT NULL,
      material_id TEXT NOT NULL,
      status TEXT NOT NULL,
      action TEXT NOT NULL,
      script TEXT,
      failure_type TEXT,
      content_signature TEXT,
      evidence_path TEXT,
      updated_at TEXT NOT NULL,
      PRIMARY KEY(account_alias, material_id)
    );
    CREATE TABLE IF NOT EXISTS failure_rules (
      fingerprint TEXT PRIMARY KEY,
      failure_type TEXT NOT NULL,
      action TEXT NOT NULL,
      source TEXT NOT NULL,
      hit_count INTEGER NOT NULL DEFAULT 0,
      enabled INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL
    );
  `);
  return db;
}
