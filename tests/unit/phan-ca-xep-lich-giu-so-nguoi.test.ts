import { describe, expect, it } from 'vitest';
import { createFullSchedule, busyAllowsCode } from '../../features/phan-ca/services/scheduleService';
import { autoRefineSchedule } from '../../features/phan-ca/utils/scheduleUtils';
import { countScheduledBySlot, resolveDepartmentRequirement } from '../../features/phan-ca/utils/requirements';
import { findKhoCompositionIssues } from '../../features/phan-ca/utils/khoComposition';
import { roleCodeMinimums, suggestRotationPattern } from '../../features/phan-ca/utils/patternOptimizer';
import { normalizeSchedulingRules } from '../../features/phan-ca/utils/rules';
import { DEFAULT_RULES } from '../../features/phan-ca/constants';
import type { BusySchedule, StaffInitialData } from '../../features/phan-ca/types';

/**
 * Bộ xếp lịch TRUNG THÀNH với mẫu ca (2026-12-01). Đo trên kịch bản chủ dự án trước khi sửa: mẫu cấp đều 10 người CA1 mà lịch
 * ra 7–12 vì (1) gán Kho/TN/GH ghi đè mã ca, (2) luật 56/456 sau GH ép mã, (3) vòng xoay đánh số theo CẢ danh sách.
 */
const AIO = 'BP All In One - ĐMX';
const REQ = { '1': 8, '2': 13, '3': 12, '4': 12, '5': 17, '6': 8 };
const CONFIG = { year: 2026, month: 10, startDay: 1, duration: 31 }; // 1/10/2026 là Thứ 5
const RULES = normalizeSchedulingRules(DEFAULT_RULES);
const mk = (n: number, dept: string, prefix: string): StaffInitialData[] =>
  Array.from({ length: n }, (_, i) => ({ name: `${prefix}${100 + i} - NV`, department: dept }));
const PATTERN = suggestRotationPattern({
  staffCount: 31, requirements: REQ, allowedCodes: ['123', '456', '2345', '12', '56', '23', '45'],
  maxHoursPerMonth: 208, mode: 'match', minCodeCounts: roleCodeMinimums(RULES),
}).pattern;
const PATTERN_COUNTS = ['1', '2', '3', '4', '5', '6'].map(slot => PATTERN.filter(c => c.includes(slot)).length);

const build = (opts: { rules?: typeof RULES; mixed?: boolean; busy?: BusySchedule } = {}) => {
  let nams = mk(16, AIO, 'N');
  let nus = mk(15, AIO, 'U');
  const departmentPatterns: Record<string, string[]> = { [AIO]: PATTERN };
  if (opts.mixed) {
    // Bộ phận khác chen vào giữa danh sách như file Excel thật → trước đây làm lệch vòng xoay của All In One.
    nams = [...mk(2, 'BP Quản lý/Trưởng Ca', 'Q'), ...nams, ...mk(1, 'BP Tiếp Đón Khách Hàng', 'T')];
    nus = [...mk(2, 'BP Quản lý/Trưởng Ca', 'QQ'), ...nus, ...mk(2, 'BP Tiếp Đón Khách Hàng', 'TT')];
    departmentPatterns['BP Quản lý/Trưởng Ca'] = ['123', '12345', '23456', '123', '123', '456', '12356'];
    departmentPatterns['BP Tiếp Đón Khách Hàng'] = ['123', '456', '245'];
  }
  return createFullSchedule({
    config: CONFIG, nams, nus, rules: opts.rules ?? RULES, departmentPatterns, busySchedule: opts.busy ?? {}, previousMonthStats: {},
    requirementForDepartment: dept => resolveDepartmentRequirement(dept, {}, REQ),
  });
};

