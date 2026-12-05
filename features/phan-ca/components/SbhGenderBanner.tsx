import React from 'react';
import { Banner } from '../../../components/shared/ui/Banner';
import type { SchedulingRules, SbhGenderBoost } from '../types';
import { HOURS_CONFIG } from '../constants';
import { SBH_GAP_TOLERANCE, type SbhGenderBounds, type SbhGenderSummary } from '../utils/sbhGender';
import type { GapInterval } from '../utils/sbhSpreadBound';
import type { SbhSpreadVerdict } from '../hooks/useSbhSpreadVerdict';

export interface SbhGenderStatus {
  /** Chênh Nữ − Nam mục tiêu; null = "Đều từng người" (không đặt mục tiêu giữa hai giới). */
  target: number | null;
  summary: SbhGenderSummary;
  bounds: SbhGenderBounds | null;
  reached: boolean | null;
}

interface Props {
  status: SbhGenderStatus | null;
  boost: SbhGenderBoost;
  includeTn: boolean;
  rules: SchedulingRules;
  onEditRule: (ruleKey: 'kho' | 'tn' | 'gh') => void;
  onRegenerate: () => void;
  onBoostChange: (boost: SbhGenderBoost) => void;
  /** "≤ 3h" không thể với ưu tiên đang chọn (chứng minh theo số ca — hooks/useSbhSpreadVerdict.ts). */
  spreadVerdict?: SbhSpreadVerdict | null;
}

/** Mục tiêu chênh SBH trong cùng giới (giống ô "Chênh SBH ≤ 3h"). */
const SPREAD_TARGET = 3;

const fmt = (v: number) => (Math.round(v * 10) / 10).toLocaleString('vi-VN');
/** Chênh Nữ − Nam đọc thành câu: +5,2 → "Nữ cao hơn Nam 5,2h"; −16,3 → "Nam cao hơn Nữ 16,3h". */
export const describeSbhGap = (gap: number) =>
  Math.abs(gap) < 0.05 ? 'Nam và Nữ bằng nhau' : gap > 0 ? `Nữ cao hơn Nam ${fmt(gap)}h` : `Nam cao hơn Nữ ${fmt(-gap)}h`;
/**
 * Giới hạn có thể đạt, nói đúng chiều: cần thêm SBH cho Nữ → `best` là mức Nữ − Nam CAO NHẤT có thể; cần thêm cho Nam → THẤP NHẤT.
 * (Rà soát 02/12: bản trước luôn nói "tối đa …" nên có lúc tự mâu thuẫn, vd "có thể đạt (tối đa Nam cao hơn Nữ 6h)" khi Nam ít nhất
 * phải cao hơn 6h.)
 */
export const describeSbhBound = (best: number, wantNu: boolean) => {
  if (Math.abs(best) < 0.05) return 'Nam và Nữ bằng nhau';
  if (wantNu) return best > 0 ? `Nữ cao hơn Nam tối đa ${fmt(best)}h` : `Nam vẫn cao hơn Nữ ít nhất ${fmt(-best)}h`;
  return best < 0 ? `Nam cao hơn Nữ tối đa ${fmt(-best)}h` : `Nữ vẫn cao hơn Nam ít nhất ${fmt(best)}h`;
};
const codeHours = (code: string) => code.split('').reduce((sum, ch) => sum + (HOURS_CONFIG[ch] || 0), 0);
/** "Kho 6,5–7h, Giao hàng 9h…" lấy từ CHÍNH quy tắc đang dùng (không viết cứng — cửa hàng sửa mã ca thì số giờ khác). */
export const describeRoleHours = (rules: SchedulingRules, includeTn: boolean): string => {
  const range = (table: Record<string, number> | undefined) => {
    const hours = Object.entries(table || {}).filter(([, n]) => (n || 0) > 0).map(([code]) => codeHours(code));
    if (hours.length === 0) return null;
    const lo = Math.min(...hours), hi = Math.max(...hours);
    return lo === hi ? `${fmt(lo)}h` : `${fmt(lo)}–${fmt(hi)}h`;
  };
  const parts: [string, string | null][] = [['Kho', range(rules.kho)], ['Giao hàng', range(rules.gh)], ...(includeTn ? [['Thu ngân', range(rules.tn)] as [string, string | null]] : [])];
  return parts.filter(([, r]) => r).map(([name, r]) => `${name} ${r}`).join(', ');
};
/** Tên ưu tiên đang chọn, như trên ô chọn. */
export const describeSbhBoost = (boost: SbhGenderBoost) =>
  boost.gender ? `${boost.gender === 'Nu' ? 'Nữ' : 'Nam'} cao hơn ${fmt(boost.hours)}h` : boost.individual ? 'Đều từng người' : 'Nam = Nữ';
