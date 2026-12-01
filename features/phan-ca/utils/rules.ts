import type { SchedulingRules } from '../types';
import { DEFAULT_RULES } from '../constants';

type ShiftCounts = SchedulingRules['gh'];

/**
 * Bảng "mã ca → số người" đã lưu được giữ NGUYÊN; chỉ dùng mặc định khi thiếu hẳn bảng (dữ liệu rất cũ / hỏng).
 * Bản 30/11 trộn `{ ...mặc định, ...đã lưu }` → mã ca quản lý đã XOÁ tự quay lại mỗi lần mở app (vd GH chỉ "234" thành
 * "234" + "2345" = 2 ca Giao hàng/ngày, TN chỉ "456" thành "123" + "456").
 */
const savedShiftCounts = (saved: unknown, fallback: ShiftCounts): ShiftCounts =>
  saved && typeof saved === 'object' && !Array.isArray(saved) ? { ...(saved as ShiftCounts) } : { ...fallback };

/** Normalize persisted rules so data saved before a field was introduced stays usable. */
export const normalizeSchedulingRules = (saved?: Partial<SchedulingRules> | null): SchedulingRules => ({
  ...DEFAULT_RULES,
  ...(saved ?? {}),
  gh: savedShiftCounts(saved?.gh, DEFAULT_RULES.gh),
  kho: savedShiftCounts(saved?.kho, DEFAULT_RULES.kho),
  tn: savedShiftCounts(saved?.tn, DEFAULT_RULES.tn),
  ghGender: saved?.ghGender ?? DEFAULT_RULES.ghGender,
  khoGender: saved?.khoGender ?? DEFAULT_RULES.khoGender,
  tnGender: saved?.tnGender ?? DEFAULT_RULES.tnGender,
  khoMonThuComposition: saved?.khoMonThuComposition ?? DEFAULT_RULES.khoMonThuComposition,
});

export const hasConflictingKhoComposition = (rules: SchedulingRules): boolean =>
  rules.khoGender === 'Nam' && rules.khoMonThuComposition === '1Nam1Nu';

export type SpecialRoleTag = 'GH' | 'Kho' | 'TN';
export type RoleGenderRules = Pick<SchedulingRules, 'ghGender' | 'khoGender' | 'tnGender'>;

/** Điều kiện giới tính của một vai trò ("Chỉ Nam" / "Chỉ Nữ" / "Không yêu cầu"); thiếu quy tắc → như mặc định. */
export const roleGenderRule = (rules: Partial<RoleGenderRules> | undefined, tag: SpecialRoleTag): 'Nam' | 'Nu' | 'All' => {
  if (tag === 'GH') return rules?.ghGender ?? DEFAULT_RULES.ghGender;
  if (tag === 'Kho') return rules?.khoGender ?? DEFAULT_RULES.khoGender;
  return rules?.tnGender ?? DEFAULT_RULES.tnGender;
};

/** Người giới tính `gender` có được nhận vai trò `tag` theo quy tắc không. */
export const genderAllowedForRole = (rules: Partial<RoleGenderRules> | undefined, tag: SpecialRoleTag, gender: 'Nam' | 'Nu'): boolean => {
  const rule = roleGenderRule(rules, tag);
  return rule === 'All' || rule === gender;
};
