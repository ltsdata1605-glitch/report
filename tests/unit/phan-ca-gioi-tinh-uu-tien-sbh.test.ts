import { describe, expect, it } from 'vitest';
import { createFullSchedule } from '../../features/phan-ca/services/scheduleService';
import { autoRefineSchedule } from '../../features/phan-ca/utils/scheduleUtils';
import { resolveDepartmentRequirement } from '../../features/phan-ca/utils/requirements';
import { normalizeSchedulingRules } from '../../features/phan-ca/utils/rules';
import { estimateSbhGenderBounds, summarizeSbhByGender, targetSbhGap } from '../../features/phan-ca/utils/sbhGender';
import { describeSbhGap } from '../../features/phan-ca/components/SbhGenderBanner';
import type { SbhGenderBoost, SchedulingRules, StaffInitialData, StaffMember } from '../../features/phan-ca/types';

/**
 * Ảnh chủ dự án 2026-12-01 (tháng 12/2026, 31 NV "BP All In One - ĐMX"): Thu Ngân "Chỉ Nữ" mà Nam vẫn có "456 TN"; "Ưu tiên SBH:
 * Nữ cao hơn +5h" mà Nam 48–58h, Nữ 41h. Đo: bước xếp lịch đúng giới, các bước TINH CHỈNH đổi TN sang Nam (10–30 ca/tháng); GH
 * "2345" bị hàm chuẩn hoá quy tắc thêm lại → 2 GH/ngày chỉ Nam; cân Nam↔Nữ dừng sớm và bị bước chấm điểm cuối kéo về bằng nhau.
 */
const AIO = 'BP All In One - ĐMX';
const REQ = { '1': 8, '2': 15, '3': 12, '4': 15, '5': 20, '6': 8 };
const PATTERN = [...Array(10).fill('123'), ...Array(10).fill('456'), '2345', '234', '235', '235', '245', '245', '45', '45', '23', '23', '23'];
const CONFIG = { year: 2026, month: 12, startDay: 1, duration: 31 }; // 1/12/2026 là Thứ 3, như ảnh
const BASE: SchedulingRules = {
  gh: { '234': 1 }, kho: { '123': 2, '456': 2 }, tn: { '456': 1 },
  ghGender: 'Nam', khoGender: 'All', tnGender: 'Nu', khoMonThuComposition: '2Nam',
};
const NU_5: SbhGenderBoost = { gender: 'Nu', hours: 5 };
const NONE: SbhGenderBoost = { gender: null, hours: 5 };
const mk = (n: number, prefix: string): StaffInitialData[] => Array.from({ length: n }, (_, i) => ({ name: `${prefix}${100 + i} - NV`, department: AIO }));

const run = (opts: { rules?: Partial<SchedulingRules>; includeTn: boolean; boost: SbhGenderBoost; nam?: number; nu?: number }) => {
  const rules = { ...BASE, ...opts.rules } as SchedulingRules;
  const config = { ...CONFIG, includeTn: opts.includeTn, autoAddWeekendShifts: true, sbhGenderBoost: opts.boost };
  const { staffList, targets } = createFullSchedule({
    config, nams: mk(opts.nam ?? 16, 'N'), nus: mk(opts.nu ?? 15, 'U'), rules, departmentPatterns: { [AIO]: PATTERN },
    busySchedule: {}, previousMonthStats: {}, requirementForDepartment: d => resolveDepartmentRequirement(d, {}, REQ),
  });
  return { rules, refined: autoRefineSchedule(staffList, config, targets, {}, rules) };
};
const roleCells = (staff: StaffMember[], tag: string) =>
  staff.flatMap(s => s.schedule.map((cell, day) => ({ s, day, cell })).filter(x => x.cell?.role.includes(`(${tag})`)));

