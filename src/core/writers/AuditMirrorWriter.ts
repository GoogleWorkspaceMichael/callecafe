import type { AuditEntry } from '../../types/database.types';
import type { ICryptoService, IDataWriter, WriteCommand, WriteResult } from '../interfaces/IDataIO';

const MAX_AUDIT_ENTRIES = 250;

/**
 * Pure TypeScript audit mirror replacing the legacy GAS webhook.
 * Decrypts protected names for human-readable audit trails and exports cleanly to CSV.
 */
export class AuditMirrorWriter implements IDataWriter {
  public readonly name = 'AuditMirrorWriter';
  private entries: AuditEntry[] = [];

  constructor(private readonly crypto: ICryptoService) {}

  public async write<TPayload>(command: WriteCommand<TPayload>): Promise<WriteResult> {
    const raw = (command.payload ?? {}) as Record<string, unknown>;
    const encrypted =
      typeof raw.name === 'string' ? raw.name
        : typeof raw.employee_name === 'string' ? raw.employee_name
          : typeof raw.barista === 'string' ? raw.barista
            : '';
    const displayName = encrypted
      ? await this.crypto.resolvePlain(encrypted)
      : String(command.matchValue ?? raw.id ?? raw.emp_id ?? 'record');

    this.entries.unshift({
      id: `AUD-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      action: command.action,
      table: command.auditTable,
      target: displayName,
      timestamp: new Date().toISOString(),
      summary: `${command.action} ${command.auditTable} (${displayName})`
    });

    if (this.entries.length > MAX_AUDIT_ENTRIES) {
      this.entries.length = MAX_AUDIT_ENTRIES;
    }
    return { success: true, source: this.name };
  }

  public getEntries(): AuditEntry[] {
    return [...this.entries];
  }

  public exportCsv(): string {
    const header = 'id,timestamp,action,table,target,summary';
    const esc = (v: string) => `"${v.replace(/"/g, '""')}"`;
    return [header, ...this.entries.map((e) => [e.id, e.timestamp, e.action, e.table, e.target, e.summary].map(esc).join(','))].join('\n');
  }
}
