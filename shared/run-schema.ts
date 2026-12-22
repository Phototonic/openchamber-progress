/** The additive runs schema: exact validation, installation, the one supported upgrade and its singleton state. */
import type { DatabaseSync } from 'node:sqlite';
import { requireProgress as need } from './progress.ts';
import { integer, timestamp } from './run-contract.ts';

const versionOne:Record<string,string> = {
  runs_format:'CREATE TABLE runs_format(singleton INTEGER PRIMARY KEY CHECK(singleton=1), version INTEGER NOT NULL CHECK(version=1), revision INTEGER NOT NULL, generation INTEGER NOT NULL, loss INTEGER NOT NULL CHECK(loss IN(0,1)))',
  runs_observation_epoch:'CREATE TABLE runs_observation_epoch(singleton INTEGER PRIMARY KEY CHECK(singleton=1), epoch INTEGER NOT NULL, invalid_through INTEGER NOT NULL)',
  runs_rows:"CREATE TABLE runs_rows(id TEXT PRIMARY KEY, source TEXT NOT NULL, parent TEXT NOT NULL, child TEXT, message TEXT, call TEXT, generation INTEGER NOT NULL, terminal INTEGER NOT NULL CHECK(terminal IN(0,1)), at INTEGER NOT NULL, payload TEXT NOT NULL CHECK(json_valid(payload) AND length(CAST(payload AS BLOB))<=4096), UNIQUE(source,parent,message,call))",
  runs_parent:'CREATE INDEX runs_parent ON runs_rows(source,parent,at)',
  runs_child:'CREATE INDEX runs_child ON runs_rows(source,child,at)',
  runs_candidates:'CREATE TABLE runs_candidates(source TEXT NOT NULL, child TEXT NOT NULL, generation INTEGER NOT NULL, payload TEXT NOT NULL CHECK(json_valid(payload) AND length(CAST(payload AS BLOB))<=4096), PRIMARY KEY(source,child))',
  runs_jobs:"CREATE TABLE runs_jobs(source TEXT NOT NULL, root TEXT NOT NULL, request_id TEXT NOT NULL, generation INTEGER NOT NULL, state TEXT NOT NULL CHECK(state IN('pending','running','complete','partial','failed')), claim TEXT, token TEXT, reason TEXT, PRIMARY KEY(source,root))",
  runs_intents:"CREATE TABLE runs_intents(source TEXT NOT NULL, parent TEXT NOT NULL, plan TEXT NOT NULL, oid TEXT NOT NULL, generation INTEGER NOT NULL, dispatch TEXT, payload TEXT NOT NULL CHECK(json_valid(payload) AND length(CAST(payload AS BLOB))<=16384), PRIMARY KEY(source,parent))",
  runs_claims:'CREATE TABLE runs_claims(source TEXT NOT NULL, child TEXT NOT NULL, execution INTEGER NOT NULL, oid TEXT NOT NULL, hash TEXT NOT NULL, payload TEXT NOT NULL CHECK(json_valid(payload) AND length(CAST(payload AS BLOB))<=2048), PRIMARY KEY(source,child,execution), UNIQUE(source,child,oid))',
  runs_retired:'CREATE TABLE runs_retired(source TEXT NOT NULL, child TEXT NOT NULL, execution INTEGER NOT NULL, oid TEXT NOT NULL, hash TEXT NOT NULL, PRIMARY KEY(source,child,oid))',
  runs_recovery_work:'CREATE TABLE runs_recovery_work(source TEXT NOT NULL, root TEXT NOT NULL, payload TEXT NOT NULL CHECK(json_valid(payload) AND length(CAST(payload AS BLOB))<=4194304), PRIMARY KEY(source,root))',
  runs_recovery_lease:'CREATE TABLE runs_recovery_lease(source TEXT NOT NULL, location TEXT NOT NULL, producer TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY(source,location))',
  runs_capture_epoch:`CREATE TRIGGER runs_capture_epoch AFTER UPDATE OF enabled ON meta WHEN NEW.enabled != OLD.enabled BEGIN UPDATE runs_format SET generation=generation+1,revision=revision+1 WHERE singleton=1; UPDATE runs_observation_epoch SET invalid_through=epoch,epoch=epoch+1 WHERE singleton=1; UPDATE runs_jobs SET state='failed',claim=NULL,token=lower(hex(randomblob(16))),reason='capture-disabled' WHERE state IN('pending','running'); DELETE FROM runs_candidates; UPDATE receipts SET receipt=json_set(receipt,'$.delegation.state','retired','$.delegation.reason','capture-disabled') WHERE EXISTS(SELECT 1 FROM runs_intents i WHERE i.source=receipts.source AND i.plan=receipts.plan AND i.oid=receipts.oid); DELETE FROM runs_intents; END`,
  runs_plan_delete:"CREATE TRIGGER runs_plan_delete AFTER DELETE ON plans BEGIN UPDATE runs_rows SET payload=json_set(payload,'$.planContext',json('null'),'$.accepted',json('null')) WHERE source=OLD.source AND (json_extract(payload,'$.planContext.plan')=OLD.id OR json_extract(payload,'$.accepted.plan')=OLD.id); UPDATE runs_format SET revision=revision+1 WHERE singleton=1; END",
  runs_intent_delete:"CREATE TRIGGER runs_intent_delete BEFORE DELETE ON plans BEGIN DELETE FROM runs_intents WHERE source=OLD.source AND plan=OLD.id; END",
  runs_intent_close:"CREATE TRIGGER runs_intent_close AFTER UPDATE ON plans WHEN json_extract(NEW.snapshot,'$.lifecycle')!='active' BEGIN UPDATE receipts SET receipt=json_set(receipt,'$.delegation.state','retired','$.delegation.reason','closed') WHERE source=NEW.source AND plan=NEW.id AND oid IN(SELECT oid FROM runs_intents WHERE source=NEW.source AND plan=NEW.id); DELETE FROM runs_intents WHERE source=NEW.source AND plan=NEW.id; END",
  runs_progress_change:'CREATE TRIGGER runs_progress_change AFTER UPDATE ON plans BEGIN UPDATE runs_format SET revision=revision+1 WHERE singleton=1; END',
};
const normalized=(s:string)=>s.trim().replace(/\s+/g,' ');
const definitions:Record<string,string>={...versionOne,runs_format:'CREATE TABLE runs_format(singleton INTEGER PRIMARY KEY CHECK(singleton=1), version INTEGER NOT NULL CHECK(version=2), revision INTEGER NOT NULL, generation INTEGER NOT NULL, loss INTEGER NOT NULL CHECK(loss IN(0,1)), last_loss_at INTEGER, loss_sequence INTEGER NOT NULL, dismissed_loss_sequence INTEGER NOT NULL)'};
const epochless={...versionOne};delete epochless.runs_observation_epoch;
epochless.runs_capture_epoch=epochless.runs_capture_epoch!.replace(' UPDATE runs_observation_epoch SET invalid_through=epoch,epoch=epoch+1 WHERE singleton=1;','');
function validateRuns(db:DatabaseSync,expected:Record<string,string>,version:1|2,epochs=true) {
  const rows=db.prepare("SELECT name,sql FROM sqlite_master WHERE name GLOB 'runs_*'").all();
  need(rows.length===Object.keys(expected).length,'schema');
  for(const r of rows)need(typeof r.name==='string'&&expected[r.name]!==undefined&&normalized(String(r.sql))===normalized(expected[r.name]),'schema');
  const f=db.prepare('SELECT * FROM runs_format').all();
  need(f.length===1&&f[0].singleton===1&&f[0].version===version&&integer(f[0].revision)&&integer(f[0].generation)&&[0,1].includes(Number(f[0].loss)),'schema');
  const r=f[0];
  if(version===2)need(integer(r.loss_sequence)&&integer(r.dismissed_loss_sequence)&&r.dismissed_loss_sequence<=r.loss_sequence&&(r.loss_sequence===0?r.last_loss_at===null&&r.dismissed_loss_sequence===0:r.loss===1&&timestamp(r.last_loss_at)),'schema');
  if(epochs){const e=db.prepare('SELECT * FROM runs_observation_epoch').all();need(e.length===1&&e[0].singleton===1&&integer(e[0].epoch)&&integer(e[0].invalid_through)&&e[0].invalid_through<=e[0].epoch,'schema');}
  return r;
}
export function runFormat(db:DatabaseSync):1|2|null {
  const rows=db.prepare("SELECT name,sql FROM sqlite_master WHERE name GLOB 'runs_*'").all();
  if(!rows.length)return null;
  const format=rows.find(r=>r.name==='runs_format');
  const version=normalized(String(format?.sql))===normalized(versionOne.runs_format!)?1:2;
  validateRuns(db,version===1?versionOne:definitions,version);return version;
}
export function runsInstalled(db:DatabaseSync):boolean {return runFormat(db)!==null;}
type RunStorageCompatibility = 'absent'|'current'|'previous'|'activation-required';
/** Read-only admission/setup classification, not permission to read or mutate runs.
 * Unsupported shapes throw schema. Activation and run reads retain their own gates. */
