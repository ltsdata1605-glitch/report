import { describe, expect, it } from 'vitest';
import { createFullSchedule } from '../../features/phan-ca/services/scheduleService';
import { autoRefineSchedule } from '../../features/phan-ca/utils/scheduleUtils';
import { resolveDepartmentRequirement } from '../../features/phan-ca/utils/requirements';
import { feasibleSbhGaps, nearestGapIntervals, toGapIntervals, type SpreadBoundInput } from '../../features/phan-ca/utils/sbhSpreadBound';
import { summarizeSbhByGender } from '../../features/phan-ca/utils/sbhGender';
import type { SbhGenderBoost, SchedulingRules, StaffInitialData } from '../../features/phan-ca/types';

/**
 * 2026-12-04, chủ dự án: "KHI PHÂN CA LUÔN DỰA VÀO MỤC TIÊU" — ô "Chênh SBH ≤ 3h" phải nói rõ khi KHÔNG THỂ đạt cùng "Ưu tiên SBH".
 * feasibleSbhGaps chứng minh theo số ca (nới lỏng mẫu ca / khoảng cách / bận) → "không thể" là chắc chắn. Số đo tay trên lịch thật
 * T12/2026 (15 Nam / 16 Nữ): không tính TN → ≤ 3h chỉ khi Nam hơn Nữ 3,8–5,5h; tính TN → thêm Nữ hơn Nam 8–9,6h.
 */
const RULES: SchedulingRules = {
  gh: { '234': 1 }, kho: { '123': 2, '456': 2 }, tn: { '456': 1 },
  ghGender: 'Nam', khoGender: 'All', tnGender: 'Nu', khoMonThuComposition: '1Nam1Nu',
};
const T12 = { year: 2026, month: 12, startDay: 1, duration: 31 };
const input = (over: Partial<SpreadBoundInput> = {}): SpreadBoundInput => ({ rules: RULES, nam: 15, nu: 16, includeTn: false, ...T12, ...over });

describe('Phân Ca — cận dưới "Chênh SBH trong giới" theo số ca', () => {
  it('T12/2026 không tính TN: ≤ 3h chỉ khi Nam hơn Nữ 3,81–5,49h; "Nữ +5h" (±1,5) không thể', () => {
    const gaps = feasibleSbhGaps(input(), 3)!;
    // Vùng hợp lý quanh 0 (ngoài đó còn các mức cực đoan vẫn hợp lệ về toán, vd dồn hết Kho cho Nam).
    expect(toGapIntervals(gaps.filter(g => g >= -12 && g <= 14))).toEqual([{ lo: -5.49, hi: -3.81 }]);
    expect(nearestGapIntervals(gaps, 5)).toEqual({ below: { lo: -5.49, hi: -3.81 }, above: undefined });
    expect(feasibleSbhGaps(input(), 3, [3.5, 6.5])).toEqual([]);
    // Nới tới 5h thì "Nữ +5h" mới có thể (thuật toán hiện ra 8,5h vì còn giữ số ngày từng vai trò đều ±1).
    expect(feasibleSbhGaps(input(), 5, [3.5, 6.5])!.length).toBeGreaterThan(0);
  });

  it('T12/2026 có tính TN: ≤ 3h khi Nam hơn 3,81–6,46h HOẶC Nữ hơn 8,01–9,62h', () => {
    const gaps = feasibleSbhGaps(input({ includeTn: true }), 3)!;
    expect(toGapIntervals(gaps.filter(g => g >= -12 && g <= 14))).toEqual([{ lo: -6.46, hi: -3.81 }, { lo: 8.01, hi: 9.62 }]);
    expect(nearestGapIntervals(gaps, 5)).toEqual({ below: { lo: -6.46, hi: -3.81 }, above: { lo: 8.01, hi: 9.62 } });
    expect(feasibleSbhGaps(input({ includeTn: true }), 3, [3.5, 6.5])).toEqual([]);
  });

  it('dải lọc cho cùng kết quả với tính toàn bộ rồi lọc', () => {
    for (const band of [[-6, -4], [3.5, 6.5], [7.5, 10]] as [number, number][]) {
      const all = feasibleSbhGaps(input({ includeTn: true }), 3)!.filter(g => g >= band[0] && g <= band[1]);
      expect(feasibleSbhGaps(input({ includeTn: true }), 3, band)).toEqual(all);
    }
  });

  it('dữ liệu không đủ để kết luận → null (không nói bừa "không thể")', () => {
    expect(feasibleSbhGaps(input({ nam: 0 }), 3)).toBeNull();
    expect(feasibleSbhGaps(input({ rules: { ...RULES, gh: {}, kho: {}, tn: {} } }), 3)).toBeNull();
  });

  // ĐÚNG ĐẮN: lịch thật nào bộ xếp tạo ra cũng là một cách chia số ca hợp lệ → (chênh trong giới, Nữ − Nam) của nó PHẢI nằm trong tập
  // đạt được. Sai chỗ này = hàm có thể báo "không thể" trong khi lịch thật đã đạt.
  const AIO = 'BP All In One - ĐMX';
  const PATTERN = ['123', '456', '45', '123', '456', '23', '45', '123', '456', '245', '123', '456', '235', '123', '56'];
  const REQ = { '1': 8, '2': 15, '3': 12, '4': 15, '5': 18, '6': 8 };
  const mk = (n: number, p: string): StaffInitialData[] => Array.from({ length: n }, (_, i) => ({ name: `${p}${100 + i} - NV`, department: AIO }));
  it.each([
    { month: 12, nam: 15, nu: 16, includeTn: false, boost: { gender: 'Nu', hours: 5 } },
    { month: 12, nam: 15, nu: 16, includeTn: false, boost: { gender: null, hours: 5, individual: true } },
    { month: 12, nam: 15, nu: 16, includeTn: true, boost: { gender: 'Nu', hours: 8 } },
    { month: 3, nam: 16, nu: 15, includeTn: true, boost: { gender: null, hours: 5 } },
    { month: 7, nam: 13, nu: 18, includeTn: false, boost: { gender: null, hours: 5, individual: true } },
    { month: 9, nam: 14, nu: 17, includeTn: true, boost: { gender: 'Nam', hours: 3 } },
  ] as { month: number; nam: number; nu: number; includeTn: boolean; boost: SbhGenderBoost }[])(
    'lịch thật tháng $month ($nam Nam/$nu Nữ, tính TN: $includeTn) nằm trong tập đạt được', ({ month, nam, nu, includeTn, boost }) => {
      const duration = new Date(2026, month, 0).getDate();
      const config = { year: 2026, month, startDay: 1, duration, includeTn, autoAddWeekendShifts: true, autoAddWeekendShift1: false, sbhGenderBoost: boost };
      const { staffList, targets } = createFullSchedule({
        config, nams: mk(nam, 'N'), nus: mk(nu, 'U'), rules: RULES, departmentPatterns: { [AIO]: PATTERN }, busySchedule: {}, previousMonthStats: {},
        requirementForDepartment: d => resolveDepartmentRequirement(d, { [AIO]: REQ }, REQ),
      });
      const s = summarizeSbhByGender(autoRefineSchedule(staffList, config, targets, {}, RULES), includeTn)!;
      const spread = Math.max(s.rangeNam, s.rangeNu);
      const gaps = feasibleSbhGaps({ rules: RULES, nam, nu, includeTn, year: 2026, month, startDay: 1, duration }, spread, [s.gap - 0.02, s.gap + 0.02])!;
      expect(gaps.some(g => Math.abs(g - s.gap) <= 0.011)).toBe(true);
    }, 60_000);
});
