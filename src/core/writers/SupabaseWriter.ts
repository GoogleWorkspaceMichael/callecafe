import type { SupabaseClient } from '@supabase/supabase-js';
import type { IDataReader, IDataWriter, WriteCommand, WriteResult } from '../interfaces/IDataIO';

export class SupabaseReader implements IDataReader {
  constructor(private readonly client: SupabaseClient) {}

  public async select<T>(table: string, query?: string): Promise<T[]> {
    let builder = this.client.from(table).select(query ?? '*');
    const { data, error } = await builder;
    if (error) throw new Error(`SupabaseReader(${table}): ${error.message}`);
    return (data ?? []) as T[];
  }
}

export class SupabaseWriter implements IDataWriter {
  public readonly name = 'SupabaseWriter';

  constructor(private readonly client: SupabaseClient) {}

  public async write<TPayload>(command: WriteCommand<TPayload>): Promise<WriteResult> {
    try {
      const table = this.client.from(command.supabaseTable);
      if (command.action === 'POST') {
        const { error } = await table.insert(command.payload as Record<string, unknown>);
        if (error) return { success: false, source: this.name, error: error.message };
      } else if (command.action === 'PATCH') {
        if (!command.matchField) return { success: false, source: this.name, error: 'Missing matchField for PATCH' };
        const { data, error } = await table
          .update(command.payload as Record<string, unknown>)
          .eq(command.matchField, command.matchValue as string)
          .select(command.matchField);
        if (error) return { success: false, source: this.name, error: error.message };
        if (!data || data.length === 0) {
          return {
            success: false,
            source: this.name,
            error: `Update on ${command.supabaseTable} affected 0 rows (permission denied or record not found).`
          };
        }
      } else if (command.action === 'DELETE') {
        if (!command.matchField) return { success: false, source: this.name, error: 'Missing matchField for DELETE' };
        const { error } = await table.delete().eq(command.matchField, command.matchValue as string);
        if (error) return { success: false, source: this.name, error: error.message };
      }
      return { success: true, source: this.name };
    } catch (err) {
      return { success: false, source: this.name, error: String(err) };
    }
  }
}
