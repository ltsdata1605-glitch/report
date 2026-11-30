import { describe, expect, it } from 'vitest';
import type { ScheduleConfig, StaffMember } from '../../features/phan-ca/types';
import { countScheduledBySlot, findCoverageIssues } from '../../features/phan-ca/utils/requirements';

const config: ScheduleConfig = { year: 2026, month: 11, startDay: 1, duration: 1 };
const staff = (id: string, department: string, shift: string): StaffMember => ({
  id,
  name: id,
  gender: 'Nam',
  department,
  stats: { gh: 0, kho: 0, tn: 0, offDays: 0, swapCount: 0 },
  schedule: [null, { shift, role: shift }],
  changeHistory: [],
});

describe('Phân Ca — thống kê theo phạm vi bộ phận', () => {
  it('chỉ đếm nhân viên thuộc bộ phận đang xem', () => {
    const list = [staff('a', 'A', '1'), staff('b', 'B', '1')];
    expect(countScheduledBySlot(list, config, 'A')[0]).toEqual([1]);
    expect(countScheduledBySlot(list, config, 'all')[0]).toEqual([2]);
  });

  it('báo thiếu theo cùng phạm vi thống kê', () => {
    const issues = findCoverageIssues([staff('a', 'A', '1'), staff('b', 'B', '2')], config, { '1': 2 }, 'A');
    expect(issues).toEqual([{ dayIndex: 1, slot: '1', required: 2, assigned: 1, shortfall: 1 }]);
  });

  it('không tính tăng ca cuối tuần vào số liệu nền', () => {
    const worker = staff('a', 'A', '1');
    worker.schedule[1] = { shift: '1', role: '1', addedWeekendShifts: '1' };
    expect(countScheduledBySlot([worker], config, 'A')[0]).toEqual([0]);
  });
});
