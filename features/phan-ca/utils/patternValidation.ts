import type { DailyRequirements } from '../types';

export interface PatternValidationResult {
  pattern: string[];
  errors: string[];
}

export const normalizePatternCode = (value: unknown): string | null => {
  if (typeof value !== 'string') return null;
  const code = value.trim();
  if (!/^[1-6]+$/.test(code)) return null;
  const digits = code.split('');
  if (new Set(digits).size !== digits.length) return null;
  return digits.sort().join('');
};

export const validatePattern = (
  values: unknown,
  options: { allowedCodes?: string[]; expectedLength?: number } = {},
): PatternValidationResult => {
  const errors: string[] = [];
  if (!Array.isArray(values)) return { pattern: [], errors: ['Kết quả ca xoay phải là một danh sách.'] };

  const allowed = options.allowedCodes
    ? new Set(options.allowedCodes.map(normalizePatternCode).filter((code): code is string => Boolean(code)))
    : null;
  const pattern: string[] = [];
  values.forEach((value, index) => {
    const normalized = normalizePatternCode(value);
    if (!normalized) {
      errors.push(`Mã ca ở vị trí ${index + 1} không hợp lệ (chỉ dùng các số 1–6, không lặp số, không dùng OFF).`);
      return;
    }
    if (allowed && !allowed.has(normalized)) {
      errors.push(`Mã ca ${String(value)} không nằm trong danh sách ca thường dùng.`);
      return;
    }
    pattern.push(normalized);
  });

  if (options.expectedLength !== undefined && pattern.length !== options.expectedLength) {
    errors.push(`Mẫu ca phải có đúng ${options.expectedLength} ca.`);
  }
  return { pattern, errors };
};

export const getPatternCoverageWarnings = (
  pattern: string[],
  totalStaff: number,
  requirements: DailyRequirements,
): string[] => {
  if (pattern.length === 0 || totalStaff <= 0) return [];
  return ['1', '2', '3', '4', '5', '6'].flatMap(slot => {
    const required = requirements[slot] || 0;
    if (required <= 0) return [];
    const occurrences = pattern.filter(code => code.includes(slot)).length;
    const achieved = Math.floor((occurrences / pattern.length) * totalStaff);
    return achieved < required ? [`Ca ${slot}: mẫu ca ước tính ${achieved}/${required} người.`] : [];
  });
};
