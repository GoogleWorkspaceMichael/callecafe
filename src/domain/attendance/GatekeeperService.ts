import type { Location } from '../../types/database.types';

export interface GatekeeperRequirements {
  requiresOpeningSop: boolean;
  requiresClosingGatekeeper: boolean;
  requiresStaffClearOut: boolean;
  reason: string;
}

/**
 * Dynamic Store-Aware Manager Gatekeeper rules driven by `locations` table.
 */
export class GatekeeperService {
  public evaluate(location: Location, shiftStart: string, shiftEnd: string): GatekeeperRequirements {
    if (location.is_24_hours) {
      return {
        requiresOpeningSop: false,
        requiresClosingGatekeeper: false,
        requiresStaffClearOut: false,
        reason: `${location.name} operates 24/7 — staff clear-out & close gates bypassed`
      };
    }

    const requiresOpeningSop = Boolean(location.open_time && shiftStart === location.open_time);
    const requiresClosingGatekeeper = Boolean(location.close_time && shiftEnd === location.close_time);

    return {
      requiresOpeningSop,
      requiresClosingGatekeeper,
      requiresStaffClearOut: requiresClosingGatekeeper,
      reason: requiresOpeningSop
        ? `Opening SOP required (${location.open_time})`
        : requiresClosingGatekeeper
          ? `Closing Gatekeeper required (${location.close_time}): POS CSV, Supply Request & Staff Clear-Out`
          : 'Mid-shift — no opening/closing gatekeeper required'
    };
  }
}
