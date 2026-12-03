import { describe, expect, it } from 'vitest';
import { createFullSchedule } from '../../features/phan-ca/services/scheduleService';
import { autoRefineSchedule, calculateSpecialHours } from '../../features/phan-ca/utils/scheduleUtils';
import { balanceRoleAssignments } from '../../features/phan-ca/utils/roleBalancer';
import { countScheduledBySlot, resolveDepartmentRequirement } from '../../features/phan-ca/utils/requirements';
import { findKhoCompositionIssues } from '../../features/phan-ca/utils/khoComposition';
import { busyAllowsCode } from '../../features/phan-ca/services/scheduleService';
import { estimateSbhGenderBounds, hasWorkingDay, summarizeSbhByGender } from '../../features/phan-ca/utils/sbhGender';
import { describeRoleHours, describeSbhBound } from '../../features/phan-ca/components/SbhGenderBanner';
import type { BusySchedule, SbhGenderBoost, SchedulingRules, StaffInitialData, StaffMember } from '../../features/phan-ca/types';

/**
 * Cân bằng vai trò (2026-12-01, utils/roleBalancer.ts) — yêu cầu chủ dự án: (1) không chọn ưu tiên thì giờ SBH trung bình Nam = Nữ;
 * (2) số ngày Kho / Giao hàng / Thu ngân đều — Nam với Nam, Nữ với Nữ; (3) theo đúng Quy tắc GH/Kho/TN người dùng sửa; (4) chênh SBH
 * trong cùng giới ≤ 3h. (1) và (4) không đạt cùng lúc được vì giờ SBH là nguyên ca → có 2 lựa chọn: "Nam = Nữ" (mặc định) và
 * "Đều từng người". Dữ liệu: mẫu ca 15 mục + Yêu cầu trong ảnh chủ dự án, quy tắc GH 234 Chỉ Nam, Kho 123/456 ×2, TN 456 Chỉ Nữ.
 */
const AIO = 'BP All In One - ĐMX';
const REQ = { '1': 8, '2': 15, '3': 12, '4': 15, '5': 20, '6': 8 };
const USER_PATTERN = ['123', '456', '45', '123', '456', '23', '45', '123', '456', '245', '123', '456', '235', '123', '56'];
const RULES: SchedulingRules = {
  gh: { '234': 1 }, kho: { '123': 2, '456': 2 }, tn: { '456': 1 },
  ghGender: 'Nam', khoGender: 'All', tnGender: 'Nu', khoMonThuComposition: '2Nam',
};
const CONFIG = { year: 2026, month: 12, startDay: 1, duration: 31 };
const NAM_BANG_NU: SbhGenderBoost = { gender: null, hours: 5 };
const DEU_TUNG_NGUOI: SbhGenderBoost = { gender: null, hours: 5, individual: true };
const mk = (n: number, prefix: string, dept = AIO): StaffInitialData[] => Array.from({ length: n }, (_, i) => ({ name: `${prefix}${100 + i} - NV`, department: dept }));

