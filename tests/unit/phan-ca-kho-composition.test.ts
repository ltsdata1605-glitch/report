import { describe, expect, it } from 'vitest';
import type { StaffMember } from '../../features/phan-ca/types';
import { selectKhoMonThuCandidates } from '../../features/phan-ca/utils/khoComposition';

const staff = (id: string, gender: 'Nam' | 'Nu'): StaffMember => ({
  id,
  name: id,
  gender,
  department: 'BP All In One',
  stats: { gh: 0, kho: 0, tn: 0, offDays: 0, swapCount: 0 },
  schedule: [null],
  changeHistory: [],
});

describe('Phân Ca — cơ cấu Kho thứ 2/thứ 5', () => {
  it('mặc định chọn 2 Nam', () => {
    expect(selectKhoMonThuCandidates([staff('n1', 'Nam'), staff('u1', 'Nu'), staff('n2', 'Nam')]).map(s => s.id))
      .toEqual(['n1', 'n2']);
  });

  it('cho phép 1 Nam + 1 Nữ', () => {
    expect(selectKhoMonThuCandidates([staff('n1', 'Nam'), staff('u1', 'Nu')], '1Nam1Nu').map(s => s.id))
      .toEqual(['n1', 'u1']);
  });

  it('không coi thiếu cơ cấu là đạt', () => {
    expect(selectKhoMonThuCandidates([staff('n1', 'Nam')], '1Nam1Nu')).toEqual([]);
  });
});
