import { DatabaseSync } from 'node:sqlite';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export function openDatabase(filename=':memory:') {
  const sqlite=new DatabaseSync(filename);
  try {
  sqlite.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;');
  sqlite.exec('CREATE TABLE IF NOT EXISTS _mouselab_migrations (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL)');
  const dir=fileURLToPath(new URL('../drizzle/',import.meta.url));
  for(const file of readdirSync(dir).filter(x=>x.endsWith('.sql')).sort()) {
    if(sqlite.prepare('SELECT name FROM _mouselab_migrations WHERE name=?').get(file))continue;
    sqlite.exec('BEGIN IMMEDIATE');
    try {
      // Another process may have completed this migration before we acquired
      // the write lock. Check again inside the transaction before executing it.
      if (!sqlite.prepare('SELECT name FROM _mouselab_migrations WHERE name=?').get(file)) {
        sqlite.exec(readFileSync(`${dir}/${file}`,'utf8'));
        sqlite.prepare('INSERT INTO _mouselab_migrations (name,applied_at) VALUES (?,?)').run(file,new Date().toISOString());
      }
      sqlite.exec('COMMIT');
    }
    catch(e){try{sqlite.exec('ROLLBACK');}catch{}throw e;}
  }
  // Catalog records are sourced public metadata, separate from user reports.
  // The schema is portable SQL and shared with the PostgreSQL migration.
  const catalogMigration='0002_compatibility.sql';
  if(!sqlite.prepare('SELECT name FROM _mouselab_migrations WHERE name=?').get(catalogMigration)) {
    sqlite.exec('BEGIN IMMEDIATE');
    try {
      if (!sqlite.prepare('SELECT name FROM _mouselab_migrations WHERE name=?').get(catalogMigration)) {
        sqlite.exec(readFileSync(new URL('./migrations/postgres/0002_compatibility.sql',import.meta.url),'utf8'));
        sqlite.prepare('INSERT INTO _mouselab_migrations (name,applied_at) VALUES (?,?)').run(catalogMigration,new Date().toISOString());
      }
      sqlite.exec('COMMIT');
    } catch(error) { try{sqlite.exec('ROLLBACK');}catch{} throw error; }
  }
  sqlite.exec('PRAGMA optimize');
  const prepare=(sql,args=[])=>({
    bind(...values){return prepare(sql,values);},
    async first(){return sqlite.prepare(sql).get(...args)||null;},
    async all(){return {results:sqlite.prepare(sql).all(...args),success:true};},
    async run(){return this.execute();},
    execute(){const result=sqlite.prepare(sql).run(...args);return {success:true,meta:{changes:Number(result.changes),last_row_id:Number(result.lastInsertRowid)}};},
  });
  return {prepare,async batch(statements){sqlite.exec('BEGIN IMMEDIATE');try{const results=statements.map(s=>s.execute());sqlite.exec('COMMIT');return results;}catch(e){sqlite.exec('ROLLBACK');throw e;}},close(){sqlite.close();},raw:sqlite};
  } catch (error) {
    try { sqlite.close(); } catch {}
    throw error;
  }
}
