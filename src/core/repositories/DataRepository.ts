import type { IDataReader, IDataWriter, WriteCommand, WriteResult } from '../interfaces/IDataIO';
import type { CalleDatabase } from '../data/DemoDataStore';

/**
 * In-memory LSP-compliant IDataReader + IDataWriter backed by seeded DemoDataStore.
 */
export class DemoDataAdapter implements IDataReader, IDataWriter {
  public readonly name = 'DemoDataAdapter';

  constructor(private readonly db: CalleDatabase) {}

  public async select<T>(table: string): Promise<T[]> {
    const rows = (this.db as unknown as Record<string, unknown[]>)[table];
    return [...((rows ?? []) as T[])];
  }

  public async write<TPayload>(command: WriteCommand<TPayload>): Promise<WriteResult> {
    const store = this.db as unknown as Record<string, Record<string, unknown>[]>;
    const rows = store[command.supabaseTable];
    if (!rows) return { success: false, source: this.name, error: `Unknown table: ${command.supabaseTable}` };

    if (command.action === 'POST' && command.payload) {
      rows.unshift(command.payload as Record<string, unknown>);
    } else if (command.action === 'PATCH' && command.matchField && command.payload) {
      const idx = rows.findIndex((r) => r[command.matchField!] === command.matchValue);
      if (idx >= 0) rows[idx] = { ...rows[idx], ...(command.payload as Record<string, unknown>) };
      else return { success: false, source: this.name, error: 'Record not found for PATCH' };
    } else if (command.action === 'DELETE' && command.matchField) {
      const idx = rows.findIndex((r) => r[command.matchField!] === command.matchValue);
      if (idx >= 0) rows.splice(idx, 1);
    }
    return { success: true, source: this.name };
  }
}

export class DataRepository<T extends object> {
  constructor(
    private readonly table: keyof CalleDatabase,
    private readonly reader: IDataReader,
    private readonly writer: IDataWriter
  ) {}

  public list(): Promise<T[]> {
    return this.reader.select<T>(this.table);
  }

  public insert(payload: T): Promise<WriteResult> {
    return this.writer.write({ action: 'POST', supabaseTable: this.table, auditTable: this.table, payload });
  }

  public update(matchField: keyof T & string, matchValue: string | number, payload: Partial<T>): Promise<WriteResult> {
    return this.writer.write({ action: 'PATCH', supabaseTable: this.table, auditTable: this.table, matchField, matchValue, payload });
  }

  public remove(matchField: keyof T & string, matchValue: string | number): Promise<WriteResult> {
    return this.writer.write({ action: 'DELETE', supabaseTable: this.table, auditTable: this.table, matchField, matchValue, payload: null });
  }
}
