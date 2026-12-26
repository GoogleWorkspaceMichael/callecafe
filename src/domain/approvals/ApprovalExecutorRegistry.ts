import type { ApprovalRecord } from '../../types/database.types';

export interface ApprovalExecutionContext {
  approverEmpId: string;
  approverName: string;
}

export interface IApprovalHandler {
  readonly actionType: string;
  readonly requiredSignatures: number;
  execute(record: ApprovalRecord, ctx: ApprovalExecutionContext): Promise<void>;
}

/**
 * OCP Strategy Registry replacing the legacy 150-line if/else chain.
 */
export class ApprovalExecutorRegistry {
  private readonly handlers = new Map<string, IApprovalHandler>();

  public register(handler: IApprovalHandler): this {
    this.handlers.set(handler.actionType, handler);
    return this;
  }

  public has(actionType: string): boolean {
    return this.handlers.has(actionType);
  }

  public getHandler(actionType: string): IApprovalHandler {
    const handler = this.handlers.get(actionType);
    if (!handler) throw new Error(`No approval handler registered for action: ${actionType}`);
    return handler;
  }
}
