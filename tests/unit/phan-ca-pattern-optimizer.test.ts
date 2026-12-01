import { describe, expect, it } from 'vitest';
import { DEFAULT_RULES } from '../../features/phan-ca/constants';
import { evaluateRotationPattern, roleCodeMinimums, suggestRotationPattern } from '../../features/phan-ca/utils/patternOptimizer';

/**
 * Gợi ý ca xoay (2026-12-01). Kịch bản thật của chủ dự án: 31 NV "BP All In One - ĐMX", Yêu cầu 8/13/12/12/17/8, trần 208h,
 * mã ca đang dùng 123, 456, 2345, 12, 56, 23, 45. "Tạo Nhanh" cũ ra mẫu 16 mục, 256h/NV/tháng, CA5 ~25 người.
 */
const REQ = { '1': 8, '2': 13, '3': 12, '4': 12, '5': 17, '6': 8 };
const USER_CODES = ['123', '456', '2345', '12', '56', '23', '45'];
const ROLES = roleCodeMinimums(DEFAULT_RULES);
const perSlotAvg = (r: ReturnType<typeof suggestRotationPattern>) => r.evaluation!.perSlot.map(p => p.avg);

describe('Phân Ca — gợi ý mẫu ca xoay khớp Yêu cầu', () => {
  it('mã vai trò bắt buộc lấy từ quy tắc Kho/TN/GH', () => {
    expect(ROLES).toEqual({ '123': 3, '456': 3, '2345': 1 });
  });

  it('kịch bản chủ dự án, "Khớp yêu cầu": đủ mọi khung, dư tối thiểu, trong trần giờ, số người CỐ ĐỊNH mỗi ngày', () => {
    const r = suggestRotationPattern({ staffCount: 31, requirements: REQ, allowedCodes: USER_CODES, maxHoursPerMonth: 208, mode: 'match', minCodeCounts: ROLES });
    expect(r.feasible).toBe(true);
    expect(r.pattern).toHaveLength(31);
    const e = r.evaluation!;
    for (const slot of e.perSlot) {
      expect(slot.min).toBe(slot.max); // L = N → không dao động
      expect(slot.min).toBeGreaterThanOrEqual(slot.required);
    }
    // Tối ưu chứng minh bằng tay: có ≥1 mục 2345 (để gán Giao hàng không lệch) thì dư tối thiểu = 2 người·khung/ngày.
    expect(e.personSlotsOver / 31).toBe(2); // kỳ mặc định 31 ngày (trần giờ tính cho tháng dài nhất)
    expect(e.hoursPerPerson.max).toBeLessThanOrEqual(208);
    expect(e.shortRestTransitions).toBe(0);
    for (const [code, n] of Object.entries(ROLES)) expect(r.counts[code]).toBeGreaterThanOrEqual(n);
  });

  it('"Dùng đủ giờ công": vẫn đủ Yêu cầu, giờ công gần trần nhưng KHÔNG ai vượt trần, dư rải đều các khung', () => {
    const r = suggestRotationPattern({ staffCount: 31, requirements: REQ, allowedCodes: USER_CODES, maxHoursPerMonth: 208, mode: 'hours', minCodeCounts: ROLES });
    const e = r.evaluation!;
    expect(e.personSlotsUnder).toBe(0);
    expect(e.hoursPerPerson.max).toBeLessThanOrEqual(208);
    expect(e.hoursPerPerson.avg).toBeGreaterThan(190);
    const ratio = perSlotAvg(r).map((v, i) => v / Object.values(REQ)[i]);
    expect(Math.max(...ratio) - Math.min(...ratio)).toBeLessThan(0.35); // bản AI cũ dồn dư vào CA2 (19/13 = 1,46) trong khi CA5 1,12
  });

  it('dự phòng người nghỉ: cấp dư đúng chừng ấy người', () => {
    const r = suggestRotationPattern({ staffCount: 31, requirements: REQ, allowedCodes: USER_CODES, maxHoursPerMonth: 208, mode: 'match', minCodeCounts: ROLES, expectedAbsentPerDay: 4 });
    // Với 27 người đi làm vẫn đủ: số mục mỗi khung ≥ ⌈Yêu cầu × 31/27⌉.
    r.evaluation!.perSlot.forEach(slot => expect(slot.min).toBeGreaterThanOrEqual(Math.ceil((slot.required * 31) / 27)));
  });

  it('không thể đủ (quá ít người): báo rõ, vẫn trả mẫu trong trần thiếu ít nhất', () => {
    const r = suggestRotationPattern({ staffCount: 10, requirements: REQ, allowedCodes: USER_CODES, maxHoursPerMonth: 208, mode: 'match', minCodeCounts: ROLES });
    expect(r.feasible).toBe(false);
    expect(r.pattern).toHaveLength(10);
    expect(r.warnings.join(' ')).toMatch(/không thể đủ Yêu cầu/);
    expect(r.evaluation!.hoursPerPerson.max).toBeLessThanOrEqual(208);
  });

  it('đủ Yêu cầu thì vượt trần: đưa phương án đủ-nhưng-vượt-trần để quản lý cân nhắc', () => {
    const r = suggestRotationPattern({ staffCount: 12, requirements: { '1': 0, '2': 12, '3': 12, '4': 12, '5': 12, '6': 0 }, allowedCodes: ['2345', '23', '45'], maxHoursPerMonth: 208, mode: 'match' });
    expect(r.feasible).toBe(false);
    expect(r.overCapAlternative?.evaluation.personSlotsUnder).toBe(0);
    expect(r.overCapAlternative!.evaluation.hoursPerPerson.avg).toBeGreaterThan(208);
    expect(r.warnings.join(' ')).toMatch(/vượt trần 208h/);
  });

  it('không mã nào có khung 6 → cảnh báo đúng khung', () => {
    const r = suggestRotationPattern({ staffCount: 31, requirements: REQ, allowedCodes: ['123', '23', '45'], maxHoursPerMonth: 208, mode: 'match' });
    expect(r.warnings.join(' ')).toMatch(/khung 6/);
  });

  it('60 NV, 12 mã: nhanh, đủ Yêu cầu, giờ công giữa các NV chênh ít', () => {
    const req = { '1': 15, '2': 25, '3': 23, '4': 23, '5': 33, '6': 15 };
    const codes = ['12', '23', '34', '45', '56', '123', '234', '345', '456', '2345', '3456', '23456'];
    const t = performance.now();
    const r = suggestRotationPattern({ staffCount: 60, requirements: req, allowedCodes: codes, maxHoursPerMonth: 208, mode: 'match', minCodeCounts: ROLES });
    expect(performance.now() - t).toBeLessThan(3000);
    expect(r.evaluation!.personSlotsUnder).toBe(0);
    expect(r.evaluation!.personSlotsOver / 31).toBeLessThanOrEqual(2);
    expect(r.evaluation!.hoursPerPerson.max - r.evaluation!.hoursPerPerson.min).toBeLessThan(15); // trước khi xét cửa sổ 30 ngày: 153–243h
  });

  it('đánh giá mẫu bất kỳ đúng như bộ xếp lịch (mẫu 15 mục của chủ dự án dao động 10–11 người ở CA1)', () => {
    const p = ['123', '456', '2345', '12', '56', '23', '45', '12', '56', '2345', '123', '456', '2345', '123', '456'];
    const e = evaluateRotationPattern(p, 31, REQ)!;
    expect(e.perSlot.map(s => [s.min, s.max])).toEqual([[10, 11], [18, 19], [14, 15], [14, 15], [18, 19], [10, 11]]);
    expect(e.hoursPerPerson.avg).toBeGreaterThan(200);
  });
});
