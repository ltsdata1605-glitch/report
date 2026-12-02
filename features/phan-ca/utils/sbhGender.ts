import type { SbhGenderBoost, SchedulingRules, StaffMember } from '../types';
import { HOURS_CONFIG } from '../constants';
import { calculateSpecialHours } from './scheduleUtils';
import { roleGenderRule, type SpecialRoleTag } from './rules';

/**
 * "Ưu tiên SBH: Nữ/Nam cao hơn X giờ" — đo kết quả và giới hạn có thể đạt (2026-12-01).
 *
 * SBH = giờ làm vai trò Giao hàng/Kho (+ Thu ngân khi bật "Tính TN vào SBH"), không tính giờ tăng ca T7-CN tự thêm. Có phần CHỈ
 * một giới làm được (GH "Chỉ Nam", Kho thứ 2/thứ 5 "2 Nam", TN "Chỉ Nữ"…), nên chênh Nữ − Nam bị chặn bởi cận lý thuyết:
 *   lớn nhất = (chỉ-Nữ + linh hoạt) / số Nữ − chỉ-Nam / số Nam   (đẩy hết phần linh hoạt cho Nữ)
 *   nhỏ nhất = chỉ-Nữ / số Nữ − (chỉ-Nam + linh hoạt) / số Nam
 * Đo trên ảnh chủ dự án: GH "234" + "2345" (2 ca/ngày, chỉ Nam) + Kho T2/T5 "2 Nam" → Nam ≥ 55,9h, Nữ ≤ 39,6h: "Nữ cao hơn 5h"
 * KHÔNG THỂ đạt dù xếp kiểu gì — giao diện phải nói điều đó thay vì im lặng.
 */

/** Nhân viên được cân SBH — cùng bộ lọc với autoRefineSchedule (loại Quản lý / Trưởng ca / Tiếp đón / Kế toán). */
export const isSbhBalancedStaff = (staff: Pick<StaffMember, 'department'>): boolean => {
  const dept = staff.department.toLowerCase();
  return !dept.includes('quản lý') && !dept.includes('trưởng ca') && !dept.includes('tiếp đón') && !dept.includes('kế toán');
};

/**
 * Có ít nhất 1 ngày đi làm (ô có mã ca, không phải OFF) — CÙNG tiêu chí với bộ cân bằng (utils/roleBalancer.ts). Người nghỉ cả
 * tháng không có giờ SBH nào để chia nên không tính vào trung bình Nam/Nữ (rà soát 02/12: tính vào thì "Nam = Nữ" báo "chưa đạt"
 * mãi dù lịch đã cân — vd 1 Nữ nghỉ cả tháng làm trung bình Nữ thấp đi 2,5h, bấm "Tạo lại lịch" vẫn y nguyên).
 */
export const hasWorkingDay = (staff: Pick<StaffMember, 'schedule'>): boolean =>
  staff.schedule.some(info => !!info?.shift && info.role !== 'OFF');

export interface SbhGenderSummary {
  nam: number;
  nu: number;
  avgNam: number;
  avgNu: number;
  /** Nữ − Nam (giờ SBH trung bình). Dương = Nữ cao hơn. */
  gap: number;
  /** Chênh giữa người cao nhất và thấp nhất TRONG từng giới. */
  rangeNam: number;
  rangeNu: number;
}

export const summarizeSbhByGender = (staff: StaffMember[], includeTn: boolean): SbhGenderSummary | null => {
  const nams = staff.filter(s => s.gender === 'Nam');
  const nus = staff.filter(s => s.gender === 'Nu');
  if (nams.length === 0 || nus.length === 0) return null;
  const avg = (group: StaffMember[]) => group.reduce((sum, s) => sum + calculateSpecialHours(s, includeTn), 0) / group.length;
  const avgNam = avg(nams);
  const avgNu = avg(nus);
  const range = (group: StaffMember[]) => {
    const hours = group.map(s => calculateSpecialHours(s, includeTn));
    return Math.max(...hours) - Math.min(...hours);
  };
  return { nam: nams.length, nu: nus.length, avgNam, avgNu, gap: avgNu - avgNam, rangeNam: range(nams), rangeNu: range(nus) };
};

/**
 * "Chênh SBH" trên thanh Mục tiêu: người cao nhất − thấp nhất TRONG CÙNG GIỚI (lấy giới chênh nhiều hơn) — đúng định nghĩa chủ dự án
 * ("chênh SBH giữa người cao nhất và thấp nhất trong cùng giới", mục tiêu ≤ 3h); chênh giữa hai giới hiện riêng ở ô Ưu tiên SBH.
 * Chỉ có một giới → chênh của cả nhóm.
 */
export const withinGenderSbhSpread = (staff: StaffMember[], includeTn: boolean): number => {
  const spread = (group: StaffMember[]) => {
    if (group.length < 2) return 0;
    const hours = group.map(s => calculateSpecialHours(s, includeTn));
    return Math.max(...hours) - Math.min(...hours);
  };
  return Math.max(spread(staff.filter(s => s.gender === 'Nam')), spread(staff.filter(s => s.gender === 'Nu')));
};

const codeHours = (code: string) => code.split('').reduce((sum, ch) => sum + (HOURS_CONFIG[ch] || 0), 0);

export interface SbhFixedPart {
  /** Vai trò + mô tả ngắn, vd "Giao hàng 234 + 2345 (2 ca/ngày)". */
  label: string;
  gender: 'Nam' | 'Nu';
  /** Tổng giờ cả kỳ và giờ chia đều mỗi người của giới đó. */
  hours: number;
  perPerson: number;
}

