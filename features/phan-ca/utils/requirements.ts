import type { DailyRequirements, RequirementsByDepartment, ScheduleConfig, StaffMember } from '../types';

export const TIME_SLOTS = ['1', '2', '3', '4', '5', '6'] as const;

/**
 * Bộ phận mà trước 2026-12-01 bảng "Thống kê nhân sự theo ca" hiện cột Yêu cầu (DailyStatsTable cũ hard-code đúng 2 tên này).
 * Yêu cầu chung cũ (`dailyRequirements`) chỉ còn là giá trị mặc định cho các bộ phận này khi chưa có Yêu cầu riêng — giữ đúng
 * điều người dùng đã thấy, KHÔNG áp Yêu cầu bán hàng cho bộ phận Quản lý/Tiếp đón như bản 30/11.
 */
export const LEGACY_REQUIREMENT_DEPARTMENTS = ['BP All In One - ĐMX', 'BP All In One'];

export const hasAnyRequirement = (req: DailyRequirements | null | undefined): req is DailyRequirements =>
  !!req && TIME_SLOTS.some(slot => (req[slot] || 0) > 0);

/** Yêu cầu của MỘT bộ phận: riêng của bộ phận → (chỉ bộ phận All In One) bản chung cũ → null (bộ phận không có Yêu cầu). */
export const resolveDepartmentRequirement = (
  department: string,
  byDepartment: RequirementsByDepartment | null | undefined,
  legacy: DailyRequirements | null | undefined,
): DailyRequirements | null => {
  if (!department) return null;
  const own = byDepartment?.[department];
  if (own) return hasAnyRequirement(own) ? own : null;
  if (LEGACY_REQUIREMENT_DEPARTMENTS.includes(department) && hasAnyRequirement(legacy)) return legacy;
  return null;
};

/** '' (đang nạp / chưa chọn) hiểu như "mọi nhân viên" — cùng nghĩa với listForTable của PhanCaView. */
export const staffInDepartment = (staffList: StaffMember[], department: string): StaffMember[] =>
  !department || department === 'all' ? staffList : staffList.filter(staff => staff.department === department);

export const countScheduledBySlot = (
  staffList: StaffMember[],
  config: ScheduleConfig,
  department: string,
): number[][] => {
  const staffForStats = staffInDepartment(staffList, department);
  return TIME_SLOTS.map(slot =>
    Array.from({ length: config.duration }, (_, index) => {
      const day = index + 1;
      return staffForStats.filter(staff => {
        const schedule = staff.schedule[day];
        if (!schedule?.shift || schedule.shift === 'OFF') return false;
        if (schedule.addedWeekendShifts?.includes(slot)) return false;
        return schedule.shift.includes(slot);
      }).length;
    }),
  );
};

export const findCoverageIssues = (
  staffList: StaffMember[],
  config: ScheduleConfig,
  requirements: DailyRequirements | null | undefined,
  department: string,
) => {
  if (!hasAnyRequirement(requirements)) return [];
  const counts = countScheduledBySlot(staffList, config, department);
  return TIME_SLOTS.flatMap((slot, rowIndex) => {
    const required = requirements[slot] || 0;
    if (required <= 0) return [];
    return counts[rowIndex].flatMap((assigned, dayIndex) => assigned < required ? [{
      dayIndex: dayIndex + 1,
      slot,
      required,
      assigned,
      shortfall: required - assigned,
    }] : []);
  });
};

export interface CoverageSummary {
  /** Số ô (ngày × khung) thiếu / dư so với Yêu cầu. */
  cellsUnder: number;
  cellsOver: number;
  /** Tổng người·khung thiếu / dư cả kỳ. */
  personSlotsUnder: number;
  personSlotsOver: number;
  /** Người·khung dư trung bình mỗi ngày (để nói "dư ~X người mỗi khung mỗi ngày"). */
  overPerDay: number;
  /** Trung bình đã xếp mỗi khung (1..6). */
  avgScheduled: number[];
}

export const summarizeCoverage = (
  staffList: StaffMember[],
  config: ScheduleConfig,
  requirements: DailyRequirements | null | undefined,
  department: string,
): CoverageSummary | null => {
  if (!hasAnyRequirement(requirements) || config.duration <= 0) return null;
  const counts = countScheduledBySlot(staffList, config, department);
  let cellsUnder = 0, cellsOver = 0, personSlotsUnder = 0, personSlotsOver = 0;
  TIME_SLOTS.forEach((slot, row) => {
    const required = requirements[slot] || 0;
    if (required <= 0) return;
    for (const assigned of counts[row]) {
      if (assigned < required) { cellsUnder++; personSlotsUnder += required - assigned; }
      else if (assigned > required) { cellsOver++; personSlotsOver += assigned - required; }
    }
  });
  return {
    cellsUnder, cellsOver, personSlotsUnder, personSlotsOver,
    overPerDay: personSlotsOver / config.duration,
    avgScheduled: counts.map(row => row.reduce((a, b) => a + b, 0) / Math.max(1, row.length)),
  };
};

/**
 * Số người TRUNG BÌNH mỗi khung mà MẪU CA XOAY cấp khi cả bộ phận đi làm: (số mục có khung đó / độ dài mẫu) × số NV.
 * Cùng công thức với "Xem trước số lượng" của EditPatternModal — dùng để nói rõ khi nguyên nhân dư/thiếu là chính mẫu ca.
 */
export const patternSupplyPerSlot = (pattern: string[], staffCount: number): number[] => {
  const codes = pattern.map(code => code.replace(/[^1-6]/g, '')).filter(Boolean);
  if (codes.length === 0 || staffCount <= 0) return TIME_SLOTS.map(() => 0);
  return TIME_SLOTS.map(slot => (codes.filter(code => code.includes(slot)).length / codes.length) * staffCount);
};
