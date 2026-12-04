import type { SchedulingRules } from '../types';
import { HOURS_CONFIG } from '../constants';
import { roleGenderRule, type SpecialRoleTag } from './rules';

/**
 * Mục tiêu số ngày Kho / Thu ngân / Giao hàng cho TỪNG GIỚI (2026-12-04, chủ dự án: "KHI PHÂN CA LUÔN DỰA VÀO MỤC TIÊU").
 *
 * Trước đây thanh Mục tiêu chia đều cho MỌI người, không theo quy tắc giới: TN "Chỉ Nữ" (31 ca / 16 Nữ ≈ 2) mà ghi "~1"; "Nữ cao hơn
 * 5h" cần Nữ làm Kho 5–6 ngày, Nam 2–3 (Nam đã có ~18,6h Giao hàng) mà ghi "KHO ~4" → lịch đúng mục tiêu SBH lại trông như sai.
 * Đây là đúng mô hình bộ cân bằng (utils/roleBalancer.ts) nhắm tới:
 *  - vai trò chỉ một giới làm → tổng ca / số người giới đó;
 *  - vai trò "Không yêu cầu" CÓ tính SBH → phần cố định (cơ cấu Kho T2/T5) + phần linh hoạt chia sao cho trung bình Nữ − Nam = mức
 *    "Ưu tiên SBH" (Nam = Nữ / Đều từng người → 0), kẹp trong khả năng;
 *  - vai trò "Không yêu cầu" KHÔNG tính SBH (TN khi tắt "Tính TN vào SBH") → chia đều mọi người.
 */

export interface DayTarget {
  avg: number;
  /** Số ngày nguyên quanh trung bình (sàn – trần): bộ cân giữ số ngày trong cùng giới lệch tối đa 1. */
  lo: number;
  hi: number;
}

export interface RoleDayTarget {
  Nam?: DayTarget;
  Nu?: DayTarget;
  /** Chia đều không phân giới (vai trò không ảnh hưởng SBH). */
  all?: DayTarget;
}

export type RoleDayTargets = Record<SpecialRoleTag, RoleDayTarget>;

export interface RoleTargetInput {
  rules: SchedulingRules;
  nam: number;
  nu: number;
  includeTn: boolean;
  year: number;
  month: number;
  startDay: number;
  duration: number;
  /** Nữ − Nam mục tiêu (giờ); null = "Đều từng người" (coi như 0: mọi người gần nhau nhất). */
  targetGap: number | null;
}

const codeHours = (code: string) => code.split('').reduce((sum, ch) => sum + (HOURS_CONFIG[ch] || 0), 0);
const EPS = 1e-9;
const dayTarget = (avg: number): DayTarget => ({ avg, lo: Math.floor(avg + EPS), hi: Math.ceil(avg - EPS) });

interface RolePart {
  tag: SpecialRoleTag;
  gender: 'Nam' | 'Nu' | 'All';
  inSbh: boolean;
  shifts: number;
  hours: number;
  /** Ca bắt buộc của từng giới trong vai trò "Không yêu cầu" (cơ cấu Kho T2/T5). */
  fixedNam: number;
  fixedNu: number;
  fixedNamHours: number;
  fixedNuHours: number;
}

export const computeRoleDayTargets = (input: RoleTargetInput): RoleDayTargets | null => {
  const { rules, nam, nu, includeTn, year, month, startDay, duration } = input;
  if (nam < 0 || nu < 0 || nam + nu === 0 || duration <= 0) return null;
  let monThu = 0;
  for (let d = 1; d <= duration; d++) {
    const dow = new Date(year, month - 1, startDay + d - 1).getDay();
    if (dow === 1 || dow === 4) monThu++;
  }
  const composition = rules.khoMonThuComposition ?? '2Nam';
  const parts: RolePart[] = (['GH', 'Kho', 'TN'] as SpecialRoleTag[]).map(tag => {
    const table = (tag === 'GH' ? rules.gh : tag === 'Kho' ? rules.kho : rules.tn) || {};
    const gender = roleGenderRule(rules, tag);
    const part: RolePart = { tag, gender, inSbh: tag !== 'TN' || includeTn, shifts: 0, hours: 0, fixedNam: 0, fixedNu: 0, fixedNamHours: 0, fixedNuHours: 0 };
    for (const [code, count] of Object.entries(table)) {
      if (!(count > 0)) continue;
      const h = codeHours(code);
      part.shifts += count * duration;
      part.hours += count * duration * h;
      if (gender === 'All' && tag === 'Kho' && count === 2) {
        // Cơ cấu Kho thứ 2/thứ 5 (giống scheduleService / estimateSbhGenderBounds): mã Kho 2 người.
        const namShifts = composition === '1Nam1Nu' ? monThu : 2 * monThu;
        const nuShifts = composition === '1Nam1Nu' ? monThu : 0;
        part.fixedNam += namShifts; part.fixedNamHours += namShifts * h;
        part.fixedNu += nuShifts; part.fixedNuHours += nuShifts * h;
      }
    }
    return part;
  });

  // Phần SBH cố định theo giới và phần linh hoạt (vai trò "Không yêu cầu" có tính SBH, trừ phần cơ cấu T2/T5).
  let maleOnly = 0, femaleOnly = 0, flexible = 0;
  for (const p of parts) {
    if (!p.inSbh) continue;
    if (p.gender === 'Nam') maleOnly += p.hours;
    else if (p.gender === 'Nu') femaleOnly += p.hours;
    else { maleOnly += p.fixedNamHours; femaleOnly += p.fixedNuHours; flexible += p.hours - p.fixedNamHours - p.fixedNuHours; }
  }
  // Phần linh hoạt Nữ nhận (giờ) để (Nữ cố định + xF)/nu − (Nam cố định + X − xF)/nam = T; kẹp [0, X].
  let shareNu = 0;
  if (nu === 0) shareNu = 0;
  else if (nam === 0) shareNu = 1;
  else if (flexible > 0) {
    const t = input.targetGap ?? 0;
    const xF = (t - femaleOnly / nu + (maleOnly + flexible) / nam) / (1 / nu + 1 / nam);
    shareNu = Math.min(1, Math.max(0, xF / flexible));
  }

  const result = {} as RoleDayTargets;
  for (const p of parts) {
    const target: RoleDayTarget = {};
    if (p.shifts > 0) {
      if (p.gender === 'Nam') { if (nam > 0) target.Nam = dayTarget(p.shifts / nam); }
      else if (p.gender === 'Nu') { if (nu > 0) target.Nu = dayTarget(p.shifts / nu); }
      else if (!p.inSbh) target.all = dayTarget(p.shifts / (nam + nu));
      else {
        const flexShifts = p.shifts - p.fixedNam - p.fixedNu;
        if (nam > 0) target.Nam = dayTarget((p.fixedNam + (1 - shareNu) * flexShifts) / nam);
        if (nu > 0) target.Nu = dayTarget((p.fixedNu + shareNu * flexShifts) / nu);
      }
    }
    result[p.tag] = target;
  }
  return result;
};

/** "~2–3" / "~4" — dùng chung cho thanh Mục tiêu. */
export const formatDayTarget = (t: DayTarget) => (t.lo === t.hi ? `~${t.lo}` : `~${t.lo}–${t.hi}`);

/** Mục tiêu (số ngày tối thiểu) của MỘT người cho vai trò — undefined = giới đó không làm vai trò này (không tô đỏ). */
export const minDaysFor = (target: RoleDayTarget | undefined, gender: 'Nam' | 'Nu'): number | undefined => {
  if (!target) return undefined;
  return (target.all ?? target[gender])?.lo;
};
