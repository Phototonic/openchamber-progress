import { DeviceChoice, type DeviceStorage, type DeviceStorageValue } from './device-choice.ts';
import { resolveLanguage, type InterfaceLanguage, type LanguagePreference } from './i18n.ts';

export type LanguageStorageValue = DeviceStorageValue;
export type LanguageStorage = DeviceStorage;
export interface LanguageSnapshot {
  readonly language: InterfaceLanguage;
  readonly preference: LanguagePreference;
  readonly confirmed: LanguagePreference | null;
  readonly supported: boolean;
  readonly pending: boolean;
  readonly readError: 'readFailed' | null;
  readonly writeError: 'saveFailed' | null;
  readonly saveStatus: 'idle' | 'saving' | 'saved' | 'failed';
}
const key = 'interface-language.v1';
function isPreference(value: unknown): value is LanguagePreference { return value === 'auto' || value === 'en' || value === 'ru' || value === 'zh-CN'; }
function storedPreference(value: LanguageStorageValue | undefined): LanguagePreference | null {
  if (value === undefined) return null;
  if (value && typeof value === 'object' && !Array.isArray(value)
    && Object.keys(value).length === 2 && Object.hasOwn(value, 'v') && Object.hasOwn(value, 'preference')
    && value.v === 1 && isPreference(value.preference)) return value.preference;
  throw Error('readFailed');
}

/** One-shot background read. Failed/malformed preferences use the same unconfirmed
 * automatic fallback as a new UI frame; never writes or starts a refresh loop. */
export async function readEffectiveLanguage(storage: Pick<LanguageStorage, 'get'>, hostLocale: string, supported: boolean): Promise<InterfaceLanguage> {
  let preference: LanguagePreference = 'auto';
  if (supported) {
    try { preference = storedPreference(await storage.get(key, { scope: 'device' })) ?? 'auto'; }
    catch { /* No confirmed preference: retain automatic mode. */ }
  }
  return resolveLanguage(preference, hostLocale);
}

export class LanguageController extends DeviceChoice<LanguagePreference> {
  private hostLocale = 'en';

  constructor(options: { storage: LanguageStorage; changed: () => void }) {
    super({ ...options, key, fallback: 'auto', valid: isPreference, read: storedPreference, record: preference => ({ v: 1, preference }) });
  }

  snapshot(): LanguageSnapshot {
    const { value: preference, confirmed, supported, pending, readError, writeError, saveStatus } = this.choice();
    return Object.freeze({ language: resolveLanguage(preference, this.hostLocale), preference, confirmed, supported, pending, readError, writeError, saveStatus });
  }

  ready(hostLocale: string, supported: boolean): void {
    this.hostLocale = hostLocale;
    this.support(supported);
  }
}