const build = (opts: { nam: number; nu: number; includeTn: boolean; boost: SbhGenderBoost; busy?: BusySchedule; rules?: Partial<SchedulingRules> }) => {
  const rules = { ...RULES, ...opts.rules } as SchedulingRules;
  const config = { ...CONFIG, includeTn: opts.includeTn, autoAddWeekendShifts: true, sbhGenderBoost: opts.boost };
  const busy = opts.busy ?? {};
  const { staffList, targets } = createFullSchedule({
    config, nams: mk(opts.nam, 'N'), nus: mk(opts.nu, 'U'), rules, departmentPatterns: { [AIO]: USER_PATTERN },
    busySchedule: busy, previousMonthStats: {}, requirementForDepartment: d => resolveDepartmentRequirement(d, {}, REQ),
  });
  const coverageBefore = countScheduledBySlot(staffList, config, AIO);
  const refined = autoRefineSchedule(staffList, config, targets, busy, rules);
  return { rules, config, busy, refined, coverageBefore };
};
const roleCount = (s: StaffMember, tag: string) => s.schedule.filter(c => c?.role.includes(`(${tag})`)).length;
const spread = (values: number[]) => Math.max(...values) - Math.min(...values);
const avg = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length;
const genders = (staff: StaffMember[]) => ({ nam: staff.filter(s => s.gender === 'Nam'), nu: staff.filter(s => s.gender === 'Nu') });
/** Vi phạm: vai trò ngay sau ngày GH, 2 ngày vai trò liền nhau, Kho/TN cùng loại cách < 3 ngày, GH cách < 7 ngày. */
const violations = (staff: StaffMember[]) => {
  let v = 0;
  for (const s of staff) {
    const tag = (d: number) => s.schedule[d]?.role.match(/\((GH|Kho|TN)\)/)?.[1] ?? '';
    for (let d = 1; d <= 31; d++) {
      const t = tag(d);
      if (!t) continue;
      if (d > 1 && tag(d - 1) === 'GH') v++;
      if (d < 31 && tag(d + 1)) v++;
      for (let k = 2; k <= (t === 'GH' ? 6 : 2); k++) if (d + k <= 31 && tag(d + k) === t) v++;
    }
  }
  return v;
};
const expectCountsEvenWithinGender = (staff: StaffMember[]) => {
  const { nam, nu } = genders(staff);
  expect(spread(nam.map(s => roleCount(s, 'GH')))).toBeLessThanOrEqual(1);
  expect(spread(nam.map(s => roleCount(s, 'Kho')))).toBeLessThanOrEqual(1);
  expect(spread(nu.map(s => roleCount(s, 'Kho')))).toBeLessThanOrEqual(1);
  expect(spread(nu.map(s => roleCount(s, 'TN')))).toBeLessThanOrEqual(1);
  // Quy tắc của người dùng: GH Chỉ Nam, TN Chỉ Nữ.
  expect(nu.reduce((n, s) => n + roleCount(s, 'GH'), 0)).toBe(0);
  expect(nam.reduce((n, s) => n + roleCount(s, 'TN'), 0)).toBe(0);
};

