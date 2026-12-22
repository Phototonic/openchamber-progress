import { readFileSync } from 'node:fs';
import { createServiceHost, OPENCHAMBER_HOST_CALLBACK_URL_ENV } from '@openchamber/sdk';
import { createProgressServer } from './server.ts';
import { SetupController } from './setup-controller.ts';
import { RELEASE } from '../shared/release.ts';
import { SetupError } from '../setup/lifecycle.ts';
import { PlatformError } from '../shared/platform.ts';
import { isSetupRequestWorker, runSetupRequestWorker } from './request-worker.ts';
import { isCompactionWorker, runCompactionWorker } from './storage-care.ts';
import { TurnObservations } from './turn-observations.ts';
import { SessionPlanMarkPublisher } from './session-plan-mark-publisher.ts';
import { SessionPlanMarkSource } from './session-plan-mark-source.ts';
import { confinedReader } from './openspec-root.ts';
import { fileRoute } from './openspec-files.ts';
import { createEvidenceLookup } from './openspec-evidence.ts';
import { createCommandRunner } from './openspec-cli.ts';
import { formatOpenSpecDiagnostic } from './openspec-diagnostics.ts';
import { createRunFolders, runtimeEnvironmentFromProcess } from './openspec-runfolder.ts';
import { protectedFolders } from './openspec-protected.ts';
import { createBeadsStores } from './beads-store.ts';
import { createBeadsCopies } from './beads-copy.ts';
import { createBeadsCommands } from './beads-cli.ts';
import { createBeadsService } from './beads-read.ts';
import { createBeadsLog } from './beads-diagnostics.ts';

/** Beads issue reading. While this is off its routes and health flag do not exist, and nothing looks for `.beads`, starts `bd` or makes a folder. */
const BEADS_ISSUES:boolean=false;
/** Stopping running commands may take the grace period of a signalled group; the whole shutdown stays inside the longer bound. */
const COMMAND_SHUTDOWN_BOUND_MS=2500,SHUTDOWN_BOUND_MS=4000;

if(isSetupRequestWorker()) {
  runSetupRequestWorker();
} else if(isCompactionWorker()) {
  runCompactionWorker();
} else {
let setup: SetupController | undefined;
let marks: SessionPlanMarkPublisher | undefined;
try {
  const port=Number(process.env.OPENCHAMBER_SERVICE_PORT);const token=process.env.OPENCHAMBER_SERVICE_TOKEN;
  if(!Number.isInteger(port)||port<1||port>65535||!token)throw new Error();
  setup=new SetupController({env:process.env},()=>({plugin:readFileSync(new URL('../companion/index.js',import.meta.url),'utf8'),guidance:readFileSync(new URL('../companion/SKILL.md',import.meta.url),'utf8'),removal:readFileSync(new URL('../setup/main.js',import.meta.url),'utf8'),version:RELEASE}),undefined,undefined,new URL(import.meta.url));
  // The run folders lie outside the managed binding folder and the progress store. Those are read when a command is about to
  // start, never at startup; when they cannot be determined the read throws and the command route is not used for it.
  const environment={...runtimeEnvironmentFromProcess([]),get protectedFolders(){return protectedFolders(process.env);}};
  const command=createCommandRunner({
    runFolders:createRunFolders({environment}),
    observe:event=>{
      const diagnostic=formatOpenSpecDiagnostic(event);
      if(diagnostic!==null) console.error('agent-progress-openspec',diagnostic);
    },
  });
  // Like the command route above, this starts nothing and creates no folder until a Beads request needs it.
  const observe=createBeadsLog(line=>console.error('agent-progress-beads',line));
  const beads=BEADS_ISSUES?createBeadsService({stores:createBeadsStores(),copies:createBeadsCopies({environment,observe}),commands:createBeadsCommands({observe})}):undefined;
  const observations=new TurnObservations(process.env.OPENCHAMBER_SERVICE_DATA_DIR);
  const admittedSetup=setup;
  const server=createProgressServer(undefined,token,undefined,setup,async event=>{
    const active=await admittedSetup.currentForRequest();
    if(active.store)observations.observe(active.store,event);
    else if(active.configured)throw new Error('session-event-unavailable');
  },observations,{
    // The OpenSpec routes: the confined reader, the file route, the command route and the evidence lookup. Building the command
    // route starts nothing and creates no folder: the first read that needs the `openspec` command resolves it, and only then
    // is a run folder made and the allowlisted command started. Health, Setup and the plan routes never reach it. The Store is
    // taken for each request, never held: a request that reopened it must not leave the lookup with a closed one.
    reader:confinedReader,files:fileRoute,command,
    evidence:createEvidenceLookup({store:async()=>(await admittedSetup.currentForRequest()).store??null}),
  },undefined,beads);
  if (process.env[OPENCHAMBER_HOST_CALLBACK_URL_ENV]) marks = new SessionPlanMarkPublisher(
    new SessionPlanMarkSource(() => admittedSetup.readManagedSelection()), createServiceHost({ env: process.env }));
  server.on('error',()=>{marks?.stop();setup?.close();process.exitCode=1;});
  server.listen(port,'127.0.0.1',()=>marks?.start());
  // SIGTERM and SIGINT end the service: commands still running are stopped and their run folders removed first, then the server closes.
  // The whole of it is bounded, so a stuck command or connection never keeps the service alive past the host's patience.
  let ending=false;
  const end=()=>{
    if(ending)return;ending=true;marks?.stop();
    const finish=()=>{setup?.close();process.exit(0);};
    setTimeout(finish,SHUTDOWN_BOUND_MS).unref();
    void Promise.race([Promise.allSettled([command.shutdown(),beads?.shutdown()]),new Promise<unknown>(resolve=>setTimeout(resolve,COMMAND_SHUTDOWN_BOUND_MS))]).finally(()=>{server.close(finish);server.closeIdleConnections();});
  };
  process.on('SIGTERM',end);process.on('SIGINT',end);
}catch(e){marks?.stop();setup?.close();console.error(e instanceof SetupError||e instanceof PlatformError?e.code:'agent-progress-service-unavailable');process.exitCode=1;}
}
