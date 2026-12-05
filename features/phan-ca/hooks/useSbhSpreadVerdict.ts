import { useEffect, useMemo, useState } from 'react';
import type { SbhGenderBoost, ScheduleConfig, SchedulingRules, StaffMember } from '../types';
import { hasWorkingDay, isSbhBalancedStaff, SBH_GAP_TOLERANCE, targetSbhGap } from '../utils/sbhGender';
import { feasibleSbhGaps, nearestGapIntervals, type GapInterval, type SpreadBoundInput } from '../utils/sbhSpreadBound';

/** Mục tiêu chênh SBH trong cùng giới (ô "Chênh SBH ≤ 3h"). */
export const SBH_SPREAD_TARGET = 3;

export interface SbhSpreadVerdict {
  /** "≤ 3h" KHÔNG THỂ đạt với ưu tiên đang chọn — chứng minh theo số ca (utils/sbhSpreadBound.ts). */
  impossible: true;
  /** Khoảng Nữ − Nam gần mục tiêu nhất mà ≤ 3h còn có thể (gợi ý); null = đang tính. */
  nearest: { below?: GapInterval; above?: GapInterval } | null;
  /**
   * ≤ 3h không thể ở BẤT KỲ mức ưu tiên nào (số người + quy tắc ca, vd 40 Nam chia 31 ca GH 9h) — đổi ô Ưu tiên SBH cũng vô ích, nên
   * giao diện không được mời đổi. false khi còn mức nào đó được hoặc chưa tính xong.
   */
  anyPriority: boolean;
}

interface Params {
  staffList: StaffMember[];
  rules: SchedulingRules;
  includeTn: boolean;
  config: Pick<ScheduleConfig, 'year' | 'month' | 'startDay' | 'duration'>;
  boost: SbhGenderBoost;
  /** Chênh trong giới của lịch đang xem (ô "Chênh SBH"; cùng phạm vi: mọi NV cân SBH có ngày làm). */
  spread: number | undefined;
}

/**
 * Ô "Chênh SBH" đỏ vì lịch xếp chưa khéo, hay vì mục tiêu ≤ 3h KHÔNG THỂ đạt cùng "Ưu tiên SBH" đang chọn? (2026-12-04, chủ dự án
 * "LUÔN DỰA VÀO MỤC TIÊU": T12/2026 Nữ +5h → ≤ 3h chỉ có thể khi Nam hơn Nữ 3,8–5,5h.) Chỉ kết luận khi người giữ vai trò đều thuộc
 * nhóm cân SBH (ngoài nhóm mà giữ vai trò thì tổng ca của nhóm không còn đúng quy tắc).
 */
export const useSbhSpreadVerdict = ({ staffList, rules, includeTn, config, boost, spread }: Params): SbhSpreadVerdict | null => {
  const over = spread !== undefined && spread > SBH_SPREAD_TARGET + 1e-9;
  const { year, month, startDay, duration } = config;
  // Khoá theo SỐ người (không theo từng ô) → sửa tay một ô không phải tính lại. Chỉ kết luận khi mô hình khớp ĐÚNG lịch: mọi ô vai trò
  // tính SBH thuộc nhóm cân SBH, và số ca từng (vai trò, mã ca gốc) = quy tắc × số ngày. Lệch (siêu thị nhiều bộ phận cùng xếp vai trò
  // → gấp đôi số ca; sửa tay thêm/bớt/đổi mã vai trò) → không kết luận, tránh báo "không thể" sai.
  const countsKey = useMemo(() => {
    if (!over) return null;
    const tags = includeTn ? ['GH', 'Kho', 'TN'] : ['GH', 'Kho'];
    const tables: Record<string, Record<string, number> | undefined> = { GH: rules.gh, Kho: rules.kho, TN: rules.tn };
    const actual = new Map<string, number>();
    let nam = 0;
    let nu = 0;
    for (const s of staffList) {
      const balanced = isSbhBalancedStaff(s) && hasWorkingDay(s);
      for (let d = 1; d <= duration; d++) {
        const cell = s.schedule[d];
        const tag = /\((GH|Kho|TN)\)/.exec(cell?.role ?? '')?.[1];
        if (!cell || !tag || !tags.includes(tag)) continue;
        if (!balanced) return null;
        const added = cell.addedWeekendShifts ?? '';
        const code = cell.role.split(' ')[0].split('').filter(ch => !added.includes(ch)).join('');
        actual.set(`${tag} ${code}`, (actual.get(`${tag} ${code}`) ?? 0) + 1);
      }
      if (!balanced) continue;
      if (s.gender === 'Nam') nam++;
      else nu++;
    }
    const expected = new Map<string, number>();
    for (const tag of tags) for (const [code, n] of Object.entries(tables[tag] || {})) if (n > 0) expected.set(`${tag} ${code}`, n * duration);
    if (expected.size !== actual.size) return null;
    for (const [key, n] of expected) if (actual.get(key) !== n) return null;
    return `${nam}/${nu}`;
  }, [over, staffList, includeTn, rules, duration]);
  const input = useMemo((): SpreadBoundInput | null => {
    if (!countsKey) return null;
    const [nam, nu] = countsKey.split('/').map(Number);
    return { rules, nam, nu, includeTn, year, month, startDay, duration };
  }, [countsKey, rules, includeTn, year, month, startDay, duration]);
  const target = targetSbhGap(boost);
  // Có mục tiêu giữa hai giới: chỉ xét dải ±1,5h quanh mục tiêu (~1 ms) → tính ngay.
  const impossibleForTarget = useMemo(() => {
    if (!input || target === null) return false;
    const inBand = feasibleSbhGaps(input, SBH_SPREAD_TARGET, [target - SBH_GAP_TOLERANCE, target + SBH_GAP_TOLERANCE]);
    return inBand !== null && inBand.length === 0;
  }, [input, target]);
  // Toàn bộ các mức (gợi ý "≤ 3h chỉ có thể khi …"; kết luận cho "Đều từng người") chậm hơn (~0,1 s) → tính sau khi vẽ xong.
  const [full, setFull] = useState<{ input: SpreadBoundInput; gaps: number[] | null } | null>(null);
  const needFull = !!input && (impossibleForTarget || target === null);
  useEffect(() => {
    if (!needFull || !input) return;
    const id = window.setTimeout(() => setFull({ input, gaps: feasibleSbhGaps(input, SBH_SPREAD_TARGET) }), 0);
    return () => window.clearTimeout(id);
  }, [needFull, input]);
  const gaps = full && full.input === input ? full.gaps : undefined;

  // Giữ nguyên đối tượng giữa các lần vẽ (thanh Mục tiêu là React.memo).
  return useMemo((): SbhSpreadVerdict | null => {
    if (!input) return null;
    const anyPriority = !!gaps && gaps.length === 0;
    if (target !== null) {
      if (!impossibleForTarget) return null;
      return { impossible: true, nearest: gaps ? nearestGapIntervals(gaps, target) : null, anyPriority };
    }
    // "Đều từng người": không có mục tiêu giữa hai giới → chỉ "không thể" khi KHÔNG mức chênh nào cho phép ≤ 3h.
    return anyPriority ? { impossible: true, nearest: {}, anyPriority } : null;
  }, [input, target, impossibleForTarget, gaps]);
};
