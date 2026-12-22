// One choice kept as a device record: reads that coalesce, one write at a time, and nothing shown as saved before it is.
export type DeviceStorageValue = string | number | boolean | null | DeviceStorageValue[] | { [key: string]: DeviceStorageValue };
export interface DeviceStorage {
  get(key: string, options: { scope: 'device' }): Promise<DeviceStorageValue | undefined>;
  set(key: string, value: DeviceStorageValue, options: { scope: 'device' }): Promise<void>;
}
export interface DeviceChoiceState<T> {
  readonly value: T;
  readonly known: boolean;
  readonly confirmed: T | null;
  readonly supported: boolean;
  readonly pending: boolean;
  readonly readError: 'readFailed' | null;
  readonly writeError: 'saveFailed' | null;
  readonly saveStatus: 'idle' | 'saving' | 'saved' | 'failed';
}
export interface DeviceChoiceOptions<T> {
  storage: DeviceStorage; changed: () => void; key: string;
  /** What counts without a record, without device storage and when the record cannot be read. */
  fallback: T;
  valid(value: unknown): boolean;
  /** Null without a record; throws for a record it does not know. */
  read(value: DeviceStorageValue | undefined): T | null;
  record(value: T): DeviceStorageValue;
}

export class DeviceChoice<T> {
  private readonly options: DeviceChoiceOptions<T>;
  private supported = false;
  /** The host said whether it can store the choice, and a stored one was read once or could not be. */
  private known = false;
  private shown = true;
  private disposed = false;
  private generation = 0;
  private confirmed: T | null = null;
  private readError: DeviceChoiceState<T>['readError'] = null;
  private writeError: DeviceChoiceState<T>['writeError'] = null;
  private saveStatus: DeviceChoiceState<T>['saveStatus'] = 'idle';
  private reading: number | null = null;
  private writing = false;
  private reread = false;

  constructor(options: DeviceChoiceOptions<T>) { this.options = options; }

  choice(): DeviceChoiceState<T> {
    return { value: this.supported ? this.confirmed ?? this.options.fallback : this.options.fallback, known: this.known,
      confirmed: this.confirmed, supported: this.supported, pending: this.writing,
      readError: this.readError, writeError: this.writeError, saveStatus: this.saveStatus };
  }

  support(supported: boolean): void {
    if (this.disposed) return;
    if (this.supported !== supported) {
      this.generation++;
      this.supported = supported;
      this.confirmed = null;
      this.readError = null;
      this.writeError = null;
      this.saveStatus = 'idle';
      this.reread = false;
      this.known = false;
    }
    if (!supported) this.known = true;
    this.changed();
    this.refresh();
  }

  refresh(): void {
    if (!this.available()) return;
    if (this.writing || this.reading !== null) {
      // Only an obsolete read needs a follow-up; same-generation requests coalesce.
      if (this.writing || this.reading !== this.generation) this.reread = true;
      return;
    }
    this.reread = false;
    this.reading = this.generation;
    void this.read(this.generation);
  }

  choose(value: T): void {
    if (!this.available() || this.writing || !this.options.valid(value)) return;
    const generation = ++this.generation;
    this.reread = false;
    this.writing = true;
    this.saveStatus = 'saving';
    this.writeError = null;
    this.changed();
    void this.write(value, generation);
  }

  hidden(): void {
    if (this.disposed || !this.shown) return;
    this.shown = false;
    this.generation++;
    this.reread = false;
    this.saveStatus = 'idle';
  }
  visible(): void {
    if (this.disposed) return;
    this.shown = true;
    this.refresh();
  }
  dispose(): void { this.hidden(); this.disposed = true; }

  private available(): boolean { return !this.disposed && this.shown && this.supported; }
  private owns(generation: number): boolean { return this.available() && generation === this.generation; }
  private changed(): void { if (this.shown && !this.disposed) this.options.changed(); }
  private followUp(): void { if (this.reread) this.refresh(); }

  private async read(generation: number): Promise<void> {
    try {
      const value = await this.options.storage.get(this.options.key, { scope: 'device' });
      if (!this.owns(generation)) return;
      this.confirmed = this.options.read(value);
      this.readError = null;
      this.known = true;
    } catch {
      if (!this.owns(generation)) return;
      this.readError = 'readFailed';
      this.known = true;
    } finally {
      this.reading = null;
      if (this.owns(generation)) this.changed();
      this.followUp();
    }
  }

  private async write(value: T, generation: number): Promise<void> {
    try {
      // An already-sent set survives hiding; only its UI authority can be retired.
      await this.options.storage.set(this.options.key, this.options.record(value), { scope: 'device' });
      if (!this.owns(generation)) return;
      this.confirmed = value;
      this.writeError = null;
      this.known = true;
      this.saveStatus = 'saved';
    } catch {
      if (!this.owns(generation)) return;
      this.writeError = 'saveFailed';
      this.saveStatus = 'failed';
    } finally {
      this.writing = false;
      if (this.available()) this.changed();
      this.followUp();
    }
  }
}
