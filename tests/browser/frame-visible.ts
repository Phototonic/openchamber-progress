/** Whether a person can see a guest frame: some part of it is inside the window and inside every box that clips it,
 * and nothing covers the middle of that part. The host keeps closed panels loaded, so a loaded frame proves nothing.
 * It may also cut a panel off at a narrow window: the middle of the whole frame can then be off screen while the
 * panel is in plain sight, so only the visible part is tested.
 *
 * Runs inside the host page through its own source text, so it must not use anything from this module. */
export function frameVisible(this: Element): boolean {
  let { left, top, right, bottom } = this.getBoundingClientRect();
  const clip = (box: { left: number; top: number; right: number; bottom: number }) => {
    left = Math.max(left, box.left); top = Math.max(top, box.top);
    right = Math.min(right, box.right); bottom = Math.min(bottom, box.bottom);
  };
  clip({ left: 0, top: 0, right: innerWidth, bottom: innerHeight });
  for (let box = this.parentElement; box; box = box.parentElement)
    if (getComputedStyle(box).overflow !== 'visible') clip(box.getBoundingClientRect());
  return this.checkVisibility() && right > left && bottom > top && document.elementFromPoint((left + right) / 2, (top + bottom) / 2) === this;
}

type Send = (method: string, params?: object, session?: string) => Promise<any>;
/** Finds guests through every frame around them. `processes` lists the attached sessions: the frame each one holds, and
 * the session that holds that frame. */
export function guestFrames(send: Send, processes: ReadonlyMap<string, { frame: string; parent?: string }>, topFrame: string) {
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
  return { frameShown, frameOrigin };
}
