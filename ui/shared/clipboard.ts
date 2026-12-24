// The one way this interface copies text: OpenChamber writes it, in its own window. The frames run sandboxed without a clipboard
// permission, so the browser's own clipboard call always fails in them (docs/ui/summaries-sessions.md, Preview and copy).
import { GUEST_CLIPBOARD_TEXT_MAX, type HostClient } from '@openchamber/sdk';

/** `copied`: OpenChamber confirmed it. `too-long`: over its limit, so it was not asked. `refused`: anything else, also no answer in time. */
export type CopyResult = 'copied' | 'too-long' | 'refused';

/** Copies exactly `text`, or nothing. It is never cut. */
export async function copyText(host: Pick<HostClient, 'writeClipboard'>, text: string): Promise<CopyResult> {
  if (text.length > GUEST_CLIPBOARD_TEXT_MAX) return 'too-long';
  try { await host.writeClipboard(text); return 'copied'; } catch { return 'refused'; }
}