describe('Phân Ca — cân bằng vai trò GH/Kho/TN và giờ SBH', () => {
  it.each([
    { label: '16 Nam/15 Nữ, không tính TN', nam: 16, nu: 15, includeTn: false },
    { label: '16 Nam/15 Nữ, có tính TN', nam: 16, nu: 15, includeTn: true },
    { label: '13 Nam/18 Nữ, có tính TN', nam: 13, nu: 18, includeTn: true },
  ])('"Nam = Nữ" ($label): trung bình SBH hai giới lệch ≤ 1h, số ngày mỗi vai trò đều trong từng giới', ({ nam, nu, includeTn }) => {
    const { refined, coverageBefore, config } = build({ nam, nu, includeTn, boost: NAM_BANG_NU });
    const g = genders(refined);
    const sbh = (s: StaffMember) => calculateSpecialHours(s, includeTn);
    // Bản cũ: Nam hơn Nữ 3,6–4,0h ở cùng kịch bản.
    expect(Math.abs(avg(g.nu.map(sbh)) - avg(g.nam.map(sbh)))).toBeLessThanOrEqual(1);
    expectCountsEvenWithinGender(refined);
    expect(violations(refined)).toBe(0);
    expect(findKhoCompositionIssues(refined, config, RULES)).toEqual([]);
    expect(countScheduledBySlot(refined, config, AIO)).toEqual(coverageBefore); // chỉ đổi chỗ trong ngày → số người mỗi khung giữ nguyên
  }, 60_000);

  it.each([
    { label: '16 Nam/15 Nữ, không tính TN', nam: 16, nu: 15, includeTn: false },
    { label: '16 Nam/15 Nữ, có tính TN', nam: 16, nu: 15, includeTn: true },
    { label: '14 Nam/17 Nữ, không tính TN', nam: 14, nu: 17, includeTn: false },
  ])('"Đều từng người" ($label): trong cùng giới chênh ≤ 3h, số ngày vẫn đều', ({ nam, nu, includeTn }) => {
    const { refined } = build({ nam, nu, includeTn, boost: DEU_TUNG_NGUOI });
    const g = genders(refined);
    const sbh = (s: StaffMember) => calculateSpecialHours(s, includeTn);
    // Bản cũ (không ưu tiên): Nam chênh 5h, Nữ chênh tới 6h; "Nam = Nữ" mới: 6–8,5h (giá phải trả để bằng trung bình).
    expect(spread(g.nam.map(sbh))).toBeLessThanOrEqual(3);
    expect(spread(g.nu.map(sbh))).toBeLessThanOrEqual(3);
    expectCountsEvenWithinGender(refined);
    expect(violations(refined)).toBe(0);
  }, 60_000);

  it('không thể "Nam = Nữ" (14 Nam/17 Nữ, TN không tính, GH + Kho T2/T5 chỉ Nam): ra đúng mức tốt nhất theo cận lý thuyết', () => {
    const { refined, rules } = build({ nam: 14, nu: 17, includeTn: false, boost: NAM_BANG_NU });
    const g = genders(refined);
    const sbh = (s: StaffMember) => calculateSpecialHours(s, false);
    const gap = avg(g.nu.map(sbh)) - avg(g.nam.map(sbh));
    const bounds = estimateSbhGenderBounds({ rules, nam: 14, nu: 17, includeTn: false, ...CONFIG })!;
    expect(bounds.maxGap).toBeLessThan(-1.5); // không thể tới 0 → giao diện báo "KHÔNG THỂ đạt"
    expect(gap).toBeGreaterThanOrEqual(bounds.maxGap - 0.5);
  }, 60_000);

  it('lịch bận: không ô nào lọt buổi bận, số ngày vẫn đều, Nam = Nữ', () => {
    const busy: BusySchedule = {};
    [...mk(16, 'N'), ...mk(15, 'U')].forEach((s, i) => {
      busy[s.name] = {};
      for (let k = 0; k < 4; k++) busy[s.name][1 + ((i * 7 + k * 8) % 31)] = 'off';
      busy[s.name][1 + ((i * 5 + 3) % 31)] = i % 2 ? 'morning' : 'afternoon';
    });
    const { refined } = build({ nam: 16, nu: 15, includeTn: false, boost: NAM_BANG_NU, busy });
    for (const s of refined) {
      for (let d = 1; d <= 31; d++) {
        const info = s.schedule[d];
        if (info && info.role !== 'OFF') expect(busyAllowsCode(busy, s.id, d, info.shift)).toBe(true);
      }
    }
    expectCountsEvenWithinGender(refined);
    const g = genders(refined);
    const sbh = (s: StaffMember) => calculateSpecialHours(s, false);
    expect(Math.abs(avg(g.nu.map(sbh)) - avg(g.nam.map(sbh)))).toBeLessThanOrEqual(1);
  }, 60_000);

  it('Quy tắc người dùng đổi (GH Chỉ Nữ, Kho Chỉ Nam, TN Chỉ Nam): vai trò đúng giới, số ngày đều trong giới được làm', () => {
    const { refined } = build({ nam: 16, nu: 15, includeTn: true, boost: NAM_BANG_NU, rules: { ghGender: 'Nu', khoGender: 'Nam', tnGender: 'Nam' } });
    const g = genders(refined);
    expect(g.nam.reduce((n, s) => n + roleCount(s, 'GH'), 0)).toBe(0);
    expect(g.nu.reduce((n, s) => n + roleCount(s, 'Kho') + roleCount(s, 'TN'), 0)).toBe(0);
    expect(spread(g.nu.map(s => roleCount(s, 'GH')))).toBeLessThanOrEqual(1);
    expect(spread(g.nam.map(s => roleCount(s, 'Kho')))).toBeLessThanOrEqual(1);
    expect(spread(g.nam.map(s => roleCount(s, 'TN')))).toBeLessThanOrEqual(1);
  }, 60_000);

  it('cùng dữ liệu → cùng kết quả (hạt ngẫu nhiên cố định), không làm thêm vi phạm', () => {
    const config = { ...CONFIG, includeTn: false };
    const { staffList } = createFullSchedule({
      config, nams: mk(16, 'N'), nus: mk(15, 'U'), rules: RULES, departmentPatterns: { [AIO]: USER_PATTERN },
      busySchedule: {}, previousMonthStats: {}, requirementForDepartment: d => resolveDepartmentRequirement(d, {}, REQ),
    });
    const runOnce = () => {
      const copy = structuredClone(staffList);
      const result = balanceRoleAssignments(copy, { ...CONFIG, includeTn: false, targetGap: 0, rules: RULES });
      return { result, roles: copy.map(s => s.schedule.map(c => c?.role ?? '').join('|')) };
    };
    const a = runOnce();
    const b = runOnce();
    expect(a.roles).toEqual(b.roles);
    expect(a.result.after.violations).toBeLessThanOrEqual(a.result.before.violations);
    expect(a.result.after.countExcess).toBe(0);
  }, 60_000);

  it('60 nhân viên: xong trong thời gian cho phép', () => {
    const t = performance.now();
    const rules = RULES;
    const config = { ...CONFIG, includeTn: false, sbhGenderBoost: NAM_BANG_NU };
    const pattern = [...USER_PATTERN, ...USER_PATTERN, ...USER_PATTERN, ...USER_PATTERN].slice(0, 60);
    const { staffList, targets } = createFullSchedule({
      config, nams: mk(30, 'N'), nus: mk(30, 'U'), rules: { ...rules, kho: { '123': 4, '456': 4 }, gh: { '234': 2 }, tn: { '456': 2 } },
      departmentPatterns: { [AIO]: pattern }, busySchedule: {}, previousMonthStats: {},
    });
    autoRefineSchedule(staffList, config, targets, {}, rules);
    expect(performance.now() - t).toBeLessThan(8000);
  }, 60_000);

  // Rà soát 02/12: bộ cân từng đổi cơ cấu Kho T2/T5 lấy bớt vi phạm khoảng cách khi một giới rất ít người (bản cũ 0 → 0).
  it.each([
    { nam: 6, nu: 25, composition: '2Nam' as const },
    { nam: 20, nu: 4, composition: '1Nam1Nu' as const },
    { nam: 4, nu: 27, composition: '1Nam1Nu' as const },
  ])('cơ cấu Kho T2/T5 "$composition" ($nam Nam/$nu Nữ) không bị làm sai thêm; ràng buộc tuyệt đối không tăng', ({ nam, nu, composition }) => {
    const rules = { ...RULES, khoMonThuComposition: composition };
    const config = { ...CONFIG, includeTn: false, autoAddWeekendShifts: true, sbhGenderBoost: NAM_BANG_NU };
    const { staffList, targets } = createFullSchedule({
      config, nams: mk(nam, 'N'), nus: mk(nu, 'U'), rules, departmentPatterns: { [AIO]: USER_PATTERN },
      busySchedule: {}, previousMonthStats: {}, requirementForDepartment: d => resolveDepartmentRequirement(d, {}, REQ),
    });
    const issuesBefore = findKhoCompositionIssues(staffList, config, rules).length;
    const refined = autoRefineSchedule(staffList, config, targets, {}, rules);
    expect(findKhoCompositionIssues(refined, config, rules).length).toBeLessThanOrEqual(issuesBefore);
    const direct = balanceRoleAssignments(structuredClone(staffList), { ...CONFIG, includeTn: false, targetGap: 0, rules });
    expect(direct.after.hardViolations).toBeLessThanOrEqual(direct.before.hardViolations);
    expect(direct.after.violations).toBeLessThanOrEqual(direct.before.violations);
  }, 60_000);

  it('người nghỉ cả tháng không tính vào trung bình: "Nam = Nữ" vẫn đạt', () => {
    const busy: BusySchedule = { 'U100 - NV': Object.fromEntries(Array.from({ length: 31 }, (_, i) => [i + 1, 'off' as const])) };
    const { refined } = build({ nam: 16, nu: 15, includeTn: false, boost: NAM_BANG_NU, busy });
    expect(refined.filter(s => !hasWorkingDay(s)).map(s => s.name)).toEqual(['U100 - NV']);
    const summary = summarizeSbhByGender(refined.filter(hasWorkingDay), false)!;
    expect(summary.nu).toBe(14);
    expect(Math.abs(summary.gap)).toBeLessThanOrEqual(1.5); // ngưỡng "Đạt" của giao diện (SBH_GAP_TOLERANCE)
  }, 60_000);

  it('câu chữ dải cảnh báo: giới hạn nói đúng chiều; số giờ ca lấy từ quy tắc thật', () => {
    expect(describeSbhBound(7, true)).toBe('Nữ cao hơn Nam tối đa 7h');
    expect(describeSbhBound(-6, true)).toBe('Nam vẫn cao hơn Nữ ít nhất 6h');
    expect(describeSbhBound(-10, false)).toBe('Nam cao hơn Nữ tối đa 10h');
    expect(describeSbhBound(2, false)).toBe('Nữ vẫn cao hơn Nam ít nhất 2h');
    expect(describeRoleHours(RULES, false)).toBe('Kho 6,5–7h, Giao hàng 9h');
    expect(describeRoleHours({ ...RULES, gh: { '2345': 1 }, kho: { '12': 2 } }, true)).toBe('Kho 4h, Giao hàng 12h, Thu ngân 6,5h');
  });
});

