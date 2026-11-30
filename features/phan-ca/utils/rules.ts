import type { SchedulingRules } from '../types';
import { DEFAULT_RULES } from '../constants';

/** Normalize persisted rules so data saved before a field was introduced stays usable. */
export const normalizeSchedulingRules = (saved?: Partial<SchedulingRules> | null): SchedulingRules => ({
  ...DEFAULT_RULES,
  ...(saved ?? {}),
  gh: { ...DEFAULT_RULES.gh, ...(saved?.gh ?? {}) },
  kho: { ...DEFAULT_RULES.kho, ...(saved?.kho ?? {}) },
  tn: { ...DEFAULT_RULES.tn, ...(saved?.tn ?? {}) },
  khoMonThuComposition: saved?.khoMonThuComposition ?? DEFAULT_RULES.khoMonThuComposition,
});

export const hasConflictingKhoComposition = (rules: SchedulingRules): boolean =>
  rules.khoGender === 'Nam' && rules.khoMonThuComposition === '1Nam1Nu';
