import React from 'react';
import { Banner } from '../../../components/shared/ui/Banner';
import type { SchedulingRules, SbhGenderBoost } from '../types';
import { SBH_GAP_TOLERANCE, type SbhGenderBounds, type SbhGenderSummary } from '../utils/sbhGender';

export interface SbhGenderStatus {
  target: number;
  summary: SbhGenderSummary;
  bounds: SbhGenderBounds | null;
  reached: boolean;
}

interface Props {
  status: SbhGenderStatus | null;
  boost: SbhGenderBoost;
  includeTn: boolean;
  rules: SchedulingRules;
  onEditRule: (ruleKey: 'kho' | 'tn' | 'gh') => void;
  onRegenerate: () => void;
}

const fmt = (v: number) => (Math.round(v * 10) / 10).toLocaleString('vi-VN');
/** Chênh Nữ − Nam đọc thành câu: +5,2 → "Nữ cao hơn Nam 5,2h"; −16,3 → "Nam cao hơn Nữ 16,3h". */
export const describeSbhGap = (gap: number) =>
  Math.abs(gap) < 0.05 ? 'Nam và Nữ bằng nhau' : gap > 0 ? `Nữ cao hơn Nam ${fmt(gap)}h` : `Nam cao hơn Nữ ${fmt(-gap)}h`;

/**
 * Dải báo "Ưu tiên SBH theo giới" CHƯA đạt (2026-12-01) — dưới bảng thống kê, cạnh dải đối chiếu Yêu cầu.
 * Không thể đạt (cận lý thuyết không tới mục tiêu) → nói phần nào chỉ một giới làm được, kèm cách gỡ cụ thể; có thể đạt mà lịch
 * chưa cân (vd vừa bật "Tính TN vào SBH" — ô này không tự xếp lại lịch) → mời tạo lại lịch.
 */
const SbhGenderBanner: React.FC<Props> = ({ status, boost, includeTn, rules, onEditRule, onRegenerate }) => {
  if (!status || status.reached) return null;
  const { target, summary, bounds } = status;
  const wantNu = target > 0;
  const boostLabel = `${boost.gender === 'Nu' ? 'Nữ' : 'Nam'} cao hơn ${fmt(boost.hours)}h`;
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

  // Phần CHỈ giới "bị thừa" làm được (Nữ cao hơn → các phần chỉ Nam; Nam cao hơn → các phần chỉ Nữ).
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
  fixes.push('giảm số giờ ưu tiên');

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
