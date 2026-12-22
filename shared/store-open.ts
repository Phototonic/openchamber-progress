/** Filesystem admission, identity checks, opening and first creation of a store. Nothing here reads a plan. */
import { randomUUID } from 'node:crypto';
import { chmodSync, closeSync, fstatSync, lstatSync, openSync, realpathSync, type BigIntStats } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';
import { PlatformError, privatePaths, requirePlatformStoreFence, requirePlatformWriteBoundary, SQLITE_SIDECAR_SUFFIXES, STEP_HEADROOM_MS, syncDirectory, windows, windowsPath, windowsPaths, withOptionalSqliteSidecar } from './platform.ts';
import { identifier, requireProgress as need, VERSION } from './progress.ts';
import { installReceiptIndex, receiptIndexInstalled } from './receipt-index.ts';
import { storageError, transaction } from './store-transaction.ts';

const SCHEMA = `
CREATE TABLE meta(singleton INTEGER PRIMARY KEY CHECK(singleton=1), store_id TEXT NOT NULL UNIQUE, enabled INTEGER NOT NULL CHECK(enabled IN(0,1)), product TEXT NOT NULL CHECK(product='openchamber-agent-progress'));
CREATE TABLE sources(id TEXT PRIMARY KEY, config_root TEXT NOT NULL, data_root TEXT NOT NULL, verified INTEGER NOT NULL CHECK(verified IN(0,1)), UNIQUE(config_root,data_root));
CREATE TABLE plans(source TEXT NOT NULL REFERENCES sources(id), id TEXT NOT NULL, revision INTEGER NOT NULL CHECK(revision>0), snapshot TEXT NOT NULL CHECK(json_valid(snapshot)), PRIMARY KEY(source,id));
CREATE TABLE revisions(source TEXT NOT NULL, plan TEXT NOT NULL, revision INTEGER NOT NULL CHECK(revision>0), snapshot TEXT NOT NULL CHECK(json_valid(snapshot)), actor TEXT NOT NULL CHECK(json_valid(actor)), PRIMARY KEY(source,plan,revision), FOREIGN KEY(source,plan) REFERENCES plans(source,id));
CREATE TABLE receipts(source TEXT NOT NULL REFERENCES sources(id), plan TEXT NOT NULL, oid TEXT NOT NULL, payload_hash TEXT NOT NULL, receipt TEXT NOT NULL CHECK(json_valid(receipt)), PRIMARY KEY(source,plan,oid));
CREATE TABLE sessions(source TEXT NOT NULL REFERENCES sources(id), id TEXT NOT NULL, actor TEXT NOT NULL CHECK(json_valid(actor)), PRIMARY KEY(source,id));
CREATE TABLE chunks(source TEXT NOT NULL REFERENCES sources(id), plan TEXT NOT NULL, owner TEXT NOT NULL, upload TEXT NOT NULL, chunk INTEGER NOT NULL CHECK(chunk>=0 AND chunk<32), expected INTEGER NOT NULL, payload TEXT NOT NULL CHECK(json_valid(payload)), PRIMARY KEY(source,plan,owner,upload,chunk));
CREATE TABLE captures(id INTEGER PRIMARY KEY, source TEXT NOT NULL, plan TEXT NOT NULL, revision INTEGER NOT NULL, hash TEXT NOT NULL, text TEXT NOT NULL, captured_at TEXT NOT NULL, canonical_path TEXT NOT NULL);
CREATE TABLE contributions(source TEXT NOT NULL, plan TEXT NOT NULL, revision INTEGER NOT NULL, payload TEXT NOT NULL CHECK(json_valid(payload)), PRIMARY KEY(source,plan,revision), FOREIGN KEY(source,plan,revision) REFERENCES revisions(source,plan,revision));
PRAGMA user_version=2;`;
const freshStoreToken=Symbol('fresh-store-initialization');
export type FreshStoreInitialization={token:typeof freshStoreToken;storeId:string;object:string};
const storeObject=(s:BigIntStats)=>[s.dev,s.ino,s.birthtimeNs].join(':');
// The smallest SQLite page. A shorter file is no database; SQLite would take an empty one for a new store.
const MIN_DATABASE_BYTES=512n;

function needsStoreObject(stat: BigIntStats, directory: boolean) {
  need((directory ? stat.isDirectory() : stat.isFile() && stat.nlink === 1n) &&
    (!windows || stat.ino !== 0n) &&
    (windows || stat.uid === BigInt(process.getuid?.() ?? -1) && (stat.mode & 0o777n) === (directory ? 0o700n : 0o600n)), 'binding');
}