describe('Phân Ca — quy tắc giới tính GH/Kho/TN giữ nguyên qua các bước tinh chỉnh', () => {
  it.each([
    { includeTn: false, boost: NU_5 },
    { includeTn: true, boost: NU_5 },
    { includeTn: false, boost: NONE },
    { includeTn: true, boost: NONE },
  ])('TN "Chỉ Nữ" (tính TN: $includeTn, ưu tiên: $boost.gender): không Nam nào có TN, mỗi ngày vẫn đủ 1 TN', ({ includeTn, boost }) => {
    const { refined } = run({ includeTn, boost });
    const tn = roleCells(refined, 'TN');
    expect(tn.filter(x => x.s.gender === 'Nam').map(x => `${x.s.name} ngày ${x.day}`)).toEqual([]);
    for (let d = 1; d <= CONFIG.duration; d++) expect(tn.filter(x => x.day === d)).toHaveLength(1);
  }, 60_000);

  it('GH "Chỉ Nữ", Kho "Chỉ Nam", TN "Chỉ Nam": mọi ca vai trò đúng giới sau cả pipeline', () => {
    const { refined } = run({ rules: { ghGender: 'Nu', khoGender: 'Nam', tnGender: 'Nam' }, includeTn: true, boost: NONE });
    expect(roleCells(refined, 'GH').filter(x => x.s.gender !== 'Nu')).toEqual([]);
    expect(roleCells(refined, 'Kho').filter(x => x.s.gender !== 'Nam')).toEqual([]);
    expect(roleCells(refined, 'TN').filter(x => x.s.gender !== 'Nam')).toEqual([]);
    expect(roleCells(refined, 'GH').length).toBe(CONFIG.duration);
  }, 60_000);

  it('không truyền quy tắc → như trước (GH chỉ Nam)', () => {
    const rules = BASE;
    const config = { ...CONFIG, includeTn: false };
    const { staffList, targets } = createFullSchedule({
      config, nams: mk(16, 'N'), nus: mk(15, 'U'), rules, departmentPatterns: { [AIO]: PATTERN }, busySchedule: {}, previousMonthStats: {},
    });
    const refined = autoRefineSchedule(staffList, config, targets, {});
    expect(roleCells(refined, 'GH').filter(x => x.s.gender !== 'Nam')).toEqual([]);
  }, 60_000);
});

