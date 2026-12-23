// The clipboard as OpenChamber gives it to an extension, for the fake host pages of the rendered drivers: the browser's own clipboard
// refuses in the guest's frame, and the host's `writeClipboard` takes 1 to 32,000 characters. A copy button that goes past the host
// therefore fails here as it does in the application.

/** Sent with each guest page. Real frames are sandboxed instead, which these drivers cannot do: they read the guest's document. */
export const GUEST_PERMISSIONS = ['permissions-policy', 'clipboard-read=(), clipboard-write=()'] as const;

/**
 * Script of the host page: `hostClipboard.answer(message, send)` answers a copy and is false for any other message. `copied` holds
 * what was copied. `refuse` refuses, and `hold` keeps each answer in `held` until it is called.
 */
export const HOST_CLIPBOARD = `window.hostClipboard={copied:[],refuse:false,hold:false,held:[],answer(m,send){
 if(m.type!=='clipboard-write')return false;
 const text=m.payload.text,ok=!this.refuse&&typeof text==='string'&&text.length>0&&text.length<=32000;
 const go=()=>{if(ok)this.copied.push(text);send({type:'result',id:m.id,ok,...(ok?{}:{code:'HOST_REJECTED',error:'Synthetic clipboard refusal'})})};
 if(this.hold)this.held.push(go);else go();
 return true;
}};`;