function windowsStoreIdentity(file: string, stat: BigIntStats, optional = false) {
  const canonical = windowsPath(file, optional); // Validates the full chain, including junctions.
  if (optional || canonical !== file) {
    const fresh = lstatSync(canonical, { bigint: true });
    if (optional) needsStoreObject(fresh, false);
    need(storeObject(fresh) === storeObject(stat), 'binding');
  }
}

/** SQLite's own comparison of the 16 header bytes, through a new connection that no page cache can answer for.
 *
 * Never open the database or a sidecar outside SQLite, not even to read. On POSIX, closing ANY descriptor of a file
 * drops every lock this process holds on it, in all threads, and another process can then write into an open
 * transaction. SQLite keeps account of its own descriptors, so only its opens are safe.
 *
 * The immutable open takes no lock, ignores sidecars and writes nothing. It may meet a commit half way and call the
 * file malformed, which says nothing about the header: the ordinary connection judges the rest. */
function hasDatabaseHeader(file: string): boolean {
  const address = pathToFileURL(file);
  address.searchParams.set('immutable', '1');
  let probe: DatabaseSync | undefined;
  try {
    probe = new DatabaseSync(address, { readOnly: true });
    probe.prepare('PRAGMA user_version').get();
    return true;
  } catch (e) {
    const { errcode, message = '' } = e as { errcode?: number; message?: string };
    if (errcode === 26 || /not a database/i.test(message)) return false;
    if (errcode === 11 || /malformed/i.test(message)) return true;
    throw e;
  } finally { probe?.close(); }
}

/** The fresh-open filesystem gate, also used before reusing a SQLite handle.
 * The persistent identity excludes transient SQLite sidecars; every present
 * sidecar still has to pass admission on each check. */
export function admitStoreFilesystem(file: string): { file: string; identity: string };
export function admitStoreFilesystem(file: string, allowMissing: boolean): { file: string; identity: string | null };
export function admitStoreFilesystem(file: string, allowMissing = false) {
  try {
    if (windows) file = windowsPath(file, true);
    need(path.isAbsolute(file), 'binding');
    const directory = path.dirname(file), parent = lstatSync(directory, { bigint: true });
    needsStoreObject(parent, true);
    if (windows) windowsStoreIdentity(directory, parent);
    else need(realpathSync(directory) === directory, 'binding');
    const database = lstatSync(file, { bigint: true, throwIfNoEntry: false });
    need(database || allowMissing, 'not-found');
    for (const suffix of SQLITE_SIDECAR_SUFFIXES) {
      const sidecar = file + suffix, stat = lstatSync(sidecar, { bigint: true, throwIfNoEntry: false });
      if (!stat) continue;
      needsStoreObject(stat, false);
      if (windows) withOptionalSqliteSidecar(file, sidecar, () => windowsStoreIdentity(sidecar, stat, true), () => windowsStoreIdentity(directory, parent));
    }
    if (!database) return { file, identity: null };
    needsStoreObject(database, false);
    const identity = storeObject(database);
    const sound = database.size >= MIN_DATABASE_BYTES && hasDatabaseHeader(file);
    const checked = lstatSync(file, { bigint: true });
    needsStoreObject(checked, false);
    need(storeObject(checked) === identity, 'binding');
    need(sound, 'corrupt');
    return { file, identity: `${storeObject(parent)}/${identity}` };
  } catch (e) { throw e instanceof PlatformError ? e : storageError(e); }
}
export type StoreOptions = { create?: boolean; busyMs?: number; readOnly?: boolean };
export type FreshStoreOptions = {storeId:string;validate:()=>void};

