import { describe, expect, it } from 'vitest';
import { createFullSchedule } from '../../features/phan-ca/services/scheduleService';
import { autoRefineSchedule } from '../../features/phan-ca/utils/scheduleUtils';
import { resolveDepartmentRequirement } from '../../features/phan-ca/utils/requirements';
import type { SbhGenderBoost, ScheduleInfo, SchedulingRules, StaffInitialData, StaffMember } from '../../features/phan-ca/types';

/**
 * Lỗi 2026-12-04 (tạo lại lịch T12 của chủ dự án): bước "mỗi người ≤ 1 ngày Kho/GH trong khối T6-T7-CN" của autoRefineSchedule chuyển
 * NHÃN vai trò sang người khác cùng ngày mà không kiểm mã ca → GH 234 thành "2456 (GH)" (456 + tăng ca), "245 (GH)", "235 (GH)"…, còn
 * người làm 234 thì không có vai trò. Quét 576 lịch: 392 lịch có ô sai mã (874 ô); lịch thật đã lưu 7–10/2026 cũng có.
 * Tính chất phải giữ: mọi ô vai trò mang ĐÚNG một mã ca của quy tắc vai trò đó, và mỗi ngày đủ đúng số người từng mã.
 */
const AIO = 'BP All In One - ĐMX';
// Mẫu ca xoay + Yêu cầu + quy tắc thật của chủ dự án (12/2026, 15 Nam / 16 Nữ).
const PATTERN = ['123', '456', '45', '123', '456', '23', '45', '123', '456', '245', '123', '456', '235', '123', '56'];
const REQ = { '1': 8, '2': 15, '3': 12, '4': 15, '5': 18, '6': 8 };
const RULES: SchedulingRules = {
  gh: { '234': 1 }, kho: { '123': 2, '456': 2 }, tn: { '456': 1 },
  ghGender: 'Nam', khoGender: 'All', tnGender: 'Nu', khoMonThuComposition: '1Nam1Nu',
};
const NU_5: SbhGenderBoost = { gender: 'Nu', hours: 5 };
const NAM_BANG_NU: SbhGenderBoost = { gender: null, hours: 5 };
const mk = (n: number, prefix: string): StaffInitialData[] => Array.from({ length: n }, (_, i) => ({ name: `${prefix}${100 + i} - NV`, department: AIO }));

const run = (opts: { month: number; includeTn: boolean; boost: SbhGenderBoost; rules?: SchedulingRules }) => {
  const rules = opts.rules ?? RULES;
  const duration = new Date(2026, opts.month, 0).getDate();
  const config = { year: 2026, month: opts.month, startDay: 1, duration, includeTn: opts.includeTn, autoAddWeekendShifts: true, autoAddWeekendShift1: false, sbhGenderBoost: opts.boost };
  const { staffList, targets } = createFullSchedule({
    config, nams: mk(15, 'N'), nus: mk(16, 'U'), rules, departmentPatterns: { [AIO]: PATTERN }, busySchedule: {}, previousMonthStats: {},
    requirementForDepartment: d => resolveDepartmentRequirement(d, { [AIO]: REQ }, REQ),
  });
  return { rules, duration, staff: autoRefineSchedule(staffList, config, targets, {}, rules) };
};

/** Mã gốc của ô vai trò: bỏ khung giờ "Tăng ca T7-CN" tự thêm ("2345 (GH)" thêm "5" → "234"). */
const baseCode = (cell: ScheduleInfo) => {
  const added = cell.addedWeekendShifts ?? '';
  return cell.role.split(' ')[0].split('').filter(ch => !added.includes(ch)).join('');
};
const TABLE = { GH: 'gh', Kho: 'kho', TN: 'tn' } as const;

const roleCodeIssues = (staff: StaffMember[], rules: SchedulingRules, duration: number): string[] => {
  const issues: string[] = [];
  for (let d = 1; d <= duration; d++) {
    const perCode: Record<string, number> = {};
    for (const s of staff) {
      const cell = s.schedule[d];
      const tag = /\((GH|Kho|TN)\)/.exec(cell?.role ?? '')?.[1] as keyof typeof TABLE | undefined;
      if (!cell || !tag) continue;
      const code = baseCode(cell);
      if (cell.role.split(' ')[0] !== cell.shift) issues.push(`ngày ${d} ${s.name}: vai trò "${cell.role}" khác mã ca đang làm "${cell.shift}"`);
      if (!(code in rules[TABLE[tag]])) issues.push(`ngày ${d} ${s.name}: "${cell.role}" — mã ${code} không có trong quy tắc ${tag}`);
      perCode[`${tag} ${code}`] = (perCode[`${tag} ${code}`] ?? 0) + 1;
    }
    for (const tag of Object.keys(TABLE) as (keyof typeof TABLE)[]) {
      for (const [code, need] of Object.entries(rules[TABLE[tag]])) {
        const got = perCode[`${tag} ${code}`] ?? 0;
        if (got !== need) issues.push(`ngày ${d}: ${tag} ${code} có ${got}/${need} người`);
      }
    }
  }
  return issues;
};

describe('Phân Ca — vai trò luôn đi cùng đúng mã ca của quy tắc', () => {
  it.each(Array.from({ length: 12 }, (_, i) => ({ month: i + 1, includeTn: i % 2 === 1, boost: i % 3 === 0 ? NAM_BANG_NU : NU_5 })))(
    'tháng $month/2026 (tính TN: $includeTn, ưu tiên: $boost.gender): mọi ô GH/Kho/TN đúng mã ca, mỗi ngày đủ người từng mã',
    ({ month, includeTn, boost }) => {
      const { staff, rules, duration } = run({ month, includeTn, boost });
      expect(roleCodeIssues(staff, rules, duration)).toEqual([]);
    }, 60_000);

  it('quy tắc mặc định (GH 2345, TN 123 + 456 không yêu cầu giới): cũng đúng mã', () => {
    const rules: SchedulingRules = { gh: { '2345': 1 }, kho: { '123': 2, '456': 2 }, tn: { '123': 1, '456': 1 }, ghGender: 'Nam', khoGender: 'All', tnGender: 'All', khoMonThuComposition: '2Nam' };
    for (const month of [3, 8, 12]) {
      const { staff, duration } = run({ month, includeTn: false, boost: NAM_BANG_NU, rules });
      expect(roleCodeIssues(staff, rules, duration)).toEqual([]);
    }
  }, 60_000);

  it('lịch T12/2026 của chủ dự án (Nữ +5h): ngày 26 (T7) người Giao hàng làm 2345, không phải "2456 (GH)"', () => {
    const { staff } = run({ month: 12, includeTn: false, boost: NU_5 });
    const gh26 = staff.filter(s => s.schedule[26]?.role.includes('(GH)'));
    expect(gh26).toHaveLength(1);
    expect(gh26[0].schedule[26]).toMatchObject({ shift: '2345', role: '2345 (GH)', addedWeekendShifts: '5' });
  }, 60_000);
});
