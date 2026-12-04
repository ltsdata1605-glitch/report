import { describe, expect, it } from 'vitest';
import { computeRoleDayTargets, formatDayTarget, minDaysFor, type RoleTargetInput } from '../../features/phan-ca/utils/roleTargets';
import type { SchedulingRules } from '../../features/phan-ca/types';

/**
 * 2026-12-04: thanh Mục tiêu theo GIỚI. Ảnh chủ dự án (T12/2026, 15 Nam / 16 Nữ, Nữ +5h): bản cũ "KHO ~4 / TN ~1 / GH ~3" (chia đều
 * mọi người); lịch đúng mục tiêu SBH thực tế Kho Nam 2–3 / Nữ 5–6, TN Nữ 1–2, GH Nam 2–3.
 */
const RULES: SchedulingRules = {
  gh: { '234': 1 }, kho: { '123': 2, '456': 2 }, tn: { '456': 1 },
  ghGender: 'Nam', khoGender: 'All', tnGender: 'Nu', khoMonThuComposition: '1Nam1Nu',
};
const base = (over: Partial<RoleTargetInput> = {}): RoleTargetInput => ({
  rules: RULES, nam: 15, nu: 16, includeTn: false, year: 2026, month: 12, startDay: 1, duration: 31, targetGap: 5, ...over,
});

describe('Phân Ca — Mục tiêu số ngày theo giới', () => {
  it('T12/2026 Nữ +5h: KHO Nam ~2–3 · Nữ ~5–6, TN chỉ Nữ ~1–2, GH chỉ Nam ~2–3 (khớp lịch thật)', () => {
    const t = computeRoleDayTargets(base())!;
    expect(formatDayTarget(t.Kho.Nam!)).toBe('~2–3');
    expect(formatDayTarget(t.Kho.Nu!)).toBe('~5–6');
    expect(t.Kho.Nu!.avg).toBeCloseTo(5.69, 2);
    expect(t.TN).toEqual({ Nu: expect.objectContaining({ lo: 1, hi: 2 }) });
    expect(t.GH).toEqual({ Nam: expect.objectContaining({ lo: 2, hi: 3 }) });
    // Tổng ca Kho giữ nguyên: 15 × Nam + 16 × Nữ = 4 ca/ngày × 31 ngày.
    expect(15 * t.Kho.Nam!.avg + 16 * t.Kho.Nu!.avg).toBeCloseTo(124, 6);
  });

  it('Nam = Nữ / Đều từng người (mục tiêu 0): Kho Nữ ít hơn khi Nữ +5h nhưng vẫn nhiều hơn Nam (GH đã cho Nam ~18,6h)', () => {
    const zero = computeRoleDayTargets(base({ targetGap: 0 }))!;
    const deu = computeRoleDayTargets(base({ targetGap: null }))!;
    expect(deu).toEqual(zero);
    expect(zero.Kho.Nu!.avg).toBeLessThan(computeRoleDayTargets(base())!.Kho.Nu!.avg);
    expect(zero.Kho.Nu!.avg).toBeGreaterThan(zero.Kho.Nam!.avg);
  });

  it('mục tiêu vượt khả năng → kẹp (Nữ nhận hết phần Kho linh hoạt), không ra số âm', () => {
    const t = computeRoleDayTargets(base({ targetGap: 40 }))!;
    // Nam chỉ còn phần Kho T2/T5 bắt buộc: 9 ngày × 2 mã × 1 người = 18 ca / 15 Nam.
    expect(t.Kho.Nam!.avg).toBeCloseTo(18 / 15, 6);
    // Chiều ngược: Nam đã có ~18,6h GH nên chênh nhỏ nhất có thể là −58,7h → −80h mới kẹp về 0 phần linh hoạt cho Nữ.
    expect(computeRoleDayTargets(base({ targetGap: -40 }))!.Kho.Nu!.avg).toBeGreaterThan(18 / 16);
    expect(computeRoleDayTargets(base({ targetGap: -80 }))!.Kho.Nu!.avg).toBeCloseTo(18 / 16, 6);
  });

  it('TN "Không yêu cầu" và KHÔNG tính SBH → chia đều mọi người; có tính SBH → theo giới', () => {
    const rules = { ...RULES, tnGender: 'All' as const };
    expect(computeRoleDayTargets(base({ rules }))!.TN).toEqual({ all: expect.objectContaining({ lo: 1, hi: 1 }) });
    const tn = computeRoleDayTargets(base({ rules, includeTn: true }))!.TN;
    expect(tn.Nam && tn.Nu).toBeTruthy();
    expect(15 * tn.Nam!.avg + 16 * tn.Nu!.avg).toBeCloseTo(31, 6);
  });

  it('Kho "Chỉ Nam" → chỉ Nam có mục tiêu Kho; quy tắc rỗng → không có mục tiêu', () => {
    const t = computeRoleDayTargets(base({ rules: { ...RULES, khoGender: 'Nam' } }))!;
    expect(t.Kho).toEqual({ Nam: expect.objectContaining({ avg: 124 / 15 }) });
    expect(computeRoleDayTargets(base({ rules: { ...RULES, gh: {} } }))!.GH).toEqual({});
  });

  it('minDaysFor: tô đỏ theo mục tiêu CỦA GIỚI người đó; giới không làm vai trò → không tô', () => {
    const t = computeRoleDayTargets(base())!;
    expect(minDaysFor(t.Kho, 'Nam')).toBe(2);
    expect(minDaysFor(t.Kho, 'Nu')).toBe(5);
    expect(minDaysFor(t.TN, 'Nam')).toBeUndefined();
    expect(minDaysFor(t.GH, 'Nu')).toBeUndefined();
  });
});
