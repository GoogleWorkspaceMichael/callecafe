import type { IDataWriter, WriteCommand, WriteResult } from '../interfaces/IDataIO';

/**
 * Orchestrates writes across ANY number of IDataWriter destinations (OCP).
 */
export class CompositeDataWriter implements IDataWriter {
  public readonly name = 'CompositeDataWriter';

  constructor(private readonly writers: IDataWriter[]) {
    if (writers.length === 0) {
      throw new Error('CompositeDataWriter requires at least one IDataWriter.');
    }
  }

  public async write<TPayload>(command: WriteCommand<TPayload>): Promise<WriteResult> {
    const results = await Promise.allSettled(this.writers.map((w) => w.write(command)));
    const failures: string[] = [];

    results.forEach((res, idx) => {
      const writerName = this.writers[idx].name;
      if (res.status === 'rejected') {
        failures.push(`${writerName}: ${String(res.reason)}`);
      } else if (!res.value.success && !res.value.queuedOffline) {
        failures.push(`${writerName}: ${res.value.error ?? 'Unknown error'}`);
      }
    });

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
