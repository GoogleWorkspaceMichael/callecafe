import { get, set } from 'idb-keyval';
import type { IDataWriter, WriteCommand, WriteResult } from '../interfaces/IDataIO';

/**
 * Wraps any IDataWriter with an IndexedDB-backed offline queue (LSP + OCP).
 * Safer than localStorage on iOS Safari standalone PWAs.
 */
export class OfflineQueueDecorator implements IDataWriter {
  public readonly name: string;

  constructor(
    private readonly inner: IDataWriter,
    private readonly queueKey: string
  ) {
    this.name = `OfflineQueue(${inner.name})`;
  }

  public async write<TPayload>(command: WriteCommand<TPayload>): Promise<WriteResult> {
    const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
    if (isOffline) {
      await this.enqueue(command);
      return { success: true, source: this.name, queuedOffline: true };
    }

    const result = await this.inner.write(command);
    if (!result.success) {
      const errText = result.error ?? '';
      const isNetworkFailure =
        /failed to fetch|networkerror|load failed|network request failed|err_internet_disconnected|timeout|abort/i.test(
          errText
        );
      if (isNetworkFailure) {
        await this.enqueue(command);
        return { ...result, queuedOffline: true };
      }
      return result;
    }
    return result;
  }

  public async flush(): Promise<number> {
    const queue = await this.readQueue();
    if (queue.length === 0) return 0;
    const remaining: WriteCommand[] = [];
    let flushed = 0;

    for (const cmd of queue) {
      const res = await this.inner.write(cmd);
      if (res.success) flushed++;
      else remaining.push(cmd);
    }
    await this.saveQueue(remaining);
    return flushed;
  }

  public async pendingCount(): Promise<number> {
    return (await this.readQueue()).length;
  }

  private async enqueue<TPayload>(command: WriteCommand<TPayload>): Promise<void> {
    const queue = await this.readQueue();
    queue.push(command as WriteCommand);
    await this.saveQueue(queue);
  }

  private async readQueue(): Promise<WriteCommand[]> {
    try {
      return (await get<WriteCommand[]>(this.queueKey)) ?? [];
    } catch {
      return [];
    }
  }

  private async saveQueue(queue: WriteCommand[]): Promise<void> {
    try {
      await set(this.queueKey, queue);
    } catch {
      // Ignore storage quota errors in restricted/node contexts
    }
  }
}
