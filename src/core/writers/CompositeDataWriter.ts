import type { IDataWriter, WriteCommand, WriteResult } from '../interfaces/IDataIO';

/**
 * Orchestrates writes across ANY number of IDataWriter destinations (OCP).
 */
export interface CompositeWriterOptions {
  requirePrimarySuccess?: boolean;
}

export class CompositeDataWriter implements IDataWriter {
  public readonly name = 'CompositeDataWriter';
  private readonly requirePrimarySuccess: boolean;

  constructor(private readonly writers: IDataWriter[], options?: CompositeWriterOptions) {
    if (writers.length === 0) {
      throw new Error('CompositeDataWriter requires at least one IDataWriter.');
    }
    this.requirePrimarySuccess = options?.requirePrimarySuccess ?? false;
  }

  public async write<TPayload>(command: WriteCommand<TPayload>): Promise<WriteResult> {
    const results = await Promise.allSettled(this.writers.map((w) => w.write(command)));
    const failures: string[] = [];
    let primaryFailed = false;
    let primaryError = '';

    results.forEach((res, idx) => {
      const writerName = this.writers[idx].name;
      if (res.status === 'rejected') {
        const msg = `${writerName}: ${String(res.reason)}`;
        failures.push(msg);
        if (idx === 0) {
          primaryFailed = true;
          primaryError = String(res.reason);
        }
      } else if (!res.value.success && !res.value.queuedOffline) {
        const msg = `${writerName}: ${res.value.error ?? 'Unknown error'}`;
        failures.push(msg);
        if (idx === 0) {
          primaryFailed = true;
          primaryError = res.value.error ?? 'Unknown error';
        }
      }
    });

    if (this.requirePrimarySuccess && primaryFailed) {
      return { success: false, source: this.writers[0].name, error: primaryError };
    }

    if (failures.length === this.writers.length) {
      return { success: false, source: this.name, error: failures.join(' | ') };
    }

    return {
      success: true,
      source: this.name,
      error: failures.length > 0 ? `Partial warnings: ${failures.join(' | ')}` : undefined
    };
  }
}
