import { describe, expect, it } from 'vitest';
import type { StaffMember } from '../../features/phan-ca/types';
import { DEFAULT_RULES } from '../../features/phan-ca/constants';
import { findKhoCompositionIssues, selectKhoMonThuCandidates } from '../../features/phan-ca/utils/khoComposition';

const staff = (id: string, gender: 'Nam' | 'Nu', role?: string): StaffMember => ({
  id,
  name: id,
  gender,
  department: 'BP All In One',
  stats: { gh: 0, kho: 0, tn: 0, offDays: 0, swapCount: 0 },
  schedule: [null, role ? { shift: role.split(' ')[0], role } : null],
  changeHistory: [],
});
// 2026-11-30 là Thứ 2 (getDay() = 1).
const MONDAY = { year: 2026, month: 11, startDay: 30, duration: 1 };
const TUESDAY = { year: 2026, month: 12, startDay: 1, duration: 1 };

describe('Phân Ca — cơ cấu Kho thứ 2/thứ 5', () => {
  it('mặc định chọn 2 Nam theo thứ tự ưu tiên đã xếp', () => {
    expect(selectKhoMonThuCandidates([staff('n1', 'Nam'), staff('u1', 'Nu'), staff('n2', 'Nam')]).map(s => s.id))
      .toEqual(['n1', 'n2']);
  });

  it('cho phép 1 Nam + 1 Nữ', () => {
    expect(selectKhoMonThuCandidates([staff('n1', 'Nam'), staff('n2', 'Nam'), staff('u1', 'Nu')], '1Nam1Nu').map(s => s.id))
      .toEqual(['n1', 'u1']);
  });

  it('thiếu người đúng cơ cấu vẫn lấp đủ để ca Kho không trống', () => {
    expect(selectKhoMonThuCandidates([staff('n1', 'Nam'), staff('u1', 'Nu')], '2Nam').map(s => s.id)).toEqual(['n1', 'u1']);
    expect(selectKhoMonThuCandidates([staff('n1', 'Nam'), staff('n2', 'Nam')], '1Nam1Nu').map(s => s.id)).toEqual(['n1', 'n2']);
    expect(selectKhoMonThuCandidates([staff('n1', 'Nam')], '2Nam')).toHaveLength(1);
  });

  it('…và chỗ lệch cơ cấu được BÁO (không im lặng)', () => {
    const rules = { ...DEFAULT_RULES, kho: { '123': 2 } };
    const lech = [staff('n1', 'Nam', '123 (Kho)'), staff('u1', 'Nu', '123 (Kho)')];
    expect(findKhoCompositionIssues(lech, MONDAY, rules)).toEqual([{ dayIndex: 1, shiftCode: '123', nam: 1, nu: 1, expected: '2Nam' }]);
    expect(findKhoCompositionIssues(lech, MONDAY, { ...rules, khoMonThuComposition: '1Nam1Nu' })).toEqual([]);
    const dung = [staff('n1', 'Nam', '123 (Kho)'), staff('n2', 'Nam', '123 (Kho)')];
    expect(findKhoCompositionIssues(dung, MONDAY, rules)).toEqual([]);
    expect(findKhoCompositionIssues(dung, MONDAY, { ...rules, khoMonThuComposition: '1Nam1Nu' })).toHaveLength(1);
    // Không phải thứ 2/thứ 5 → không xét; chỉ "Chỉ Nam/Chỉ Nữ" → không xét.
    expect(findKhoCompositionIssues(lech, TUESDAY, rules)).toEqual([]);
    expect(findKhoCompositionIssues(lech, MONDAY, { ...rules, khoGender: 'Nam' })).toEqual([]);
    // Lịch chưa có Kho nào → không có gì để kiểm.
    expect(findKhoCompositionIssues([staff('n1', 'Nam', '123')], MONDAY, rules)).toEqual([]);
  });
});
