import {existsSync,mkdtempSync,readdirSync,readFileSync,rmSync,statSync} from 'node:fs';
import path from 'node:path';
import type {ChildProcess} from 'node:child_process';

/** Fixed facts about how a fixture-owned process ended. The report and stderr
 * may hold messages, paths and settings, so only the fields below leave here. */
export type ExitEvidence={
  exited:boolean;exitCode:number|null;signal:string|null;
  stderr:'empty'|'javascript'|'native'|'other';
  report:{trigger:string;event:'out-of-memory'|'other';thread:'main'|'worker'|'unknown'}|null;
  errorName?:string;errorCode?:string;frames?:string[];nativeFrames?:string[];
};
const STDERR_BYTES=64*1024,REPORT_BYTES=8*1024*1024,FRAMES=8;
const TRIGGERS=new Set(['Exception','FatalError','OOMError','Signal','API']);

/** `build/service/main.js:12` or `node:internal/fs`; anything else is `external`,
 * without its function name. Lines that are not stack frames are dropped. */
export function reducedFrames(lines:readonly string[],root=process.cwd()):string[] {
  const base=root.replaceAll('\\','/').replace(/\/+$/,'').toLowerCase()+'/',frames:string[]=[];
  for(const line of lines){
    const match=/^\s*at (?:(.{1,200}?) \()?(.{1,1000}?):(\d{1,7}):\d{1,7}\)?\s*$/.exec(line);
    if(!match)continue;
    let file=match[2]!.replace(/^async /,'').replaceAll('\\','/').replace(/^file:\/\/(?:\/(?=[A-Za-z]:))?/,'');
    if(/^node:[\w/]{1,80}$/.test(file)){/* Runtime module. */}
    else if(file.toLowerCase().startsWith(base)&&/^(?:build|service|setup|shared|tests)\/[\w./-]{1,160}$/.test(file.slice(base.length)))file=file.slice(base.length);
    else file='external';
    const name=match[1]?.replace(/^(?:async|new) /,'').replace(/ \[as [^\]]*\]$/,'');
    frames.push(file==='external'?file:`${name&&/^[\w$.<>#]{1,80}$/.test(name)?name:'?'} ${file}:${match[3]}`);
    if(frames.length===FRAMES)break;
  }
  return frames;
}

/** Reduce a parsed Node diagnostic report and captured stderr to fixed fields. */
export function reducedEvidence(ended:{exited:boolean;exitCode:number|null;signal:string|null},stderr:string,report?:any,root?:string):ExitEvidence {
  const lines=stderr.split(/\r?\n/),thrown=reducedFrames(lines,root);
  const result:ExitEvidence={...ended,report:null,
    stderr:!stderr.trim()?'empty':/^(?:# Fatal|FATAL ERROR:|----- Native stack trace)/m.test(stderr)?'native':thrown.length?'javascript':'other'};
  const stack=Array.isArray(report?.javascriptStack?.stack)?report.javascriptStack.stack.filter((v:unknown)=>typeof v==='string'):[];
  const frames=stack.length?reducedFrames(stack,root):thrown;
  if(report?.header){
    const {trigger,event,threadId}=report.header;
    result.report={trigger:TRIGGERS.has(trigger)?trigger:'other',event:/out of memory/i.test(String(event))?'out-of-memory':'other',
      thread:threadId===0?'main':Number.isSafeInteger(threadId)?'worker':'unknown'};
    // Only the leading identifier: a native symbol may carry a file path.
    const native=(Array.isArray(report.nativeStack)?report.nativeStack:[]).slice(0,FRAMES)
      .map((frame:any)=>/^[A-Za-z_~][\w:~]{0,119}/.exec(String(frame?.symbol))?.[0]??'unknown');
    if(native.length)result.nativeFrames=native;
  }
  const message=typeof report?.javascriptStack?.message==='string'?report.javascriptStack.message:stderr;
  const errorName=/^(?:Uncaught )?([A-Z][A-Za-z]{0,40}Error|Error)\b/m.exec(message)?.[1];
  if(errorName)result.errorName=errorName;
  const code=/^'?((?:E|ERR_|SQLITE_|HPE_)[A-Z0-9_]{2,60})'?$/.exec(String(report?.javascriptStack?.errorProperties?.code??''))?.[1]
    ??/^\s*code: '((?:E|ERR_|SQLITE_|HPE_)[A-Z0-9_]{2,60})'/m.exec(stderr)?.[1];
  if(code)result.errorCode=code;
  if(frames.length)result.frames=frames;
  return result;
}

/** Node writes its report into the fixture's own temporary folder. Without one
 * the process runs unchanged and only its exit and stderr are recorded. */
export function exitRecorder(env:NodeJS.ProcessEnv){
  let folder:string|undefined;
  try{
    const parent=env.TEMP??env.TMPDIR;
    if(parent&&existsSync(parent))folder=mkdtempSync(path.join(parent,'native-report-'));
  }catch{/* Evidence is optional; never fail a test over it. */}
  const chunks:Buffer[]=[];let bytes=0,closed:Promise<void>|undefined;
  function report():unknown {
    if(!folder)return;
    try{
      const [latest]=readdirSync(folder).filter(name=>name.endsWith('.json')).map(name=>{
        const file=path.join(folder!,name),{mtimeMs,size}=statSync(file);return {file,mtimeMs,size};
      }).sort((a,b)=>b.mtimeMs-a.mtimeMs);
      if(latest&&latest.size<=REPORT_BYTES)return JSON.parse(readFileSync(latest.file,'utf8'));
    }catch{/* Missing or still incomplete. */}
  }
  return {
    args:folder?['--report-on-fatalerror','--report-uncaught-exception','--report-exclude-env','--report-exclude-network',`--report-directory=${folder}`]:[],
    watch(child:ChildProcess){
      closed=new Promise(resolve=>child.once('close',()=>resolve()));
      child.stderr?.on('error',()=>{});
      child.stderr?.on('data',(chunk:Buffer)=>{if(bytes<STDERR_BYTES)chunks.push(chunk.subarray(0,STDERR_BYTES-bytes));bytes+=chunk.length;});
    },
    /** Call only after a failure: waits briefly for the exit to be reported. */
    async collect(child:ChildProcess,waitMs=2000):Promise<ExitEvidence|undefined> {
      try{
        let timer:ReturnType<typeof setTimeout>|undefined;
        await Promise.race([closed,new Promise<void>(resolve=>{timer=setTimeout(resolve,waitMs);})]).finally(()=>clearTimeout(timer));
        const {exitCode,signalCode}=child;
        return reducedEvidence({exited:exitCode!==null||signalCode!==null,exitCode,signal:signalCode},Buffer.concat(chunks).toString('utf8'),report());
      }catch{return;}
    },
    remove(){if(folder)try{rmSync(folder,{recursive:true,force:true});}catch{/* The fixture root is removed as a whole. */}},
  };
}
