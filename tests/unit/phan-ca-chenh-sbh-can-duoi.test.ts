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

/**
 * Đối chiếu với VÉT CẠN ngây thơ (cài đặt độc lập: liệt kê từng người, tập trạng thái dạng chuỗi) trên nhiều cấu hình nhỏ có hạt cố
 * định — bắt lỗi dịch bit / gom nhóm / cận cơ cấu T2-T5 mà các ca lớn ở trên khó lộ ra.
 */
describe('Phân Ca — feasibleSbhGaps khớp vét cạn trên cấu hình nhỏ', () => {
  const HOURS: Record<string, number> = { '1': 1, '2': 3, '3': 3, '4': 3, '5': 3, '6': 0.5 };
  const hoursOf = (code: string) => code.split('').reduce((s, ch) => s + HOURS[ch], 0);
  let seed = 20261204;
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  const pick = <T,>(xs: T[]) => xs[Math.floor(rnd() * xs.length)];
  const CODES = ['123', '456', '234', '23', '45', '2345'];

  /** Tập (Nữ − Nam) bằng vét cạn: mỗi người một vector số ca theo (vai trò, mã); tổng từng (vai trò, mã) = quy tắc × số ngày. */
  const naive = (inp: SpreadBoundInput, spread: number): number[] => {
    const { rules, nam, nu, includeTn, duration } = inp;
    let monThu = 0;
    for (let d = 1; d <= duration; d++) { const w = new Date(inp.year, inp.month - 1, inp.startDay + d - 1).getDay(); if (w === 1 || w === 4) monThu++; }
    type Slot = { h: number; total: number; namMin: number; namMax: number };
    const slots: Slot[] = [];
    const add = (table: Record<string, number>, gender: 'Nam' | 'Nu' | 'All', isKho: boolean) => {
      for (const [code, n] of Object.entries(table)) {
        if (!(n > 0)) continue;
        const total = n * duration;
        let namMin = 0, namMax = total;
        if (gender === 'Nam') namMin = total; else if (gender === 'Nu') namMax = 0;
        else if (isKho && n === 2) { if (rules.khoMonThuComposition === '1Nam1Nu') { namMin = monThu; namMax = total - monThu; } else namMin = 2 * monThu; }
        slots.push({ h: hoursOf(code), total, namMin, namMax });
      }
    };
    add(rules.gh, rules.ghGender, false);
    add(rules.kho, rules.khoGender, true);
    if (includeTn) add(rules.tn, rules.tnGender, false);
    // Một giới: tập vector tổng (theo slot) đạt được với `persons` người, mỗi người tổng giờ trong [lo, lo + spread].
    const side = (persons: number, maxPer: number[], lo: number): Set<string> => {
      const types: number[][] = [];
      const rec = (i: number, cur: number[], h: number) => {
        if (h > lo + spread + 1e-9) return;
        if (i === slots.length) { if (h >= lo - 1e-9) types.push([...cur]); return; }
        for (let c = 0; c <= maxPer[i]; c++) { cur.push(c); rec(i + 1, cur, h + c * slots[i].h); cur.pop(); }
      };
      rec(0, [], 0);
      let states = new Set<string>([slots.map(() => 0).join(',')]);
      for (let p = 0; p < persons; p++) {
        const next = new Set<string>();
        for (const st of states) { const v = st.split(',').map(Number); for (const t of types) { const w = v.map((x, i) => x + t[i]); if (w.every((x, i) => x <= maxPer[i])) next.add(w.join(',')); } }
        states = next;
      }
      return states;
    };
    const namMax = slots.map(s => s.namMax), nuMax = slots.map(s => s.total - s.namMin);
    const H = slots.reduce((s, x) => s + x.total * x.h, 0);
    const out = new Set<number>();
    const nuSets: Set<string>[] = [], namSets: Set<string>[] = [];
    for (let lo = 0; lo <= H; lo += 0.5) { nuSets.push(side(nu, nuMax, lo)); namSets.push(side(nam, namMax, lo)); }
    const nuAll = new Set(nuSets.flatMap(s => [...s]));
    const namAll = new Set(namSets.flatMap(s => [...s]));
    for (const key of nuAll) {
      const f = key.split(',').map(Number);
      const m = slots.map((s, i) => s.total - f[i]);
      if (m.some((x, i) => x < slots[i].namMin || x > slots[i].namMax)) continue;
      if (!namAll.has(m.join(','))) continue;
      const hf = f.reduce((s, x, i) => s + x * slots[i].h, 0);
      out.add(Math.round((hf / nu - (H - hf) / nam) * 100) / 100);
    }
    return [...out].sort((a, b) => a - b);
  };

  it.each(Array.from({ length: 25 }, (_, k) => k))('cấu hình ngẫu nhiên #%i', () => {
    const table = (k: number) => Object.fromEntries(Array.from({ length: k }, () => [pick(CODES), pick([1, 1, 2])]));
    const rules: SchedulingRules = {
      gh: table(1), kho: table(pick([1, 2])), tn: table(1),
      ghGender: pick(['Nam', 'Nu', 'All'] as const), khoGender: pick(['Nam', 'Nu', 'All'] as const), tnGender: pick(['Nam', 'Nu', 'All'] as const),
      khoMonThuComposition: pick(['2Nam', '1Nam1Nu'] as const),
    };
    const inp: SpreadBoundInput = { rules, nam: 2 + Math.floor(rnd() * 2), nu: 2 + Math.floor(rnd() * 2), includeTn: rnd() < 0.5, year: 2026, month: 12, startDay: 1, duration: 3 + Math.floor(rnd() * 3) };
    const spread = pick([2, 3, 4]);
    const got = feasibleSbhGaps(inp, spread);
    if (got === null) return; // dữ liệu lạ (cận mâu thuẫn) — hàm từ chối kết luận là đúng
    expect(got).toEqual(naive(inp, spread));
  }, 60_000);
});