export interface SbhGenderBounds {
  maleOnlyHours: number;
  femaleOnlyHours: number;
  flexibleHours: number;
  /** Chênh Nữ − Nam lớn nhất / nhỏ nhất có thể (giờ trung bình). */
  maxGap: number;
  minGap: number;
  /** Các phần chỉ một giới làm được — để giải thích vì sao không đạt. */
  fixedParts: SbhFixedPart[];
  /** Giờ TN mỗi Nữ nếu bật "Tính TN vào SBH" (TN "Chỉ Nữ"/"Không yêu cầu") — gợi ý cách gỡ khi đang tắt. */
  tnHoursIfIncluded: number;
}

interface BoundsInput {
  rules: SchedulingRules;
  nam: number;
  nu: number;
  includeTn: boolean;
  year: number;
  month: number;
  startDay: number;
  duration: number;
}

const ROLE_LABEL: Record<SpecialRoleTag, string> = { GH: 'Giao hàng', Kho: 'Kho', TN: 'Thu ngân' };

/** Cận lý thuyết của chênh SBH Nữ − Nam theo quy tắc GH/Kho/TN và lịch tháng (bỏ qua nghỉ/bận và khoảng cách giữa các ca). */
export const estimateSbhGenderBounds = (input: BoundsInput): SbhGenderBounds | null => {
  const { rules, nam, nu, includeTn, year, month, startDay, duration } = input;
  if (nam <= 0 || nu <= 0 || duration <= 0) return null;
  const composition = rules.khoMonThuComposition ?? '2Nam';
  const parts = new Map<string, { label: string; gender: 'Nam' | 'Nu'; hours: number }>();
  const addPart = (key: string, label: string, gender: 'Nam' | 'Nu', hours: number) => {
    const part = parts.get(key) ?? { label, gender, hours: 0 };
    part.hours += hours;
    parts.set(key, part);
  };
  let maleOnly = 0;
  let femaleOnly = 0;
  let flexible = 0;
  let tnHours = 0;

  const roles: { tag: SpecialRoleTag; counts: Record<string, number> }[] = [
    { tag: 'GH', counts: rules.gh || {} },
    { tag: 'Kho', counts: rules.kho || {} },
    { tag: 'TN', counts: rules.tn || {} },
  ];
  for (let d = 1; d <= duration; d++) {
    const dayOfWeek = new Date(year, month - 1, startDay + d - 1).getDay();
    const isMonThu = dayOfWeek === 1 || dayOfWeek === 4;
    for (const { tag, counts } of roles) {
      const gender = roleGenderRule(rules, tag);
      const codes = Object.keys(counts).filter(code => (counts[code] || 0) > 0).sort();
      const perDay = codes.reduce((sum, code) => sum + counts[code], 0);
      const roleLabel = `${ROLE_LABEL[tag]} ${codes.join(' + ')}${perDay > 1 ? ` (${perDay} ca/ngày)` : ''}`;
      for (const code of codes) {
        const hours = counts[code] * codeHours(code);
        if (tag === 'TN') {
          if (gender !== 'Nam') tnHours += hours;
          if (!includeTn) continue;
        }
        if (gender === 'Nam') {
          maleOnly += hours;
          addPart(`${tag}-Nam`, `${roleLabel} chỉ Nam`, 'Nam', hours);
        } else if (gender === 'Nu') {
          femaleOnly += hours;
          addPart(`${tag}-Nu`, `${roleLabel} chỉ Nữ`, 'Nu', hours);
        } else if (tag === 'Kho' && isMonThu && counts[code] === 2) {
          // Cơ cấu Kho thứ 2/thứ 5 (scheduleService): mã Kho 2 người → "2 Nam" hoặc "1 Nam + 1 Nữ".
          const perPerson = codeHours(code);
          if (composition === '1Nam1Nu') {
            maleOnly += perPerson;
            femaleOnly += perPerson;
            addPart('Kho-T25-Nam', 'Kho thứ 2/thứ 5 “1 Nam + 1 Nữ” (phần Nam)', 'Nam', perPerson);
            addPart('Kho-T25-Nu', 'Kho thứ 2/thứ 5 “1 Nam + 1 Nữ” (phần Nữ)', 'Nu', perPerson);
          } else {
            maleOnly += hours;
            addPart('Kho-T25-Nam', 'Kho thứ 2/thứ 5 “2 Nam”', 'Nam', hours);
          }
        } else {
          flexible += hours;
        }
      }
    }
  }

  return {
    maleOnlyHours: maleOnly,
    femaleOnlyHours: femaleOnly,
    flexibleHours: flexible,
    maxGap: (femaleOnly + flexible) / nu - maleOnly / nam,
    minGap: femaleOnly / nu - (maleOnly + flexible) / nam,
    fixedParts: [...parts.values()].map(part => ({ ...part, perPerson: part.hours / (part.gender === 'Nam' ? nam : nu) })),
    tnHoursIfIncluded: includeTn ? 0 : tnHours / nu,
  };
};

/**
 * Chênh mục tiêu Nữ − Nam của "Ưu tiên SBH": Nữ +X → +X, Nam +X → −X, không ưu tiên giới nào → 0 (Nam = Nữ — chủ dự án chốt
 * 2026-12-01), "Đều từng người" → null (không đặt mục tiêu giữa hai giới).
 */
export const targetSbhGap = (boost: SbhGenderBoost | undefined): number | null => {
  if (boost?.gender && boost.hours > 0) return boost.gender === 'Nu' ? boost.hours : -boost.hours;
  return boost?.individual ? null : 0;
};

/** Sai số chấp nhận khi báo "đạt": một ca Kho đổi giới làm chênh trung bình đổi ≈ 0,9h (31 NV). */
export const SBH_GAP_TOLERANCE = 1.5;
