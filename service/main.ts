import { readFileSync } from 'node:fs';
import { createServiceHost, OPENCHAMBER_HOST_CALLBACK_URL_ENV } from '@openchamber/sdk';
import { createProgressServer } from './server.ts';
import { SetupController } from './setup-controller.ts';
import { RELEASE } from '../shared/release.ts';
import { SetupError } from '../setup/lifecycle.ts';
import { PlatformError } from '../shared/platform.ts';
import { isSetupRequestWorker, runSetupRequestWorker } from './request-worker.ts';
import { TurnObservations } from './turn-observations.ts';
import { SessionPlanMarkPublisher } from './session-plan-mark-publisher.ts';
import { SessionPlanMarkSource } from './session-plan-mark-source.ts';
import { confinedReader } from './openspec-root.ts';
import { fileRoute } from './openspec-files.ts';
import { createEvidenceLookup } from './openspec-evidence.ts';
import { createCommandRunner } from './openspec-cli.ts';
import { createRunFolders, runtimeEnvironmentFromProcess } from './openspec-runfolder.ts';
import { managedBindingFile, managedDefaultStoreRoot, managedSourceRoots, readManagedBinding } from '../shared/managed-binding.ts';
import path from 'node:path';

if(isSetupRequestWorker()) {
  runSetupRequestWorker();
} else {
let setup: SetupController | undefined;
let marks: SessionPlanMarkPublisher | undefined;
try {
  const port=Number(process.env.OPENCHAMBER_SERVICE_PORT);const token=process.env.OPENCHAMBER_SERVICE_TOKEN;
  if(!Number.isInteger(port)||port<1||port>65535||!token)throw new Error();
  setup=new SetupController({env:process.env},()=>({plugin:readFileSync(new URL('../companion/index.js',import.meta.url),'utf8'),guidance:readFileSync(new URL('../companion/SKILL.md',import.meta.url),'utf8'),removal:readFileSync(new URL('../setup/main.js',import.meta.url),'utf8'),version:RELEASE}),undefined,undefined,new URL(import.meta.url));
  // The run folders lie outside the managed binding folder and the progress store. Those are read when a command is about to
  // start, never at startup; when they cannot be determined the read throws and the command route is not used for it.
  const command=createCommandRunner({runFolders:createRunFolders({environment:{...runtimeEnvironmentFromProcess([]),get protectedFolders(){
    const binding=readManagedBinding(process.env);
    return [path.dirname(managedBindingFile(process.env)),managedDefaultStoreRoot(managedSourceRoots(process.env).dataRoot),...(binding?[path.dirname(binding.database)]:[])];
  }}})});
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
  });
  if (process.env[OPENCHAMBER_HOST_CALLBACK_URL_ENV]) marks = new SessionPlanMarkPublisher(
    new SessionPlanMarkSource(() => admittedSetup.readManagedSelection()), createServiceHost({ env: process.env }));
  server.on('error',()=>{marks?.stop();setup?.close();process.exitCode=1;});
  server.listen(port,'127.0.0.1',()=>marks?.start());
  // Run folders of commands still being stopped are removed before the service ends, within a short bound.
  process.on('SIGTERM',()=>{marks?.stop();server.close(()=>{void Promise.race([command.drain(),new Promise<void>(resolve=>setTimeout(resolve,2000))]).finally(()=>{setup?.close();process.exit(0);});});});
}catch(e){marks?.stop();setup?.close();console.error(e instanceof SetupError||e instanceof PlatformError?e.code:'agent-progress-service-unavailable');process.exitCode=1;}
}