/** Tên ngắn cho ô "Chênh SBH" (chỗ hẹp): "Nữ +5h", "Nam = Nữ", "Đều từng người". */
export const describeSbhBoostShort = (boost: SbhGenderBoost) =>
  boost.gender ? `${boost.gender === 'Nu' ? 'Nữ' : 'Nam'} +${fmt(boost.hours)}h` : boost.individual ? 'Đều từng người' : 'Nam = Nữ';
/** Một khoảng Nữ − Nam thành câu: [−5,49; −3,81] → "Nam cao hơn Nữ 3,8–5,5h". */
export const describeGapInterval = ({ lo, hi }: GapInterval) => {
  const span = (a: number, b: number) => (Math.abs(a - b) < 0.05 ? `${fmt(a)}h` : `${fmt(a)}–${fmt(b)}h`);
  if (hi < 0) return `Nam cao hơn Nữ ${span(-hi, -lo)}`;
  if (lo > 0) return `Nữ cao hơn Nam ${span(lo, hi)}`;
  return `chênh Nữ − Nam từ ${fmt(lo)}h đến ${fmt(hi)}h`;
};
/** Vế "≤ 3h chỉ có thể khi …" từ khoảng gần mục tiêu nhất mỗi phía; '' khi đang tính / không có khoảng nào. */
export const describeSpreadOptions = (nearest: SbhSpreadVerdict['nearest'] | undefined) =>
  nearest ? [nearest.below, nearest.above].filter((iv): iv is GapInterval => !!iv).map(describeGapInterval).join(' hoặc ') : '';

/**
 * Dải báo "Ưu tiên SBH" (2026-12-01) — dưới bảng thống kê, cạnh dải đối chiếu Yêu cầu.
 *  • Chưa đạt mục tiêu giữa hai giới mà KHÔNG THỂ đạt (cận lý thuyết) → nói phần nào chỉ một giới làm được + cách gỡ cụ thể.
 *  • Chưa đạt mà có thể đạt (vd vừa bật "Tính TN vào SBH" — ô này không tự xếp lại lịch, hoặc đã sửa tay) → mời tạo lại lịch.
 *  • Đạt mục tiêu giữa hai giới nhưng TRONG cùng giới còn chênh > 3h → giải thích (giờ SBH là nguyên ca) + nút "Đều từng người".
 */