describe('Phân Ca — lịch giữ đúng số người mỗi khung như mẫu ca', () => {
  it('vòng xoay đánh số TRONG bộ phận: không vai trò, trộn bộ phận → số người All In One mỗi ngày đúng bằng mẫu', () => {
    const { staffList } = build({ rules: { ...RULES, gh: {}, kho: {}, tn: {} }, mixed: true });
    const counts = countScheduledBySlot(staffList, CONFIG, AIO);
    counts.forEach((row, i) => expect(new Set(row)).toEqual(new Set([PATTERN_COUNTS[i]])));
  });

  it('gán Kho/TN/GH đổi chéo mã ca → số người mỗi khung KHÔNG đổi ngày nào', () => {
    const { staffList } = build({ mixed: true });
    const counts = countScheduledBySlot(staffList, CONFIG, AIO);
    counts.forEach((row, i) => expect(new Set(row)).toEqual(new Set([PATTERN_COUNTS[i]])));
    // …và vai trò vẫn đủ mỗi ngày (Kho 123×2 + 456×2, TN 123 + 456, GH 2345).
    for (let d = 1; d <= CONFIG.duration; d++) {
      const roles = staffList.map(s => s.schedule[d]?.role ?? '').filter(r => r.includes('('));
      expect(roles.filter(r => r.endsWith('(Kho)'))).toHaveLength(4);
      expect(roles.filter(r => r.endsWith('(TN)'))).toHaveLength(2);
      expect(roles.filter(r => r.endsWith('(GH)'))).toHaveLength(1);
    }
  });

  it('sau tinh chỉnh (gồm luật 56/456 sau GH): không khung nào thiếu, dư không quá 1 người so với mẫu', () => {
    const { staffList, targets } = build();
    const refined = autoRefineSchedule(staffList, CONFIG, targets, {});
    const counts = countScheduledBySlot(refined, CONFIG, AIO);
    counts.forEach((row, i) => {
      const required = Object.values(REQ)[i];
      expect(Math.min(...row)).toBeGreaterThanOrEqual(required);
      expect(Math.max(...row)).toBeLessThanOrEqual(PATTERN_COUNTS[i] + 1);
    });
  }, 30_000);

  it('Kho thứ 2/thứ 5 đúng cơ cấu sau cả quy trình: mặc định 2 Nam, và 1 Nam + 1 Nữ khi chọn', () => {
    for (const composition of ['2Nam', '1Nam1Nu'] as const) {
      const rules = { ...RULES, khoMonThuComposition: composition };
      const { staffList, targets } = build({ rules });
      const refined = autoRefineSchedule(staffList, CONFIG, targets, {});
      expect(findKhoCompositionIssues(refined, CONFIG, rules)).toEqual([]);
    }
  }, 60_000);

  it('mọi ô (kể cả Kho/TN/GH sau các bước cân bằng) hợp lịch bận; ngày nghỉ còn có người nghỉ thì bù thiếu, không ô nào dưới Yêu cầu', () => {
    const busy: BusySchedule = {};
    mk(16, AIO, 'N').concat(mk(15, AIO, 'U')).forEach((s, i) => {
      busy[s.name] = {};
      for (let k = 0; k < 4; k++) busy[s.name][1 + ((i * 7 + k * 8) % 31)] = 'off';
      busy[s.name][1 + ((i * 5 + 3) % 31)] = i % 2 ? 'morning' : 'afternoon';
    });
    const { staffList, targets } = build({ busy });
    const refined = autoRefineSchedule(staffList, CONFIG, targets, busy);
    for (const s of refined) {
      for (let d = 1; d <= CONFIG.duration; d++) {
        const info = s.schedule[d];
        if (!info || info.role === 'OFF') continue;
        expect(busyAllowsCode(busy, s.id, d, info.shift)).toBe(true);
      }
    }
    const counts = countScheduledBySlot(refined, CONFIG, AIO);
    counts.forEach((row, i) => expect(Math.min(...row)).toBeGreaterThanOrEqual(Object.values(REQ)[i]));
  }, 30_000);
});
