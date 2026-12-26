import type { RegionCode } from '../../config/constants';

export interface BranchWageProfile {
  name: string;
  region_code: RegionCode;
  base_rate: number;
  out_of_region_per_diem: number;
}

export interface ResolvedShiftCompensation {
  effectiveBaseRate: number;
  deploymentAllowance: number;
  workedBranch: string;
  rateSource: 'HOME_PROTECTED' | 'WORKED_BRANCH_TOPUP';
  isCrossRegion: boolean;
}

export const safeNum = (val: unknown): number => {
  const n = Number(val);
  return Number.isFinite(n) ? n : 0;
};

/**
 * Pure domain resolver: enforces DOLE Article 100 (Non-Diminution) + prevailing regional wage:
 *   effectiveRate = MAX(employeeHomeRate, workedBranch.base_rate)
 * Cross-region deployments add non-taxable per diem without inflating SSS/PHIC.
 */
export class RegionalWageResolver {
  public resolve(
    employeeHomeRate: number,
    homeBranch: BranchWageProfile,
    workedBranch: BranchWageProfile
  ): ResolvedShiftCompensation {
    const homeRate = Math.max(0, safeNum(employeeHomeRate));
    const destRate = Math.max(0, safeNum(workedBranch.base_rate));
    const effectiveBaseRate = Math.max(homeRate, destRate);
    const rateSource = destRate > homeRate ? 'WORKED_BRANCH_TOPUP' : 'HOME_PROTECTED';
    const isCrossRegion = homeBranch.region_code !== workedBranch.region_code;
    const deploymentAllowance = isCrossRegion ? Math.max(0, safeNum(workedBranch.out_of_region_per_diem)) : 0;

    return {
      effectiveBaseRate,
      deploymentAllowance,
      workedBranch: workedBranch.name,
      rateSource,
      isCrossRegion
    };
  }
}