export function openStore(file: string, options: StoreOptions, fresh?:FreshStoreInitialization) {
  let db: DatabaseSync | undefined, filesystemIdentity: string | null = null;
  try {
    if(fresh){
      requirePlatformWriteBoundary();
      need(fresh.token===freshStoreToken&&storeObject(lstatSync(file,{bigint:true}))===fresh.object,'binding');
      const directory = path.dirname(file);
      needsStoreObject(lstatSync(directory, { bigint: true }), true);
      if (!windows) need(realpathSync(directory) === directory, 'binding');
    } else {
      const admission = admitStoreFilesystem(file, options.create === true && !options.readOnly);
      file = admission.file;
      filesystemIdentity = admission.identity;
    }
    const existed = !!fresh || filesystemIdentity !== null;
    db = new DatabaseSync(file, { readOnly: options.readOnly ?? false });
    if(fresh)need(storeObject(lstatSync(file,{bigint:true}))===fresh.object,'binding');
    // SQLite opened the path, not the object that was admitted. Compare again before the first use.
    else if(existed){
      const opened=lstatSync(file,{bigint:true});
      needsStoreObject(opened,false);
      need(`${storeObject(lstatSync(path.dirname(file),{bigint:true}))}/${storeObject(opened)}`===filesystemIdentity,'binding');
    }
    if (!existed) {if(windows)need(privatePaths([file]),'binding');else chmodSync(file, 0o600);}
    db.exec(`PRAGMA busy_timeout=${Math.max(0, Math.min(5000, options.busyMs ?? 1000))}; PRAGMA foreign_keys=ON;`);
    const version = Number(db.prepare('PRAGMA user_version').get()!.user_version);
    if (!existed||fresh) {
      db.exec('BEGIN IMMEDIATE');
      try { db.exec(SCHEMA); db.prepare("INSERT INTO meta VALUES(1,?,?,'openchamber-agent-progress')").run(fresh?.storeId??randomUUID(),fresh?0:1); installReceiptIndex(db); db.exec('COMMIT'); }
      catch (e) { db.exec('ROLLBACK'); throw e; }
    } else need(version === VERSION, 'schema');
    need(db.prepare('PRAGMA table_info(meta)').all().some(r=>r.name==='product'),'corrupt');
    need(db.prepare('SELECT product FROM meta WHERE singleton=1').get()?.product==='openchamber-agent-progress', 'corrupt');
    // Ordinary opens (including writable service handles) validate, never migrate.
    transaction(db, false,()=>receiptIndexInstalled(db!));
    return { db, file, filesystemIdentity };
  } catch (e) { db?.close(); if(e instanceof PlatformError)throw e;throw storageError(e); }
}

/** Journaled fresh creation only: exclusive reservation followed by NEW object
 * admission before the initial off/schema transaction. Partial files survive
 * failure and are never initialized by an ordinary create/open retry. */
export function createFresh<T extends {close():void}>(file:string,options:FreshStoreOptions,open:(fresh:FreshStoreInitialization)=>T):T {
  requirePlatformWriteBoundary();requirePlatformStoreFence(file);
  need(identifier(options.storeId)&&typeof options.validate==='function','binding');
  const parent=path.dirname(file),sidecars=SQLITE_SIDECAR_SUFFIXES.map(s=>file+s);
  const directory=(()=>{
    options.validate();
    need(path.isAbsolute(file)&&path.resolve(file)===file&&path.basename(file)==='progress.sqlite','binding');
    if(windows)need(windowsPaths([parent,file,...sidecars],true,file).every((p,i)=>p===[parent,file,...sidecars][i]),'binding');
    else need(realpathSync(parent)===parent,'binding');
    const stat=lstatSync(parent,{bigint:true});need(stat.isDirectory()&&!stat.isSymbolicLink()&&privatePaths([parent]),'binding');
    need(![file,...sidecars].some(p=>lstatSync(p,{throwIfNoEntry:false})),'binding');
    return storeObject(stat);
  })();
  requirePlatformWriteBoundary(STEP_HEADROOM_MS);
  // The reservation descriptor closes before SQLite opens the file: closing it later would drop SQLite's locks.
  const fd=openSync(file,'wx',0o600);
  const reserved=(()=>{try{return storeObject(fstatSync(fd,{bigint:true}));}finally{closeSync(fd);}})();
  if(windows)windowsPaths([parent,file,...sidecars],true,file);
  const stat=lstatSync(file,{bigint:true});
  need(storeObject(lstatSync(parent,{bigint:true}))===directory&&storeObject(stat)===reserved&&stat.isFile()&&!stat.isSymbolicLink()&&stat.nlink===1n&&
    stat.size===0n&&privatePaths([parent,file])&&!sidecars.some(p=>lstatSync(p,{throwIfNoEntry:false})),'binding');
  requirePlatformWriteBoundary();
  const store=open({token:freshStoreToken,storeId:options.storeId,object:reserved});
  // SQLite's commit has already synced the file itself.
  try{syncDirectory(parent);return store;}catch(e){store.close();throw e;}
}
