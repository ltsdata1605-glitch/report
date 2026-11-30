import type { DailyRequirements, ScheduleConfig, StaffMember } from '../types';

export const staffInDepartment = (staffList: StaffMember[], department: string): StaffMember[] =>
  department === 'all' ? staffList : staffList.filter(staff => staff.department === department);

export const countScheduledBySlot = (
  staffList: StaffMember[],
  config: ScheduleConfig,
  department: string,
): number[][] => {
  const staffForStats = staffInDepartment(staffList, department);
  return ['1', '2', '3', '4', '5', '6'].map(slot =>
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
  requirements: DailyRequirements,
  department: string,
) => {
  const counts = countScheduledBySlot(staffList, config, department);
  return ['1', '2', '3', '4', '5', '6'].flatMap((slot, rowIndex) => {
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
