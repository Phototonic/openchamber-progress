/** Real web UI/CDP driver. No SDK shell, browser attachment or synthetic host replies. */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { once } from 'node:events';
import { javascriptLiteral as literal } from '../../shared/javascript-literal.ts';
import { configureFreshSetup } from './fresh-setup-fixture.ts';
import { frameVisible } from './frame-visible.ts';

export async function ensureManagedRailOpen(io:{
  hostOpen:()=>Promise<boolean>;
  toggle:()=>Promise<void>;waitForGuest:()=>Promise<unknown>;
}) {
  if(!await io.hostOpen())await io.toggle();
  await io.waitForGuest();
}

export async function managedBrowser(options:{chromium:string;root:string;artifacts:string;url:string}) {
  const {root,artifacts,url}=options,profile=`${root}/browser`;
  // Headless builds disagree on whether this machine has a mouse, and below 768 px the host shows touch devices its phone
  // layout instead of this one. Every build is told it has a mouse and no touch.
  const mouse='--blink-settings=primaryHoverType=2,availableHoverTypes=2,primaryPointerType=4,availablePointerTypes=4';
  const browser=spawn(options.chromium,['--headless=new',mouse,'--no-sandbox','--remote-debugging-address=127.0.0.1','--remote-debugging-port=0',`--user-data-dir=${profile}`,'--no-first-run','--disable-background-networking','--disable-sync','--disable-extensions','--window-size=1440,1100','about:blank'],{stdio:'ignore'});
  let ws:WebSocket|undefined;
  const wait=async<T>(fn:()=>Promise<T>,ok:(v:T)=>boolean,label:string,ms=20000)=>{for(const end=Date.now()+ms;;){const v=await fn();if(ok(v))return v;assert.ok(Date.now()<end,label);await new Promise(r=>setTimeout(r,50));}};
  const stop=async()=>{ws?.close();if(browser.exitCode===null&&!browser.signalCode){const done=once(browser,'exit');browser.kill('SIGTERM');const timer=setTimeout(()=>browser.kill('SIGKILL'),3000);try{await done;}finally{clearTimeout(timer);}}};
  try {
    const port=await wait(async()=>existsSync(`${profile}/DevToolsActivePort`)?readFileSync(`${profile}/DevToolsActivePort`,'utf8').split('\n')[0]:'',Boolean,'browser ready');
    const targets=await wait<any[]>(async()=>(await(await fetch(`http://127.0.0.1:${port}/json/list`)).json()) as any[],v=>v.some(t=>t.type==='page'),'browser page target');
    ws=new WebSocket(targets.find(t=>t.type==='page').webSocketDebuggerUrl);
    await new Promise<void>((r,j)=>{ws!.onopen=()=>r();ws!.onerror=()=>j(new Error('browser connection'));});
    let next=0;const pending=new Map<number,{resolve:(v:any)=>void;reject:(e:Error)=>void;sessionId?:string}>(),events:any[]=[];
    // A frame the browser runs in a process of its own is reached through its own session, and so are the frames below it.
    const autoAttach={autoAttach:true,waitForDebuggerOnStart:false,flatten:true},processes=new Map<string,{frame:string;parent?:string}>();
    let servicePause:((event:any)=>void)|undefined;
    const send=(method:string,params:object={},sessionId?:string)=>new Promise<any>((r,j)=>{const id=++next;pending.set(id,{resolve:r,reject:j,sessionId});ws!.send(JSON.stringify({id,method,params,...(sessionId?{sessionId}:{})}));});
    // The browser never answers a command whose guest process has gone, so its caller would wait for ever.
    const abandon=(gone:(sessionId?:string)=>boolean)=>{for(const [id,p] of pending)if(gone(p.sessionId)){pending.delete(id);p.reject(new Error('browser target gone'));}};
    ws.onclose=()=>abandon(()=>true);
    ws.onmessage=e=>{const m=JSON.parse(String(e.data)),p=pending.get(m.id);if(p){pending.delete(m.id);m.error?p.reject(new Error(m.error.message)):p.resolve(m.result);}else{events.push(m);if(m.method==='Fetch.requestPaused')servicePause?.(m);if(m.method==='Target.attachedToTarget'){processes.set(m.params.sessionId,{frame:m.params.targetInfo.targetId,parent:m.sessionId});for(const [method,params] of [['Runtime.enable',{}],['Target.setAutoAttach',autoAttach]] as const)void send(method,params,m.params.sessionId).catch(()=>{});}if(m.method==='Target.detachedFromTarget')abandon(session=>session===m.params.sessionId);}};
    const evaluate=async<T=any>(expression:string,contextId?:number,sessionId?:string):Promise<T>=>{const r=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true,...(contextId?{contextId}:{})},sessionId);if(r.exceptionDetails)throw new Error('browser evaluation failed');return r.result.value;};
    const screenshots:string[]=[];
    const shot=async(name:string)=>{const r=await send('Page.captureScreenshot',{format:'png'});writeFileSync(`${artifacts}/${name}.png`,Buffer.from(r.data,'base64'));screenshots.push(`${name}.png`);};
    const key=async(key:string,code=key)=>{await send('Input.dispatchKeyEvent',{type:'keyDown',key,code});await send('Input.dispatchKeyEvent',{type:'keyUp',key,code});};
    const pointer=async(x:number,y:number)=>{await send('Input.dispatchMouseEvent',{type:'mouseMoved',x,y});await send('Input.dispatchMouseEvent',{type:'mousePressed',x,y,button:'left',clickCount:1});await send('Input.dispatchMouseEvent',{type:'mouseReleased',x,y,button:'left',clickCount:1});};
    const click=async(expression:string)=>{
      const locate=()=>evaluate<any>(`(()=>{const e=${expression};if(!e||!e.checkVisibility())return null;e.scrollIntoView({block:'nearest'});const r=e.getBoundingClientRect(),p={x:r.x+r.width/2,y:r.y+r.height/2},hit=document.elementFromPoint(p.x,p.y);return hit&&(hit===e||e.contains(hit))?p:null})()`);
      let p=await wait<any>(locate,Boolean,'actionable host control: '+expression);
      await send('Input.dispatchMouseEvent',{type:'mouseMoved',...p});
      await evaluate('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
      let previous='';
      p=await wait<any>(async()=>{await evaluate('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');const point=await locate(),current=JSON.stringify(point),stable=point&&current===previous;previous=current;return stable?point:null;},Boolean,'settled host control: '+expression);await pointer(p.x,p.y);
    };
    const text=(value:string)=>`[...document.querySelectorAll('button,[role="tab"],[role="menuitem"],label,span')].find(e=>e.checkVisibility()&&(e.textContent.trim()===${literal(value)}||e.getAttribute('aria-label')===${literal(value)}||e.getAttribute('title')===${literal(value)}))`;
    const topFrame:string=targets.find(t=>t.type==='page').id;
    /** The element that holds a frame, in the session that can reach it. */
    const frameOwner=async(frame:string,session?:string)=>{
      const own=session===undefined?undefined:processes.get(session),holder=own?.frame===frame?own.parent:session;
      return {node:(await send('DOM.getFrameOwner',{frameId:frame},holder)).backendNodeId as number,session:holder};
    };
    let walks=0;
    /** OpenChamber 2.8.2 holds the guest's frame itself; 2.10.2 and later put a frame of their own between them. A
     * person sees the guest only if every frame around it is visible in the page that holds it. */
    const frameShown=async(frame:string,session?:string)=>{
      const objectGroup=`visible-guest-${++walks}`; // Several guests may be looked for at once.
      while(frame!==topFrame){
        const owner=await frameOwner(frame,session);
        const on=async(objectId:string,fn:unknown,returnByValue:boolean)=>(await send('Runtime.callFunctionOn',{objectId,functionDeclaration:String(fn),returnByValue,objectGroup},owner.session)).result;
        try{
          const {object}=await send('DOM.resolveNode',{backendNodeId:owner.node,objectGroup},owner.session);
          if(!(await on(object.objectId,frameVisible,true))?.value)return false;
          // A document's root element carries the id of the frame it is shown in.
          const page=await on(object.objectId,'function(){return this.ownerDocument.documentElement;}',false);
          frame=(await send('DOM.describeNode',{objectId:page.objectId},owner.session)).node.frameId;session=owner.session;
        }finally{await send('Runtime.releaseObjectGroup',{objectGroup},owner.session);}
      }
      return true;
    };
    /** Where a frame starts in the window. A session measures from the corner of its own outermost frame. */
    const frameOrigin=async(frame:string,session?:string)=>{
      let x=0,y=0;
      for(;;){
        const owner=await frameOwner(frame,session),{model}=await send('DOM.getBoxModel',{backendNodeId:owner.node},owner.session);
        x+=model.content[0];y+=model.content[1];
        if(owner.session===undefined)return {x,y};
        session=owner.session;frame=processes.get(session)!.frame;
      }
    };
    const guestContext=async(surface:string)=>{
      for(const event of events.filter(e=>e.method==='Runtime.executionContextCreated'&&e.params.context.auxData?.isDefault).toReversed()) {
        try{
          if(!await evaluate(`document.querySelector('[data-surface]')?.getAttribute('data-surface')===${literal(surface)}&&!document.documentElement.hasAttribute('data-ap-hidden')`,event.params.context.id,event.sessionId))continue;
          const frame=event.params.context.auxData.frameId;
          if(!await frameShown(frame,event.sessionId))continue;
          return {id:event.params.context.id,frame,sessionId:event.sessionId};
        }catch{}
      }return null;
    };
    const guest=async<T=any>(surface:string,expression:string):Promise<T|null>=>{const context=await guestContext(surface);if(!context)return null;
      try{return await evaluate<T>(expression,context.id,context.sessionId);}
      catch(e){if(e instanceof Error&&e.message==='browser target gone')return null;throw e;}
    };
    const serviceRequest=(m:any):{path?:string;method?:string}|undefined=>{
      try{return JSON.parse(m.params.request.postData??'{}');}catch{return undefined;}
    };
    // Hold an actual completed host response, without fabricating SDK data.
    // Other requests keep flowing so a context switch is independently observable.
    const holdNextServiceReply=async(route:string)=>{
      assert.equal(servicePause,undefined,'only one response barrier at a time');
      let held:any,released=false;const errors:Error[]=[];
      const resume=(m:any)=>send('Fetch.continueResponse',{requestId:m.params.requestId},m.sessionId).catch(e=>errors.push(e));
      servicePause=m=>{
        const request=serviceRequest(m);
        if(!held&&request?.path===route)held=m;else void resume(m);
      };
      await send('Fetch.enable',{patterns:[{urlPattern:'*/api/guests/agent-progress-probe/service/request*',requestStage:'Response'}]});
      return {
        wait:()=>wait(async()=>!!held,Boolean,'real host service reply held'),
        release:async()=>{if(released)return;released=true;if(held)await resume(held);await send('Fetch.disable');servicePause=undefined;assert.equal(errors.length,0,'response barrier transport');},
      };
    };
    const setupStatusBarrier=async()=>{
      assert.equal(servicePause,undefined,'only one service barrier at a time');
      const inFlight=new Set<string>(),held:any[]=[],errors:Error[]=[];
      let hold=false,closing=false;
      const resume=(m:any,track=false)=>send('Fetch.continueRequest',{requestId:m.params.requestId,...(track?{interceptResponse:true}:{})},m.sessionId);
      servicePause=m=>{
        const {requestId,responseStatusCode,responseErrorReason}=m.params;
        if(responseStatusCode!==undefined||responseErrorReason!==undefined){
          inFlight.delete(requestId);
          void send('Fetch.continueResponse',{requestId},m.sessionId).catch(e=>errors.push(e));
          return;
        }
        const request=serviceRequest(m);
        if(!closing&&request?.method==='POST'&&request.path==='/v1/setup/managed-step'){
          // A real response is emitted only after the Setup worker releases its slot. The first explicit Setup
          // operation waits for the status reads already on their way, and later ones wait until they are all done.
          hold=true;
          void wait(async()=>inFlight.size===0||closing,Boolean,'in-flight Setup status settled').then(()=>resume(m)).catch(e=>errors.push(e));
          return;
        }
        if(closing||request?.method!=='GET'||request.path!=='/v1/setup'){void resume(m).catch(e=>errors.push(e));return;}
        if(hold){held.push(m);return;}
        inFlight.add(requestId);
        void resume(m,true).catch(e=>errors.push(e));
      };
      await send('Fetch.enable',{patterns:[{urlPattern:'*/api/guests/agent-progress-probe/service/request*',requestStage:'Request'}]});
      return {
        /** For a caller that runs Setup operations itself, outside the browser. */
        settle:async()=>{
          hold=true;
          await wait(async()=>{assert.equal(errors.length,0,'Setup status barrier transport');return inFlight.size===0;},Boolean,'in-flight Setup status settled');
        },
        release:async()=>{
          closing=true;
          try{await Promise.all(held.map(m=>resume(m)));}
          finally{await send('Fetch.disable');servicePause=undefined;}
          assert.equal(errors.length,0,'Setup status barrier transport');
        },
      };
    };
    const guestClick=async(surface:string,selector:string,beforeProbe?:()=>Promise<void>)=>{
      // Center controls so a long Setup review cannot leave its checkbox at a clipped edge.
      const found=await wait<any>(async()=>{if(beforeProbe)await beforeProbe();const context=await guestContext(surface);if(!context)return null;await evaluate(`document.querySelector(${literal(selector)})?.scrollIntoView({block:'center',behavior:'instant'})`,context.id,context.sessionId);await evaluate('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');const local=await evaluate<any>(`(()=>{const e=document.querySelector(${literal(selector)});if(!e||!e.checkVisibility())return null;const r=e.getBoundingClientRect(),p={x:r.x+r.width/2,y:r.y+r.height/2},hit=document.elementFromPoint(p.x,p.y);return hit&&(hit===e||e.contains(hit))?p:null})()`,context.id,context.sessionId);return local?{context,local}:null;},Boolean,`visible actionable guest control: ${surface} ${selector}`);
      const {context,local}=found;
      const origin=await frameOrigin(context.frame,context.sessionId);await pointer(local.x+origin.x,local.y+origin.y);
    };
    await send('Page.enable');await send('Runtime.enable');await send('Network.enable');await send('Target.setAutoAttach',autoAttach);
    await send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
    await send('Page.navigate',{url});await wait(()=>evaluate('document.readyState'),v=>v==='complete','actual web UI');
    const install=async(extension:string)=>{
      await click(text('Settings'));await click(text('Extensions'));
      await wait(()=>evaluate('document.body.innerText'),v=>v.includes('Extensions'),'extension settings');
      // Host UI owns installation and its capability approval. No install/grant API shortcut.
      await click(text('Add extension'));
      const input=`[...document.querySelectorAll('input')].find(e=>e.checkVisibility()&&/path|folder|url/i.test(e.placeholder))`;
      await click(input);await send('Input.insertText',{text:extension});
      await click(`[...document.querySelectorAll('button')].findLast(e=>e.checkVisibility()&&/^(Install|Add|Install extension)$/.test(e.textContent.trim()))`);
      await wait(()=>evaluate('document.body.innerText'),v=>v.includes('Add a plugin to OpenCode')&&v.includes('Allow and enable'),'visible plugin disclosure');
      await shot('approval');await click(text('Allow and enable'));
      await wait(()=>evaluate('document.body.innerText'),v=>!v.includes('Allow and enable'),'approval accepted');await key('Escape');
    };
    const openRail=async()=>{
      // Retained host panels can be open before their guest is discoverable.
      // Use host selection to decide whether to toggle, then wait for the guest.
      const control=`document.querySelector('button[data-context-surface="plugin:agent-progress-probe"]')`;
      await ensureManagedRailOpen({
        hostOpen:async()=>(await wait(()=>evaluate(`${control}?.getAttribute("aria-pressed")`),v=>v==='true'||v==='false','host rail selection'))==='true',
        toggle:()=>click(control),
        waitForGuest:()=>wait(()=>guest('panel','!!document.querySelector("[data-surface]")'),Boolean,'rail open'),
      });
    };
    const openBoard=async(expectedState='[data-testid=empty-state],[data-testid=plan-list-heading],[data-testid=plan-title]')=>{
      if(await guestContext('panel'))await click(`[...document.querySelectorAll('button[aria-label="Close panel"]')].findLast(e=>e.checkVisibility())`);
      if(!await guestContext('page'))await click(`[...document.querySelectorAll('button')].find(e=>e.checkVisibility()&&e.textContent.trim()==='Agent progress')`);
      await wait(()=>guestContext('page'),Boolean,'visible board');
      await wait(()=>guest('page',`!document.querySelector("[data-testid=state-loading],[data-testid=detail-loading]")&&!!document.querySelector(${literal(expectedState)})?.checkVisibility()`),Boolean,'board initial read settled');
    };
    const moreItem=async(surface:'panel'|'page',item:string)=>{
      // The rail has no Settings gear: its Settings rows live behind More, then its Settings row.
      const rail=surface==='panel'&&item!=='sessions';
      const trigger=item==='sessions'||rail?'more-trigger':'settings-trigger';
      await guestClick(surface,`[data-testid="more-${item}"]`,async()=>{
        // The shell can replace the transient menu when live progress repaints.
        // Open only a known closed menu before looking for its actionable row.
        const selector=`[data-testid="${trigger}"]`;
        if(await guest(surface,`document.querySelector(${literal(selector)})?.getAttribute('aria-expanded')==='false'`))
          await guestClick(surface,selector);
        if(rail&&!await guest(surface,`!!document.querySelector("[data-testid=more-${item}]")?.checkVisibility()`)&&await guest(surface,'!!document.querySelector("[data-testid=more-settings]")?.checkVisibility()'))
          await guestClick(surface,'[data-testid="more-settings"]');
      });
    };
    const language=async(surface:'panel'|'page',value:'en'|'ru'|'zh-CN')=>{
      await guestClick(surface,`[data-testid="more-language-${value}"]:not(:disabled)`,async()=>{
        if(!await guest(surface,'!!document.querySelector("[data-testid=more-language-back]")?.checkVisibility()'))
          await moreItem(surface,'language');
      });
      await wait(()=>guest(surface,'document.documentElement.lang'),v=>v===value,'rendered interface language');
    };
    const openSetup=async(surface:'panel'|'page')=>{
      if(!await guest(surface,'!!document.querySelector("[data-testid=surface-panel-setup]")'))await moreItem(surface,'setup');
      await wait(()=>guest(surface,'!!document.querySelector("[data-testid=setup-details]")'),Boolean,'managed Setup status');
    };
    const configure=async()=>{
      const barrier=await setupStatusBarrier();
      try {
        await openRail();await openSetup('panel');
        await configureFreshSetup({click:selector=>guestClick('panel',selector),wait:async(condition,label)=>{
          await wait(async()=>{
            const state=await guest<{ready:boolean;refusal?:string}>('panel',`(()=>{const d=document;return {ready:${condition},refusal:d.querySelector('[data-testid="setup-migration-failure"]')?.dataset.code}})()`);
            assert.ok(!state?.refusal,`${label} refused: ${state?.refusal}`);
            return state?.ready;
          },Boolean,label,180000);
          if(label==='fresh review')await shot('configuration-review');
        }});
      } finally {await barrier.release();}
      await openBoard();await openSetup('page');
      await wait(()=>guest('page',`(()=>{const d=document.querySelector('[data-testid="setup-details"]'),b=document.querySelector('[data-testid="setup-disable"] button');return !!b?.checkVisibility()&&!d.open&&!!(b.compareDocumentPosition(d)&4)&&!!d.querySelector('[data-testid="setup-disclosure"]')})()`),Boolean,'configured Setup controls precede closed Details');
      await shot('configured');
    };
    const selectSession=async(title:string)=>{await click(`[...document.querySelectorAll('[data-session-row-main]')].find(e=>e.innerText.includes(${literal(title)}))`);await wait(()=>evaluate(`document.querySelector('[data-session-row-box][aria-current="page"]')?.innerText.includes(${literal(title)})&&!!document.querySelector('[data-chat-column="main"] [contenteditable="true"]')`),Boolean,'session chat selected');};
    const park=async()=>{
      const navigation=events.length;
      await send('Page.navigate',{url:'about:blank'});
      await wait(async()=>events.slice(navigation).some(e=>e.method==='Page.loadEventFired')&&await evaluate('location.href==="about:blank"'),Boolean,'host page unloaded');
    };
    const setupShot=async(name:string,selector:string,beforeSetup?:string)=>{
      // After test-side external mutations, a user-equivalent page refresh
      // obtains a new status read rather than waiting for the guest's refresh.
      const navigation=events.length;
      if(await evaluate('location.href==="about:blank"'))await send('Page.navigate',{url});else await send('Page.reload');
      // readyState can still describe the OLD document immediately after reload.
      // Wait for this navigation's load event before inspecting the new target.
      await wait(async()=>events.slice(navigation).some(e=>e.method==='Page.loadEventFired'),Boolean,'fresh host page loaded');
      // A fault injection can deliberately refuse a progress read. Wait for
      // that visible board state before opening Setup instead of requiring plans.
      await openBoard(beforeSetup);
      await openSetup('page');
      await wait(()=>guest('page',`!!document.querySelector(${literal(selector)})`),Boolean,'current Setup state');
      if(await guest('page',`!!document.querySelector(${literal(selector)})?.closest('[data-testid="setup-details"]:not([open])')`))
        await guestClick('page','[data-testid="setup-details-summary"]');
      await wait(()=>guest('page',`!!document.querySelector(${literal(selector)})?.checkVisibility()`),Boolean,'visible Setup state');
      await shot(name);
    };
    const observedChatDirectories=()=>{
      const paths=new Set<string>(),prefix=`${root}/home/.config/openchamber/chats/`;
      for(const event of events.filter(e=>e.method==='Network.requestWillBeSent')) {
        let text=event.params.request.url+'\n'+(event.params.request.postData??'');
        for(let n=0;n<3;n++){const at=text.indexOf(prefix);if(at>=0){const suffix=text.slice(at+prefix.length).match(/^\d{4}-\d{2}-\d{2}\/session-[a-f0-9-]+/);if(suffix)paths.add(prefix+suffix[0]);}try{text=decodeURIComponent(text);}catch{break;}}
      }return [...paths];
    };
    const theme=(value:'light'|'dark')=>send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'},{name:'prefers-color-scheme',value}]});
    /** Opens one surface from the chat, waits until it shows the plan, and takes a picture of the whole window. */
    const view=async(surface:'panel'|'status'|'page',done:number,total:number,revision:number,picture:string,inTheme?:'light'|'dark')=>{
      const label={panel:'rail',status:'Work Status',page:'board'}[surface];
      const matches=(v:any)=>v?.title==='Managed acceptance plan'&&v.done===String(done)&&v.total===String(total)&&v.revision===String(revision)&&!v.loading;
      const reading=()=>guest(surface,`(()=>{const root=document.querySelector('[data-surface]'),counts=root?.querySelector('[data-testid="counts"]');return {title:root?.querySelector('[data-testid="plan-title"],[data-testid="status-plan-title"]')?.textContent,revision:root?.querySelector('[data-testid="plan-P-managed"]')?.getAttribute('data-revision'),done:counts?.getAttribute('data-done'),total:counts?.getAttribute('data-total'),loading:!!root?.querySelector('[data-testid="state-loading"],[data-testid="detail-loading"]')}})()`);
      if(surface==='panel')await openRail();
      else if(surface==='page')await openBoard();
      else {
        if(await guestContext('panel'))await click(`[...document.querySelectorAll('button[aria-label="Close panel"]')].findLast(e=>e.checkVisibility())`);
        if(!await evaluate(`document.querySelector('button[aria-label="Toggle work-status panel"]')?.getAttribute('aria-pressed')==='true'`))await click(`document.querySelector('button[aria-label="Toggle work-status panel"]')`);
      }
      const shown=await wait(reading,matches,`${label} revision counts`);
      if(inTheme)await wait(()=>guest(surface,'document.documentElement.getAttribute("data-oc-theme")'),v=>v===inTheme,`${label} in the ${inTheme} theme`);
      // The host fades a view in even with reduced motion; a picture taken halfway shows washed-out colours.
      await wait(()=>evaluate(`!document.getAnimations().some(a=>a.playState==='running'&&Number.isFinite(a.effect?.getComputedTiming().endTime))&&
        [...document.querySelectorAll('iframe')].filter(e=>e.checkVisibility({opacityProperty:true})).every(e=>{for(let p=e;p;p=p.parentElement)if(getComputedStyle(p).opacity!=='1')return false;return true;})`),Boolean,`${label} settled`);
      await shot(picture);return shown;
    };
    const views=async(done:number,total:number,revision:number)=>{
      await selectSession('Managed acceptance');
      return {panel:await view('panel',done,total,revision,`rail-r${revision}`),status:await view('status',done,total,revision,`status-r${revision}`),
        page:await view('page',done,total,revision,`board-r${revision}`)};
    };
    const failure=async()=>{await shot('failure').catch(()=>{});writeFileSync(`${artifacts}/failure-dom.json`,JSON.stringify(await evaluate('({text:document.body.innerText,buttons:[...document.querySelectorAll("button")].map(e=>({text:e.innerText,label:e.getAttribute("aria-label"),title:e.title})),inputs:[...document.querySelectorAll("input")].map(e=>({placeholder:e.placeholder,type:e.type}))})').catch(()=>null),null,2));};
    // One scripted tool part per native assistant message. Resolve by that actual
    // transcript message identity, then its accessible header, not a CSS class.
    const toolHeader=(message:string)=>`[...document.querySelectorAll('[data-chat-column="main"] [data-message-id='+CSS.escape(${literal(message)})+'] [role="button"]')].find(e=>e.querySelector('[title]'))`;
    const rowState=(message:string):Promise<any>=>evaluate(`(()=>{const e=${toolHeader(message)};if(!e)return null;const body=e.nextElementSibling,icon=e.querySelector('use'),glyph=icon&&document.querySelector(icon.getAttribute('href'));return {message:e.closest('[data-message-id]')?.getAttribute('data-message-id'),title:e.querySelector('[title]')?.getAttribute('title'),header:e.innerText,expanded:body?.getAttribute('aria-hidden')==='false',body:body?.innerText??'',icon:icon?.getAttribute('href'),glyph:!!glyph?.querySelector('path'),error:!!e.querySelector('[style*="--status-error"]'),tabIndex:e.tabIndex,width:e.getBoundingClientRect().width}})()`);
    const revealRow=async(message:string)=>{
      await wait(async()=>{
        const found=await evaluate(`(()=>{const e=${toolHeader(message)};if(e){e.scrollIntoView({block:'center'});return true;}let node=document.querySelector('[data-chat-column="main"] [data-message-id]');while(node){if(node.scrollHeight>node.clientHeight&&/auto|scroll/.test(getComputedStyle(node).overflowY)){const first=node.querySelector('[data-message-id]')?.getAttribute('data-message-id');node.scrollTop+=first&&first>${literal(message)}?-node.clientHeight/2:node.clientHeight/2;break;}node=node.parentElement;}return false;})()`);
        await evaluate('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');return found&&!!await rowState(message);
      },Boolean,'native transcript message revealed');
    };
    const rowToggle=async(message:string,expanded:boolean,method:'pointer'|'Enter'|'Space'='pointer')=>{
      await revealRow(message);
      if((await rowState(message)).expanded===expanded)return;
      if(method==='pointer'){
        let prior='';
        const point=await wait<any>(async()=>{
          await evaluate('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
          const p=await evaluate(`(()=>{const e=${toolHeader(message)};if(!e)return null;const r=e.getBoundingClientRect(),x=r.x+8,y=r.y+r.height/2,hit=document.elementFromPoint(x,y);if(hit&&e.contains(hit))return {x,y};e.scrollIntoView({block:'center',behavior:'instant'});return null;})()`);
          const current=JSON.stringify(p),stable=p&&current===prior;prior=current;return stable?p:null;
        },Boolean,'settled actionable native tool header');
        await pointer(point.x,point.y);
      }
      else {await evaluate(`(${toolHeader(message)}).focus()`);await key(method==='Space'?' ':method,method);}
      await wait(()=>rowState(message),v=>v?.expanded===expanded,`native body disclosure ${method} ${expanded}`);
    };
    const reportRow=async(message:string,output:string,nativeError=false)=>{
      const saved=nativeError?null:JSON.parse(output),card=saved?.title?[saved.title,...(saved.done?[`${saved.done} done`]:[]),'Open']:null;
      await wait(()=>rowState(message),v=>v?.title==='Agent progress report','neutral report title');
      await rowToggle(message,false);await send('Input.dispatchMouseEvent',{type:'mouseMoved',x:1,y:1});
      const collapsed=await rowState(message);assert.equal(collapsed.message,message);assert.equal(collapsed.icon,'#oc-list-check-2');assert.ok(collapsed.glyph);assert.equal(collapsed.tabIndex,0);
      assert.equal(collapsed.header.replace(/\s+/g,' ').trim(),['Agent progress report',...(saved?.title?[saved.title,...(saved.done?[saved.done]:[])]:[])].join(' '),'plan and recorded count, no outcome');
      await rowToggle(message,true,'pointer');
      // Native error UI flattens whitespace; receipt bodies must retain their
      // actual serialized text. Do not force the error through our text layout.
      const expanded=await wait(()=>rowState(message),v=>card?card.every(part=>v?.body.toLowerCase().includes(part.toLowerCase())):nativeError?v?.body.replace(/\s+/g,' ').includes(output.replace(/\s+/g,' ')):v?.body.includes(output),'literal native output');
      if(nativeError)assert.equal(expanded.error,true,'native error styling retained');
      await rowToggle(message,false,'Enter');await rowToggle(message,true,'Space');
      return {message,title:collapsed.title,icon:collapsed.icon,glyph:collapsed.glyph,collapsed:true,literalOutput:!card,card:!!card,pointer:true,enter:true,space:true,nativeError:expanded.error};
    };
    const rowShot=async(name:string,messages:string[])=>{
      await send('Emulation.setDeviceMetricsOverride',{width:1440,height:1900,deviceScaleFactor:1,mobile:false});
      for(const message of messages)await rowToggle(message,true);
      await revealRow(messages[0]);await send('Input.dispatchMouseEvent',{type:'mouseMoved',x:1,y:1});
      await evaluate('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');await shot(name);
      await send('Emulation.clearDeviceMetricsOverride');
    };
    const genericRow=async(message:string)=>{
      const row=await wait<any>(()=>evaluate(`(()=>{const e=document.querySelector('[data-chat-column="main"] [data-message-id='+CSS.escape(${literal(message)})+']');if(!e)return null;e.scrollIntoView({block:'center'});return {text:e.innerText,icons:[...e.querySelectorAll('use')].map(n=>n.getAttribute('href'))};})()`),Boolean,'generic native message');
      // The host's humanized generic name happens to equal our neutral label;
      // the actual generic glyph, not different wording, proves rule retirement.
      assert.ok(!row.icons.includes('#oc-list-check-2'));assert.ok(row.icons.includes('#oc-tools')||row.text.includes('Read File'));return row;
    };
    const reloadChat=async()=>{const at=events.length;await send('Page.reload');await wait(async()=>events.slice(at).some(e=>e.method==='Page.loadEventFired'),Boolean,'reloaded chat');};
    const narrow=async(message:string,output:string)=>{
      await send('Emulation.setDeviceMetricsOverride',{width:390,height:1000,deviceScaleFactor:1,mobile:false});
      await rowToggle(message,false);await rowToggle(message,true,'Space');
      const row=await wait(()=>rowState(message),v=>v?.body.replace(/\s+/g,' ').includes(output.replace(/\s+/g,' ')),'narrow native error output');
      assert.ok(row.width<=390);
      await evaluate(`(${toolHeader(message)}).parentElement.scrollIntoView({block:'center',behavior:'instant'})`);
      await evaluate('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
      await send('Input.dispatchMouseEvent',{type:'mouseMoved',x:1,y:1});await shot('narrow');
      await send('Emulation.clearDeviceMetricsOverride');return {width:390,headerWidth:row.width,literalOutput:true,keyboardDisclosure:true};
    };
    return {install,configure,views,view,theme,park,setupShot,observedChatDirectories,selectSession,shot,stop,failure,guest,language,reportRow,rowShot,rowToggle,genericRow,reloadChat,narrow,screenshots:()=>screenshots,console:()=>({exceptions:events.filter(e=>e.method==='Runtime.exceptionThrown').length}),
      nativeControls:{send,evaluate,click,text,wait,key,openRail,openBoard,openSetup,moreItem,guestContext,guestClick,holdNextServiceReply,setupStatusBarrier,events}};
  }catch(e){await stop();throw e;}
}
