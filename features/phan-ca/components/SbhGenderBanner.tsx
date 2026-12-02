import React from 'react';
import { Banner } from '../../../components/shared/ui/Banner';
import type { SchedulingRules, SbhGenderBoost } from '../types';
import { SBH_GAP_TOLERANCE, type SbhGenderBounds, type SbhGenderSummary } from '../utils/sbhGender';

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
}

/** Mục tiêu chênh SBH trong cùng giới (giống ô "Chênh SBH ≤ 3h"). */
const SPREAD_TARGET = 3;

const fmt = (v: number) => (Math.round(v * 10) / 10).toLocaleString('vi-VN');
/** Chênh Nữ − Nam đọc thành câu: +5,2 → "Nữ cao hơn Nam 5,2h"; −16,3 → "Nam cao hơn Nữ 16,3h". */
export const describeSbhGap = (gap: number) =>
  Math.abs(gap) < 0.05 ? 'Nam và Nữ bằng nhau' : gap > 0 ? `Nữ cao hơn Nam ${fmt(gap)}h` : `Nam cao hơn Nữ ${fmt(-gap)}h`;
/** Tên ưu tiên đang chọn, như trên ô chọn. */
export const describeSbhBoost = (boost: SbhGenderBoost) =>
  boost.gender ? `${boost.gender === 'Nu' ? 'Nữ' : 'Nam'} cao hơn ${fmt(boost.hours)}h` : boost.individual ? 'Đều từng người' : 'Nam = Nữ';

/**
 * Dải báo "Ưu tiên SBH" (2026-12-01) — dưới bảng thống kê, cạnh dải đối chiếu Yêu cầu.
 *  • Chưa đạt mục tiêu giữa hai giới mà KHÔNG THỂ đạt (cận lý thuyết) → nói phần nào chỉ một giới làm được + cách gỡ cụ thể.
 *  • Chưa đạt mà có thể đạt (vd vừa bật "Tính TN vào SBH" — ô này không tự xếp lại lịch, hoặc đã sửa tay) → mời tạo lại lịch.
 *  • Đạt mục tiêu giữa hai giới nhưng TRONG cùng giới còn chênh > 3h → giải thích (giờ SBH là nguyên ca) + nút "Đều từng người".
 */
const SbhGenderBanner: React.FC<Props> = ({ status, boost, includeTn, rules, onEditRule, onRegenerate, onBoostChange }) => {
  if (!status || status.target === null) return null;
  const { target, summary, bounds } = status;
  const boostLabel = describeSbhBoost(boost);

  if (status.reached) {
    const spread = Math.max(summary.rangeNam, summary.rangeNu);
    if (spread <= SPREAD_TARGET + 0.05) return null;
    const worse = summary.rangeNam >= summary.rangeNu ? 'Nam' : 'Nữ';
    return (
      <Banner
        tone="info"
        title={`Đã đạt “${boostLabel}” — trong cùng giới còn chênh tới ${fmt(spread)}h (mục tiêu ≤ ${SPREAD_TARGET}h)`}
        className="mt-3"
        maxLines={3}
        action={{ label: 'Chọn “Đều từng người”', onClick: () => onBoostChange({ gender: null, hours: boost.hours || 5, individual: true }) }}
        data-testid="phanca-sbh-chenh-trong-gioi"
      >
        {`Giờ SBH tính theo nguyên ca (Kho 6,5–7h, Giao hàng 9h trở lên${includeTn ? ', Thu ngân 6,5h' : ''}) và số ngày mỗi vai trò đã chia đều (lệch tối đa 1 ngày), nên để trung bình hai giới đúng mục tiêu thì vài người phải nhận thêm 1 ca — chênh lớn nhất ở ${worse} (Nam ${fmt(summary.avgNam)}h, Nữ ${fmt(summary.avgNu)}h trung bình). Muốn mọi người trong giới gần nhau (≤ ${SPREAD_TARGET}h): chọn “Đều từng người” — trung bình Nam/Nữ khi đó sẽ lệch vài giờ.`}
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
        {`Theo quy tắc hiện tại có thể đạt${best !== null ? ` (tối đa ${describeSbhGap(best)})` : ''} nhưng lịch đang xem chưa được cân theo mục tiêu này — thường do vừa đổi “Tính TN vào SBH” hoặc đã sửa tay. Bấm “Tạo lại lịch” để xếp lại bộ phận này. Nếu vẫn chưa đạt: lịch bận/ngày nghỉ và khoảng cách tối thiểu giữa các ca Kho/Thu ngân/Giao hàng không cho đổi thêm.`}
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
  fixes.push(boost.gender ? 'giảm số giờ ưu tiên' : 'chọn “Đều từng người” nếu chấp nhận trung bình hai giới lệch nhau');

  const ghIsMain = wantNu && rules.ghGender === 'Nam' && ghPerDay > 1;
  const action = ghIsMain
    ? { label: 'Mở quy tắc Giao hàng', onClick: () => onEditRule('gh') }
    : wantNu && bounds.fixedParts.some(part => part.label.startsWith('Kho thứ 2/thứ 5 “2 Nam”'))
      ? { label: 'Mở quy tắc Kho', onClick: () => onEditRule('kho') }
      : undefined;

  return (
    <Banner tone="warning" title={title} className="mt-3" maxLines={3} action={action} data-testid="phanca-uu-tien-sbh">
      {`Với quy tắc hiện tại KHÔNG THỂ đạt — tốt nhất là ${describeSbhGap(best)}${reasons.length > 0 ? `: ${reasons.join('; ')}` : ''}; toàn bộ phần còn lại chia hết cho ${lightLabel} cũng chỉ ≈ ${fmt(lightMax)}h/${lightLabel}. Muốn đạt: ${fixes.join('; ')}.`}
    </Banner>
  );
};

export default SbhGenderBanner;
