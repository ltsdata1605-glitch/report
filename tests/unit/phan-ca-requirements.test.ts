import { describe, expect, it } from 'vitest';
import type { ScheduleConfig, StaffMember } from '../../features/phan-ca/types';
import {
  countScheduledBySlot, findCoverageIssues, resolveDepartmentRequirement, summarizeCoverage, patternSupplyPerSlot,
} from '../../features/phan-ca/utils/requirements';
import { createFullSchedule } from '../../features/phan-ca/services/scheduleService';
import { DEFAULT_RULES } from '../../features/phan-ca/constants';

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
const REQ = { '1': 8, '2': 13, '3': 12, '4': 12, '5': 17, '6': 8 };

describe('Phân Ca — thống kê theo phạm vi bộ phận', () => {
  it('chỉ đếm nhân viên thuộc bộ phận đang xem', () => {
    const list = [staff('a', 'A', '1'), staff('b', 'B', '1')];
    expect(countScheduledBySlot(list, config, 'A')[0]).toEqual([1]);
    expect(countScheduledBySlot(list, config, 'all')[0]).toEqual([2]);
    expect(countScheduledBySlot(list, config, '')[0]).toEqual([2]); // '' = đang nạp → như listForTable: mọi người
  });

  it('báo thiếu theo cùng phạm vi thống kê', () => {
    const issues = findCoverageIssues([staff('a', 'A', '1'), staff('b', 'B', '2')], config, { '1': 2 }, 'A');
    expect(issues).toEqual([{ dayIndex: 1, slot: '1', required: 2, assigned: 1, shortfall: 1 }]);
    expect(findCoverageIssues([staff('a', 'A', '1')], config, null, 'A')).toEqual([]);
  });

  it('không tính tăng ca cuối tuần vào số liệu nền', () => {
    const worker = staff('a', 'A', '1');
    worker.schedule[1] = { shift: '1', role: '1', addedWeekendShifts: '1' };
    expect(countScheduledBySlot([worker], config, 'A')[0]).toEqual([0]);
  });

  it('tóm tắt dư/thiếu: đếm ô và người·khung', () => {
    const list = [staff('a', 'A', '123'), staff('b', 'A', '123'), staff('c', 'A', '456')];
    const sum = summarizeCoverage(list, config, { '1': 1, '4': 2 }, 'A')!;
    expect(sum).toMatchObject({ cellsUnder: 1, personSlotsUnder: 1, cellsOver: 1, personSlotsOver: 1 });
    expect(summarizeCoverage(list, config, { '1': 0 }, 'A')).toBeNull();
  });

  it('mẫu ca tự cấp bao nhiêu người mỗi khung — đúng công thức "Xem trước số lượng"', () => {
    // Mẫu dựng lại từ ảnh chủ dự án (15 mục, 31 NV): 10/19/14/14/19/10 so với Yêu cầu 8/13/12/12/17/8 → nguyên nhân DƯ.
    const p = ['123', '456', '2345', '12', '56', '23', '45', '12', '56', '2345', '123', '456', '2345', '123', '456'];
    expect(patternSupplyPerSlot(p, 31).map(Math.round)).toEqual([10, 19, 14, 14, 19, 10]);
  });
});

describe('Phân Ca — Yêu cầu theo TỪNG bộ phận', () => {
  it('bộ phận có Yêu cầu riêng dùng của mình; All In One chưa có thì dùng bản chung cũ; bộ phận khác không có Yêu cầu', () => {
    const byDept = { 'BP Kho': { '1': 1, '2': 1, '3': 1, '4': 0, '5': 0, '6': 0 } };
    expect(resolveDepartmentRequirement('BP Kho', byDept, REQ)).toEqual(byDept['BP Kho']);
    expect(resolveDepartmentRequirement('BP All In One - ĐMX', byDept, REQ)).toEqual(REQ);
    expect(resolveDepartmentRequirement('BP Quản lý/Trưởng Ca', byDept, REQ)).toBeNull();
    // Người dùng xoá hết Yêu cầu riêng (toàn 0) → KHÔNG quay về bản chung.
    expect(resolveDepartmentRequirement('BP All In One', { 'BP All In One': { '1': 0 } }, REQ)).toBeNull();
  });

  it('Yêu cầu khác nhau làm thay đổi ca nền khi sinh lịch (bù thiếu)', () => {
    const staffData = [{ name: 'A', department: 'BP All In One' }, { name: 'B', department: 'BP All In One' }];
    const base = {
      config, nams: staffData, nus: [], rules: { ...DEFAULT_RULES, gh: {}, kho: {}, tn: {} },
      departmentPatterns: { 'BP All In One': ['1', '456'] }, busySchedule: {}, previousMonthStats: {},
    };
    const low = createFullSchedule({ ...base, requirementForDepartment: () => ({ '1': 0 }) }).staffList;
    const high = createFullSchedule({ ...base, requirementForDepartment: () => ({ '1': 2 }) }).staffList;
    expect(countScheduledBySlot(low, config, 'all')[0][0]).toBe(1);
    expect(countScheduledBySlot(high, config, 'all')[0][0]).toBe(2);
  });

  it('bù thiếu không tạo thiếu ở khung khác', () => {
    const staffData = [{ name: 'A', department: 'D' }, { name: 'B', department: 'D' }];
    const out = createFullSchedule({
      config, nams: staffData, nus: [], rules: { ...DEFAULT_RULES, gh: {}, kho: {}, tn: {} },
      departmentPatterns: { D: ['123', '456'] }, busySchedule: {}, previousMonthStats: {},
      // Cần 2 người khung 1 nhưng cũng cần 1 người khung 4: đổi người "456" sang "123" sẽ làm khung 4 thiếu → không được đổi.
      requirementForDepartment: () => ({ '1': 2, '4': 1 }),
    }).staffList;
    const counts = countScheduledBySlot(out, config, 'D');
    expect(counts[3][0]).toBe(1);
  });

  it('bộ phận Quản lý không bị bù theo Yêu cầu bán hàng', () => {
    const staffData = [{ name: 'QL1', department: 'BP Quản lý/Trưởng Ca' }, { name: 'QL2', department: 'BP Quản lý/Trưởng Ca' }];
    const out = createFullSchedule({
      config, nams: staffData, nus: [], rules: DEFAULT_RULES,
      departmentPatterns: { 'BP Quản lý/Trưởng Ca': ['456', '456'] }, busySchedule: {}, previousMonthStats: {},
      requirementForDepartment: dept => resolveDepartmentRequirement(dept, {}, REQ),
    }).staffList;
    expect(out.every(s => s.schedule[1]?.shift === '456')).toBe(true);
  });
});
