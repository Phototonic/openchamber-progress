import type {ChildProcess} from 'node:child_process';

/** The processes a test file started itself, ended only through their own handles.
 * Windows hands the id of an exited process to a new one almost at once, and the
 * native test files run side by side as one user, so ending a process by a
 * remembered id can end one that belongs to another file. */
export function startedProcesses(){
  const children=new Set<ChildProcess>();
  return {
    add(child:ChildProcess){if(child.pid!==undefined)children.add(child);},
    /** `kill` does nothing once Node has seen the exit and closed the handle. */
    endAll(){for(const child of children)child.kill('SIGKILL');},
    /** How many exited processes' ids now belong to another process of this user. */
    reusedIds(){
      let count=0;
      for(const {pid,exitCode,signalCode} of children){
        if(exitCode===null&&signalCode===null)continue;
        try{process.kill(pid!,0);count++;}catch{/* Unused, or not ours to end. */}
      }
      return count;
    },
  };
}