export function runStorageCompatibility(db:DatabaseSync):RunStorageCompatibility {
  const installed=db.prepare("SELECT name FROM sqlite_master WHERE name GLOB 'runs_*'").all();
  if(!installed.length)return 'absent';
  if(!installed.some(r=>r.name==='runs_observation_epoch')){
    validateMigrationInput(db,true);return 'activation-required';
  }
  return runFormat(db)===2?'current':'previous';
}
function validateMigrationInput(db:DatabaseSync,oldEpochless:boolean) {
  const f=validateRuns(db,oldEpochless?epochless:versionOne,1,!oldEpochless);
  need(Number(f.revision)<Number.MAX_SAFE_INTEGER,'schema');return f;
}
/** Caller owns BEGIN IMMEDIATE. Reads never call this. */
export function installRuns(db:DatabaseSync) {
  // Explicit companion activation may upgrade only the exact prior extension.
  // GET/read-only opens never migrate, and foreign/partial schemas still fail.
  const installed=db.prepare("SELECT name,sql FROM sqlite_master WHERE name GLOB 'runs_*'").all();
  if(installed.length){
    const oldEpochless=!installed.some(r=>r.name==='runs_observation_epoch');
    const version=oldEpochless?1:runFormat(db);
    if(version===2)return;
    const f=validateMigrationInput(db,oldEpochless);
    if(oldEpochless){db.exec(definitions.runs_observation_epoch!);db.exec('INSERT INTO runs_observation_epoch VALUES(1,0,0)');}
    // Drop owned references explicitly; no ALTER RENAME may retarget them.
    const triggers=['runs_capture_epoch','runs_plan_delete','runs_progress_change'];
    for(const name of triggers)db.exec(`DROP TRIGGER ${name}`);
    db.exec('DROP TABLE runs_format');db.exec(definitions.runs_format!);
    db.prepare('INSERT INTO runs_format VALUES(1,2,?,?,?,NULL,0,0)').run(Number(f.revision)+1,f.generation!,f.loss!);
    for(const name of triggers)db.exec(definitions[name]!);
    validateRuns(db,definitions,2);return;
  }
  for(const sql of Object.values(definitions))db.exec(sql);
  db.exec('INSERT INTO runs_format VALUES(1,2,0,0,0,NULL,0,0)');
  db.exec('INSERT INTO runs_observation_epoch VALUES(1,0,0)');
  validateRuns(db,definitions,2);
}
export function runControl(db:DatabaseSync) {
  need(runFormat(db)===2,'schema');
  const r=db.prepare('SELECT enabled,generation FROM meta JOIN runs_format USING(singleton)').get()!;
  return {enabled:r.enabled===1,generation:Number(r.generation)};
}
export function bump(db:DatabaseSync) { db.exec('UPDATE runs_format SET revision=revision+1 WHERE singleton=1'); }
export function loss(db:DatabaseSync) {
  const now=Date.now(),f=db.prepare('SELECT loss_sequence,revision FROM runs_format WHERE singleton=1').get()!;
  need(timestamp(now)&&integer(f.loss_sequence)&&f.loss_sequence<Number.MAX_SAFE_INTEGER&&integer(f.revision)&&f.revision<Number.MAX_SAFE_INTEGER,'schema');
  db.prepare('UPDATE runs_format SET loss=1,last_loss_at=?,loss_sequence=loss_sequence+1,revision=revision+1 WHERE singleton=1').run(now);
}
export function observationEpoch(db:DatabaseSync):number {return Number(db.prepare('SELECT epoch FROM runs_observation_epoch WHERE singleton=1').get()!.epoch);}
export function observationInterrupted(db:DatabaseSync,epoch:number):boolean {return epoch<=Number(db.prepare('SELECT invalid_through FROM runs_observation_epoch WHERE singleton=1').get()!.invalid_through);}
/** Allocate durable stream identity; separate observers retain their own token. */
export function beginObservation(db:DatabaseSync):number {runControl(db);db.exec('UPDATE runs_observation_epoch SET epoch=epoch+1 WHERE singleton=1');bump(db);return observationEpoch(db);}
export function runCaptureUnavailable(db:DatabaseSync) { if(runsInstalled(db)){runControl(db);db.exec('UPDATE runs_observation_epoch SET invalid_through=epoch,epoch=epoch+1 WHERE singleton=1');loss(db);} }
