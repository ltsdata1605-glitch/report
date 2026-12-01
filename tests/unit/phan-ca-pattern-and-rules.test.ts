import { describe, expect, it } from 'vitest';
import { DEFAULT_RULES } from '../../features/phan-ca/constants';
import { normalizeSchedulingRules } from '../../features/phan-ca/utils/rules';
import { normalizePatternCode, validatePattern } from '../../features/phan-ca/utils/patternValidation';
import { generateDeterministicPattern } from '../../features/phan-ca/utils/scheduleUtils';

describe('Phân Ca — chuẩn hóa quy tắc và mẫu ca xoay', () => {
  it('giữ mặc định 2 Nam khi đọc quy tắc cũ', () => {
    const rules = normalizeSchedulingRules({ kho: { '123': 3 } });
    expect(rules.khoMonThuComposition).toBe('2Nam');
    expect(rules.kho['123']).toBe(3);
    expect(rules.gh).toEqual(DEFAULT_RULES.gh);
  });

  it('chuẩn hóa mã ca và từ chối mã sai', () => {
    expect(normalizePatternCode(' 321 ')).toBe('123');
    expect(normalizePatternCode('OFF')).toBeNull();
    expect(normalizePatternCode('112')).toBeNull();
    expect(normalizePatternCode('127')).toBeNull();

    const result = validatePattern(['123', 'OFF', '112'], { expectedLength: 3 });
    expect(result.pattern).toEqual(['123']);
    expect(result.errors).toHaveLength(3);
  });

  it('tạo mẫu xác định: dài đúng số NV, chỉ mã hợp lệ, khớp Yêu cầu', () => {
    const pattern = generateDeterministicPattern(
      4,
      { '1': 2, '2': 0, '3': 0, '4': 2, '5': 0, '6': 0 },
      ['123', '456', 'OFF', '1123'],
      208,
      { '1': 8, '2': 0, '3': 0, '4': 1, '5': 0, '6': 0 },
    );
    expect(pattern).toHaveLength(4);
    expect([...pattern].sort()).toEqual(['123', '123', '456', '456']);
  });
});
