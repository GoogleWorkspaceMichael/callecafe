import type { DayMode } from '../../config/constants';
import type { Location, SalesRecord } from '../../types/database.types';

export interface DemandForecast {
  dayMode: DayMode;
  targetHeadcount: number;
  avgRevenue: number;
  reason: string;
}

export class DemandForecaster {
  public forecast(location: Location, date: string, salesHistory: SalesRecord[], overrideMode?: DayMode): DemandForecast {
    const [y, m, d] = date.split('-').map(Number);
    const weekday = new Date(y, (m ?? 1) - 1, d ?? 1).toLocaleDateString('en-US', { weekday: 'long' });

    const branchSales = salesHistory.filter((s) => s.branch === location.name);
    const dailyTotals = new Map<string, number>();
    branchSales.forEach((s) => dailyTotals.set(s.date, (dailyTotals.get(s.date) ?? 0) + s.revenue));
    const values = Array.from(dailyTotals.values());
    const avgRevenue = values.length > 0 ? values.reduce((a, b) => a + b, 0) / values.length : 0;

    const isPeakDay = location.peak_days.includes(weekday);
    const dayMode: DayMode = overrideMode ?? (isPeakDay ? 'PEAK' : 'REGULAR');

    if (dayMode === 'PEAK') {
      return { dayMode, targetHeadcount: location.peak_max_staff, avgRevenue: Math.round(avgRevenue), reason: `${weekday} peak demand` };
    }
    if (dayMode === 'LOW_TRAFFIC') {
      return { dayMode, targetHeadcount: location.reg_min_staff, avgRevenue: Math.round(avgRevenue), reason: 'Low-traffic / non-class mode' };
    }
    return {
      dayMode,
      targetHeadcount: Math.round((location.reg_min_staff + location.reg_max_staff) / 2),
      avgRevenue: Math.round(avgRevenue),
      reason: `${weekday} regular forecast`
    };
  }
}
