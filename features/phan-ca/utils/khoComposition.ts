import type { StaffMember, MonThuKhoComposition, ScheduleConfig, SchedulingRules } from '../types';

/**
 * Chọn người cho 1 ca Kho thứ 2/thứ 5 (cần `requiredCount` người, thường 2) từ danh sách ĐÃ xếp theo độ ưu tiên công bằng.
 * Ưu tiên đúng cơ cấu ('2Nam' mặc định, hoặc '1Nam1Nu'); thiếu người đúng cơ cấu thì lấp nốt bằng người kế tiếp trong danh
 * sách để ca Kho không trống — chỗ lệch cơ cấu được báo bởi findKhoCompositionIssues (không bao giờ im lặng).
 */
export const selectKhoMonThuCandidates = (
  candidates: StaffMember[],
  composition: MonThuKhoComposition = '2Nam',
  requiredCount = 2,
): StaffMember[] => {
  const nam = candidates.filter(staff => staff.gender === 'Nam');
  const nu = candidates.filter(staff => staff.gender === 'Nu');
  const preferred = composition === '1Nam1Nu'
    ? [...nam.slice(0, 1), ...nu.slice(0, 1)]
    : nam.slice(0, 2);
  const chosen = preferred.slice(0, requiredCount);
  for (const staff of candidates) {
    if (chosen.length >= requiredCount) break;
    if (!chosen.includes(staff)) chosen.push(staff);
  }
  return chosen;
};

export interface KhoCompositionIssue {
  dayIndex: number;
  shiftCode: string;
  nam: number;
  nu: number;
  expected: MonThuKhoComposition;
}

const KHO_ROLE = /^(\d+) \(Kho\)$/;

/**
 * Kiểm cơ cấu Nam/Nữ của các ca Kho thứ 2 và thứ 5 trên LỊCH HIỆN TẠI (sau mọi bước tinh chỉnh và sửa tay). Chỉ xét mã Kho có
 * đúng 2 người theo quy tắc (giống khi xếp). '2Nam' cần 2 Nam; '1Nam1Nu' cần 1 Nam + 1 Nữ. Ca thiếu người cũng báo.
 */
export const findKhoCompositionIssues = (
  staffList: StaffMember[],
  config: Pick<ScheduleConfig, 'year' | 'month' | 'startDay' | 'duration'>,
  rules: Pick<SchedulingRules, 'kho' | 'khoGender' | 'khoMonThuComposition'>,
): KhoCompositionIssue[] => {
  if (rules.khoGender !== 'All') return [];
  const expected: MonThuKhoComposition = rules.khoMonThuComposition ?? '2Nam';
  const codes = Object.entries(rules.kho || {}).filter(([, count]) => count === 2).map(([code]) => code);
  if (codes.length === 0) return [];
  // Lịch chưa xếp Kho ngày nào (chưa tạo lịch / bộ phận không làm Kho) → không có gì để kiểm.
  const hasAnyKho = staffList.some(staff => staff.schedule.some(info => KHO_ROLE.test(info?.role ?? '')));
  if (!hasAnyKho) return [];
  const issues: KhoCompositionIssue[] = [];
  for (let d = 1; d <= config.duration; d++) {
    const dow = new Date(config.year, config.month - 1, config.startDay + d - 1).getDay();
    if (dow !== 1 && dow !== 4) continue;
    for (const code of codes) {
      let nam = 0, nu = 0;
      for (const staff of staffList) {
        const match = staff.schedule[d]?.role?.match(KHO_ROLE);
        if (!match || match[1] !== code) continue;
        if (staff.gender === 'Nam') nam++; else nu++;
      }
      const ok = expected === '2Nam' ? nam >= 2 : nam >= 1 && nu >= 1;
      if (!ok) issues.push({ dayIndex: d, shiftCode: code, nam, nu, expected });
    }
  }
  return issues;
};
