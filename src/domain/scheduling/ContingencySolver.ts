export type ContingencyTier =
  | 'TIER_1_INTERNAL_RESHUFFLE'
  | 'TIER_2_SAME_BRANCH_STANDBY'
  | 'TIER_3_CLUSTER_FLOATER'
  | 'TIER_4_MANAGER_OR_OT_BRIDGE';

export interface ReplacementRecommendation {
  tier: ContingencyTier;
  candidateEmpId: string;
  candidateName: string;
  sourceBranch: string;
  actionSummary: string;
  estimatedExtraCost: number;
  requiresApproval: boolean;
}

/**
 * 4-Step Self-Healing Absence Cascade (pure domain solver).
 */
export class ContingencySolver {
  public solveGap(params: {
    date: string;
    missingRole: string;
    shiftStart: string;
    shiftEnd: string;
    branch: string;
    clusterZone: string;
    onFloorBufferStaff: Array<{ emp_id: string; name: string; secondary_roles: string[] }>;
    eligibleOffDutySameBranch: Array<{ emp_id: string; name: string; role: string; is_part_time: boolean }>;
    eligibleClusterFloaters: Array<{ emp_id: string; name: string; branch: string; role: string }>;
    shiftManagers: Array<{ emp_id: string; name: string }>;
  }): ReplacementRecommendation[] {
    const recs: ReplacementRecommendation[] = [];

    for (const s of params.onFloorBufferStaff) {
      if (s.secondary_roles.includes(params.missingRole)) {
        recs.push({
          tier: 'TIER_1_INTERNAL_RESHUFFLE',
          candidateEmpId: s.emp_id,
          candidateName: s.name,
          sourceBranch: params.branch,
          actionSummary: `Reassign ${s.name} from buffer station → ${params.missingRole}`,
          estimatedExtraCost: 0,
          requiresApproval: false
        });
      }
    }

    for (const s of params.eligibleOffDutySameBranch) {
      recs.push({
        tier: 'TIER_2_SAME_BRANCH_STANDBY',
        candidateEmpId: s.emp_id,
        candidateName: s.name,
        sourceBranch: params.branch,
        actionSummary: `Call in ${s.name} (${s.is_part_time ? 'Part-Time' : 'Standby'}) for ${params.missingRole}`,
        estimatedExtraCost: 1,
        requiresApproval: false
      });
    }

    for (const f of params.eligibleClusterFloaters) {
      recs.push({
        tier: 'TIER_3_CLUSTER_FLOATER',
        candidateEmpId: f.emp_id,
        candidateName: f.name,
        sourceBranch: f.branch,
        actionSummary: `Deploy floater ${f.name} from ${f.branch} (${params.clusterZone})`,
        estimatedExtraCost: 1,
        requiresApproval: true
      });
    }

    for (const m of params.shiftManagers) {
      recs.push({
        tier: 'TIER_4_MANAGER_OR_OT_BRIDGE',
        candidateEmpId: m.emp_id,
        candidateName: m.name,
        sourceBranch: params.branch,
        actionSummary: `Manager step-in: ${m.name} covers ${params.missingRole} / +2h OT bridge`,
        estimatedExtraCost: 0,
        requiresApproval: true
      });
    }

    return recs;
  }
}
