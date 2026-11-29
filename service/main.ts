import { readFileSync } from 'node:fs';
import { createProgressServer } from './server.ts';
import { SetupController } from './setup-controller.ts';
import { RELEASE } from '../shared/release.ts';
import { SetupError } from '../setup/lifecycle.ts';
import { PlatformError } from '../shared/platform.ts';
import { isSetupRequestWorker, runSetupRequestWorker } from './request-worker.ts';
import { TurnObservations } from './turn-observations.ts';

if(isSetupRequestWorker()) {
  runSetupRequestWorker();
} else {
let setup: SetupController | undefined;
try {
  const port=Number(process.env.OPENCHAMBER_SERVICE_PORT);const token=process.env.OPENCHAMBER_SERVICE_TOKEN;
  if(!Number.isInteger(port)||port<1||port>65535||!token)throw new Error();
  setup=new SetupController({env:process.env},()=>({plugin:readFileSync(new URL('../companion/index.js',import.meta.url),'utf8'),guidance:readFileSync(new URL('../companion/SKILL.md',import.meta.url),'utf8'),removal:readFileSync(new URL('../setup/main.js',import.meta.url),'utf8'),version:RELEASE}),undefined,undefined,new URL(import.meta.url));
  const observations=new TurnObservations(process.env.OPENCHAMBER_SERVICE_DATA_DIR);
  const admittedSetup=setup;
  const server=createProgressServer(undefined,token,undefined,setup,async event=>{
    const active=await admittedSetup.currentForRequest();
    if(active.store)observations.observe(active.store,event);
    else if(active.configured)throw new Error('session-event-unavailable');
  },observations);
  server.on('error',()=>{setup?.close();process.exitCode=1;});server.listen(port,'127.0.0.1');
  process.on('SIGTERM',()=>server.close(()=>{setup?.close();process.exit(0);}));
}catch(e){setup?.close();console.error(e instanceof SetupError||e instanceof PlatformError?e.code:'agent-progress-service-unavailable');process.exitCode=1;}
}