describe('Phân Ca — "Ưu tiên SBH Nữ cao hơn" đạt khi có thể, báo đúng khi không thể', () => {
  it.each([
    { includeTn: false, nam: 16, nu: 15 },
    { includeTn: true, nam: 16, nu: 15 },
    { includeTn: true, nam: 14, nu: 17 },
  ])('khả thi (tính TN: $includeTn, $nam Nam/$nu Nữ): chênh Nữ − Nam ≈ +5h', ({ includeTn, nam, nu }) => {
    const { refined, rules } = run({ includeTn, boost: NU_5, nam, nu });
    const summary = summarizeSbhByGender(refined, includeTn)!;
    const bounds = estimateSbhGenderBounds({ rules, nam, nu, includeTn, ...CONFIG })!;
    expect(bounds.maxGap).toBeGreaterThan(5); // có thể đạt theo lý thuyết
    // Bản cũ: +3,6h (dừng khi còn cách 1,5h); có tính TN: −4,6h (TN bị đổi sang Nam + bước cuối kéo về bằng nhau).
    expect(Math.abs(summary.gap - 5)).toBeLessThanOrEqual(1);
  }, 60_000);

  it('GH 2 ca/ngày chỉ Nam (234 + 2345) + Kho T2/T5 "2 Nam": không thể đạt — lịch ra đúng mức tốt nhất, cận lý thuyết khớp', () => {
    const { refined, rules } = run({ rules: { gh: { '234': 1, '2345': 1 } }, includeTn: false, boost: NU_5 });
    const summary = summarizeSbhByGender(refined, false)!;
    const bounds = estimateSbhGenderBounds({ rules, nam: 16, nu: 15, includeTn: false, ...CONFIG })!;
    // GH 31 × (9 + 12) = 651h + Kho thứ 2/thứ 5 (9 ngày × 27h) = 243h chỉ Nam; Kho 22 ngày còn lại 594h ai cũng làm được.
    expect(bounds.maleOnlyHours).toBe(894);
    expect(bounds.flexibleHours).toBe(594);
    expect(bounds.maxGap).toBeCloseTo(594 / 15 - 894 / 16, 5); // −16,3h
    expect(summary.gap).toBeGreaterThanOrEqual(bounds.maxGap - 1);
    expect(bounds.fixedParts.map(p => p.label)).toEqual(['Giao hàng 234 + 2345 (2 ca/ngày) chỉ Nam', 'Kho thứ 2/thứ 5 “2 Nam”']);
    // Gợi ý "bật Tính TN vào SBH": TN 456 chỉ Nữ = 31 × 6,5h / 15 Nữ.
    expect(bounds.tnHoursIfIncluded).toBeCloseTo((31 * 6.5) / 15, 5);
  }, 60_000);

  it('"1 Nam + 1 Nữ" cho Kho thứ 2/thứ 5 chuyển nửa phần Kho đó sang Nữ trong cận lý thuyết', () => {
    const two = estimateSbhGenderBounds({ rules: BASE, nam: 16, nu: 15, includeTn: false, ...CONFIG })!;
    const mixed = estimateSbhGenderBounds({ rules: { ...BASE, khoMonThuComposition: '1Nam1Nu' }, nam: 16, nu: 15, includeTn: false, ...CONFIG })!;
    expect(two.maleOnlyHours - mixed.maleOnlyHours).toBeCloseTo(243 / 2, 5);
    expect(mixed.femaleOnlyHours).toBeCloseTo(243 / 2, 5);
    expect(mixed.maxGap).toBeGreaterThan(two.maxGap);
  });

  it('mục tiêu và câu mô tả', () => {
    expect(targetSbhGap({ gender: 'Nu', hours: 5 })).toBe(5);
    expect(targetSbhGap({ gender: 'Nam', hours: 3 })).toBe(-3);
    // Không ưu tiên giới nào = Nam bằng Nữ (chủ dự án chốt 2026-12-01); "Đều từng người" = không đặt mục tiêu giữa hai giới.
    expect(targetSbhGap({ gender: null, hours: 5 })).toBe(0);
    expect(targetSbhGap({ gender: null, hours: 5, individual: true })).toBeNull();
    expect(describeSbhGap(-16.27)).toBe('Nam cao hơn Nữ 16,3h');
    expect(describeSbhGap(5.2)).toBe('Nữ cao hơn Nam 5,2h');
  });
});

describe('Phân Ca — chuẩn hoá quy tắc không trả lại mã ca đã xoá', () => {
  it('GH chỉ "234", TN chỉ "456", Kho chỉ "123": giữ nguyên, không trộn mã mặc định', () => {
    const rules = normalizeSchedulingRules({ gh: { '234': 1 }, tn: { '456': 1 }, kho: { '123': 3 }, ghGender: 'Nam', khoGender: 'All', tnGender: 'Nu' });
    expect(rules.gh).toEqual({ '234': 1 });
    expect(rules.tn).toEqual({ '456': 1 });
    expect(rules.kho).toEqual({ '123': 3 });
    expect(rules.tnGender).toBe('Nu');
    expect(rules.khoMonThuComposition).toBe('2Nam');
  });

  it('thiếu hẳn bảng (dữ liệu rất cũ) → dùng mặc định', () => {
    const rules = normalizeSchedulingRules({ ghGender: 'Nam' } as Partial<SchedulingRules>);
    expect(rules.gh).toEqual({ '2345': 1 });
    expect(rules.tn).toEqual({ '123': 1, '456': 1 });
  });
});