const SbhGenderBanner: React.FC<Props> = ({ status, boost, includeTn, rules, onEditRule, onRegenerate, onBoostChange, spreadVerdict }) => {
  if (!status || status.target === null) return null;
  const { target, summary, bounds } = status;
  const boostLabel = describeSbhBoost(boost);

  if (status.reached) {
    const spread = Math.max(summary.rangeNam, summary.rangeNu);
    if (spread <= SPREAD_TARGET + 0.05) return null;
    const worse = summary.rangeNam >= summary.rangeNu ? 'Nam' : 'Nữ';
    const namBangNu = !boost.gender;
    if (spreadVerdict?.impossible) {
      // Đã CHỨNG MINH không thể (2026-12-04) — nói thẳng, kèm mức chênh hai giới mà ≤ 3h còn có thể.
      const options = describeSpreadOptions(spreadVerdict.nearest);
      const anyPriority = spreadVerdict.anyPriority;
      return (
        <Banner
          tone="info"
          title={anyPriority
            ? `Đã đạt “${boostLabel}” — chênh trong giới ${fmt(spread)}h: KHÔNG THỂ ≤ ${SPREAD_TARGET}h với số người và quy tắc ca hiện tại`
            : `Đã đạt “${boostLabel}” — chênh trong giới ${fmt(spread)}h: KHÔNG THỂ ≤ ${SPREAD_TARGET}h cùng ưu tiên này`}
          className="mt-3"
          maxLines={3}
          // Không thể ở mọi mức ưu tiên → đổi ô Ưu tiên SBH vô ích, không mời.
          action={namBangNu && !anyPriority ? { label: 'Chọn “Đều từng người”', onClick: () => onBoostChange({ gender: null, hours: boost.hours || 5, individual: true }) } : undefined}
          data-testid="phanca-sbh-chenh-trong-gioi"
        >
          {anyPriority
            ? `Giờ SBH tính theo nguyên ca (${describeRoleHours(rules, includeTn)}). Đã xét mọi cách chia số ca cho từng người: với số người và quy tắc ca hiện tại, người cao nhất − thấp nhất trong cùng giới không thể ≤ ${SPREAD_TARGET}h ở BẤT KỲ mức Ưu tiên SBH nào — muốn gần hơn phải đổi quy tắc ca (số ca, mã ca, giới) hoặc số người. Chênh lớn nhất ở ${worse} (trung bình Nam ${fmt(summary.avgNam)}h, Nữ ${fmt(summary.avgNu)}h).`
            : `Giờ SBH tính theo nguyên ca (${describeRoleHours(rules, includeTn)}). Đã xét mọi cách chia số ca cho từng người: với “${boostLabel}”, người cao nhất − thấp nhất trong cùng giới không thể ≤ ${SPREAD_TARGET}h, xếp kiểu gì cũng vậy.${options ? ` ≤ ${SPREAD_TARGET}h chỉ có thể khi ${options} — muốn vậy thì đổi ô Ưu tiên SBH (vd “Đều từng người”: mọi người gần nhau nhất).` : ''} Lịch hiện tại giữ số ngày từng vai trò đều trong mỗi giới (lệch tối đa 1 ngày); chênh lớn nhất ở ${worse} (trung bình Nam ${fmt(summary.avgNam)}h, Nữ ${fmt(summary.avgNu)}h).`}
        </Banner>
      );
    }
    return (
      <Banner
        tone="info"
        title={`Đã đạt “${boostLabel}” — trong cùng giới còn chênh tới ${fmt(spread)}h (mục tiêu ≤ ${SPREAD_TARGET}h)`}
        className="mt-3"
        maxLines={3}
        // Chỉ mời đổi khi đang "Nam = Nữ": đang chọn Nữ/Nam cao hơn thì đổi sẽ bỏ mất ưu tiên người dùng đã chọn (rà soát 02/12).
        action={namBangNu ? { label: 'Chọn “Đều từng người”', onClick: () => onBoostChange({ gender: null, hours: boost.hours || 5, individual: true }) } : undefined}
        data-testid="phanca-sbh-chenh-trong-gioi"
      >
        {`Giờ SBH tính theo nguyên ca (${describeRoleHours(rules, includeTn)}) và số ngày mỗi vai trò đã chia đều (lệch tối đa 1 ngày), nên để trung bình hai giới đúng mục tiêu thì vài người phải nhận thêm 1 ca — chênh lớn nhất ở ${worse} (trung bình Nam ${fmt(summary.avgNam)}h, Nữ ${fmt(summary.avgNu)}h). ${namBangNu ? 'Muốn mọi người trong cùng giới gần nhau hơn: chọn “Đều từng người” — trung bình Nam/Nữ khi đó sẽ lệch vài giờ.' : 'Muốn chênh trong giới nhỏ hơn: thử số giờ ưu tiên khác, hoặc chọn “Đều từng người” (bỏ ưu tiên giới).'}`}
      </Banner>
    );
  }

  // Cần thêm SBH cho Nữ (chênh thực tế thấp hơn mục tiêu) hay cho Nam.
  const wantNu = summary.gap < target;
  const best = bounds ? (wantNu ? bounds.maxGap : bounds.minGap) : null;
  const infeasible = best !== null && (wantNu ? best < target - SBH_GAP_TOLERANCE : best > target + SBH_GAP_TOLERANCE);
  const title = `Ưu tiên SBH “${boostLabel}” chưa đạt: hiện ${describeSbhGap(summary.gap)}`;

  if (!infeasible || !bounds || best === null) {
    return (
      <Banner tone="warning" title={title} className="mt-3" maxLines={3} action={{ label: 'Tạo lại lịch', onClick: onRegenerate }} data-testid="phanca-uu-tien-sbh">
        {`Theo quy tắc hiện tại có thể đạt${best !== null ? ` (giới hạn: ${describeSbhBound(best, wantNu)})` : ''} nhưng lịch đang xem chưa được cân theo mục tiêu này — thường do vừa đổi “Tính TN vào SBH” hoặc đã sửa tay. Bấm “Tạo lại lịch” để xếp lại bộ phận này. Nếu vẫn chưa đạt: lịch bận/ngày nghỉ và khoảng cách tối thiểu giữa các ca Kho/Thu ngân/Giao hàng không cho đổi thêm.`}
      </Banner>
    );
  }

  // Phần CHỈ giới "bị thừa" làm được (cần thêm cho Nữ → các phần chỉ Nam; cần thêm cho Nam → các phần chỉ Nữ).
  const heavyGender = wantNu ? 'Nam' : 'Nu';
  const heavyParts = bounds.fixedParts.filter(part => part.gender === heavyGender && part.perPerson >= 0.5);
  const lightLabel = wantNu ? 'Nữ' : 'Nam';
  const lightMax = wantNu
    ? (bounds.femaleOnlyHours + bounds.flexibleHours) / summary.nu
    : (bounds.maleOnlyHours + bounds.flexibleHours) / summary.nam;
  const reasons = heavyParts.map(part => `${part.label} ≈ ${fmt(part.perPerson)}h/${part.gender === 'Nam' ? 'Nam' : 'Nữ'}`);

  const ghPerDay = Object.values(rules.gh || {}).reduce((sum, n) => sum + (n || 0), 0);
  const fixes: string[] = [];
  if (wantNu) {
    if (rules.ghGender === 'Nam' && ghPerDay > 1) fixes.push(`kiểm tra quy tắc Giao hàng (đang ${ghPerDay} ca/ngày — mã nào không dùng thì xoá)`);
    else if (rules.ghGender === 'Nam' && ghPerDay > 0) fixes.push('bớt ca Giao hàng chỉ Nam');
    if (bounds.fixedParts.some(part => part.label.startsWith('Kho thứ 2/thứ 5 “2 Nam”'))) fixes.push('chọn Kho thứ 2/thứ 5 “1 Nam + 1 Nữ” (Quy tắc Kho)');
    if (!includeTn && bounds.tnHoursIfIncluded >= 0.5 && rules.tnGender !== 'Nam') fixes.push(`bật “Tính TN vào SBH” rồi Tạo lại lịch (Thu ngân thêm tới ≈ ${fmt(bounds.tnHoursIfIncluded)}h/Nữ)`);
  } else if (includeTn && rules.tnGender === 'Nu') {
    fixes.push('tắt “Tính TN vào SBH” (Thu ngân đang chỉ Nữ)');
  }
  if (boost.gender) {
    // Giới được ưu tiên ĐÃ vượt mục tiêu (cần thêm cho giới kia) → phải TĂNG số giờ; còn chưa tới → GIẢM về mức xa nhất có thể.
    const overshoot = (boost.gender === 'Nam' && wantNu) || (boost.gender === 'Nu' && !wantNu);
    const boostedAhead = boost.gender === 'Nu' ? best : -best; // giới được ưu tiên hơn giới kia bao nhiêu ở mức tốt nhất
    if (overshoot) fixes.push(`tăng số giờ ưu tiên lên ≈ ${fmt(Math.ceil(boostedAhead))}h`);
    else if (boostedAhead > 0.5) fixes.push(`giảm số giờ ưu tiên xuống ≈ ${fmt(Math.floor(boostedAhead))}h`);
    else fixes.push(`bỏ ưu tiên ${boost.gender === 'Nu' ? 'Nữ' : 'Nam'} (tốt nhất hiện có thể: ${describeSbhGap(best)})`);
  } else {
    fixes.push('chọn “Đều từng người” nếu chấp nhận trung bình hai giới lệch nhau');
  }

  const ghIsMain = wantNu && rules.ghGender === 'Nam' && ghPerDay > 1;
  const action = ghIsMain
    ? { label: 'Mở quy tắc Giao hàng', onClick: () => onEditRule('gh') }
    : wantNu && bounds.fixedParts.some(part => part.label.startsWith('Kho thứ 2/thứ 5 “2 Nam”'))
      ? { label: 'Mở quy tắc Kho', onClick: () => onEditRule('kho') }
      : undefined;

  return (
    <Banner tone="warning" title={title} className="mt-3" maxLines={3} action={action} data-testid="phanca-uu-tien-sbh">
      {`Với quy tắc hiện tại KHÔNG THỂ đạt — tốt nhất là ${describeSbhBound(best, wantNu)}${reasons.length > 0 ? `: ${reasons.join('; ')}` : ''}; toàn bộ phần còn lại chia hết cho ${lightLabel} cũng chỉ ≈ ${fmt(lightMax)}h/${lightLabel}. Muốn đạt: ${fixes.join('; ')}.`}
    </Banner>
  );
};

export default SbhGenderBanner;
