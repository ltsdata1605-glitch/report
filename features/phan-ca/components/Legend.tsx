import React from 'react';
import { AppIcon } from '../../../components/shared/ui/icon/AppIcon';
import { ScheduleTargets, SbhGenderBoost } from '../types';
import { Button } from '../../../components/shared/ui/Button';
import { Input } from '../../../components/shared/ui/Input';
import { Select } from '../../../components/shared/ui/Select';
import { Checkbox } from '../../../components/shared/ui/Checkbox';
import { formatDayTarget, type RoleDayTarget, type RoleDayTargets } from '../utils/roleTargets';
import type { SbhSpreadVerdict } from '../hooks/useSbhSpreadVerdict';
import { describeSbhBoost, describeSbhBoostShort, describeSpreadOptions } from './SbhGenderBanner';

interface LegendProps {
    targets: ScheduleTargets | null;
    onEditRule: (ruleKey: 'kho' | 'tn' | 'gh') => void;
    includeTnInSbh: boolean;
    onIncludeTnInSbhChange: (checked: boolean) => void;
    onboardingStep: number;
    autoAddWeekendShifts?: boolean;
    onAutoAddWeekendShiftsChange?: (checked: boolean) => void;
    autoAddWeekendShift1?: boolean;
    onAutoAddWeekendShift1Change?: (checked: boolean) => void;
    sbhGenderBoost?: SbhGenderBoost;
    onSbhGenderBoostChange?: (boost: SbhGenderBoost) => void;
    /**
     * Chênh SBH trung bình Nữ − Nam THỰC TẾ của lịch đang xem + đã đạt mục tiêu "Ưu tiên SBH" chưa (`reached` null = "Đều từng người",
     * không đặt mục tiêu giữa hai giới — chỉ hiện để biết). Cả ô null = chưa đo được (chưa có lịch / chỉ một giới).
     */
    sbhGenderGap?: { gap: number; reached: boolean | null } | null;
    /**
     * Mục tiêu số ngày Kho/TN/GH THEO GIỚI (utils/roleTargets.ts, 2026-12-04). Trước đây ô hiện trung bình chia đều mọi người
     * ("TN ~1" dù TN chỉ Nữ, ~2/Nữ) — lịch đúng mục tiêu SBH lại trông như sai. null → hiện số cũ trong `targets`.
     */
    roleTargets?: RoleDayTargets | null;
    /** "≤ 3h" KHÔNG THỂ đạt với ưu tiên đang chọn (chứng minh theo số ca) → ô Chênh SBH nói rõ thay vì chỉ đỏ. */
    spreadVerdict?: SbhSpreadVerdict | null;
}

const fmtGap = (v: number) => (Math.round(v * 10) / 10).toLocaleString('vi-VN');

/** Màu từng ô vai trò — chuỗi class viết đủ để Tailwind quét được. */
const ROLE_TONES = {
    kho: { chip: 'border-emerald-200 bg-emerald-50 hover:border-emerald-400 hover:bg-emerald-100', label: 'text-emerald-700', value: 'text-emerald-900', unit: 'text-emerald-600', sep: 'text-emerald-300', icon: 'group-hover:text-emerald-500' },
    tn: { chip: 'border-sky-200 bg-sky-50 hover:border-sky-400 hover:bg-sky-100', label: 'text-sky-700', value: 'text-sky-900', unit: 'text-sky-600', sep: 'text-sky-300', icon: 'group-hover:text-sky-500' },
    gh: { chip: 'border-amber-200 bg-amber-50 hover:border-amber-400 hover:bg-amber-100', label: 'text-amber-700', value: 'text-amber-900', unit: 'text-amber-600', sep: 'text-amber-300', icon: 'group-hover:text-amber-500' },
} as const;
const ROLE_NAMES = { kho: 'Kho', tn: 'Thu ngân', gh: 'Giao hàng' } as const;

/** [nhãn giới | null, "~2–3"] cho một vai trò; không có mục tiêu theo giới → số cũ (chia đều). */
const roleParts = (t: RoleDayTarget | undefined, fallback: number): [string | null, string][] => {
    if (!t) return [[null, `~${fallback}`]];
    if (t.all) return [[null, formatDayTarget(t.all)]];
    const out: [string | null, string][] = [];
    if (t.Nam) out.push(['Nam', formatDayTarget(t.Nam)]);
    if (t.Nu) out.push(['Nữ', formatDayTarget(t.Nu)]);
    return out.length > 0 ? out : [[null, '~0']];
};

const Legend: React.FC<LegendProps> = ({ 
    targets, 
    onEditRule, 
    includeTnInSbh, 
    onIncludeTnInSbhChange, 
    onboardingStep, 
    autoAddWeekendShifts = false, 
    onAutoAddWeekendShiftsChange,
    autoAddWeekendShift1 = false,
    onAutoAddWeekendShift1Change,
    sbhGenderBoost = { gender: null, hours: 5 },
    onSbhGenderBoostChange,
    sbhGenderGap = null,
    roleTargets = null,
    spreadVerdict = null,
}) => {
    const roleChip = (key: 'kho' | 'tn' | 'gh', target: RoleDayTarget | undefined, fallback: number) => {
        const tone = ROLE_TONES[key];
        const parts = roleParts(target, fallback);
        const byGender = parts.some(([g]) => g);
        return (
            <Button
                variant="card"
                size="none"
                onClick={() => onEditRule(key)}
                data-testid={`phanca-muc-tieu-${key}`}
                title={`Số ngày ${ROLE_NAMES[key]} mỗi người${byGender ? ' theo giới' : ''} — tính từ quy tắc${sbhGenderBoost.gender || sbhGenderBoost.individual ? ` và Ưu tiên SBH “${describeSbhBoost(sbhGenderBoost)}”` : ''}. Bấm để sửa quy tắc ${ROLE_NAMES[key]}.`}
                className={`group flex items-center gap-1.5 h-9 px-4 rounded-control border ${tone.chip}`}
            >
                <span className={`${tone.label} font-bold text-xs`}>{key.toUpperCase()}</span>
                {parts.map(([gender, value], i) => (
                    <React.Fragment key={gender ?? i}>
                        {i > 0 && <span className={`${tone.sep} font-bold`} aria-hidden="true">·</span>}
                        {gender && <span className={`${tone.label} text-xs font-semibold`}>{gender}</span>}
                        <span className={`font-extrabold ${tone.value} text-base whitespace-nowrap`}>{value}</span>
                    </React.Fragment>
                ))}
                <span className={`${tone.unit} text-xs font-semibold`}>ngày</span>
                <AppIcon name="edit" size="xs" className={`text-slate-300 ${tone.icon} transition-colors`} />
            </Button>
        );
    };
    const spread = targets?.sbhDiff;
    const spreadOk = spread !== undefined && spread <= 3;
    const spreadImpossible = spread !== undefined && !spreadOk && !!spreadVerdict?.impossible;
    const spreadOptions = spreadImpossible ? describeSpreadOptions(spreadVerdict?.nearest) : '';
    const spreadAnyPriority = spreadImpossible && !!spreadVerdict?.anyPriority;
    const spreadTitle = !spreadImpossible
        ? 'Người cao nhất − thấp nhất trong cùng giới'
        : spreadAnyPriority
        ? 'Người cao nhất − thấp nhất trong cùng giới. Giờ SBH tính theo nguyên ca nên với số người và quy tắc ca hiện tại, không cách chia số ca nào cho ≤ 3h — ở mọi mức Ưu tiên SBH.'
        : `Người cao nhất − thấp nhất trong cùng giới. Giờ SBH tính theo nguyên ca nên với “${describeSbhBoost(sbhGenderBoost)}” không thể ≤ 3h, xếp kiểu gì cũng vậy (đã xét mọi cách chia số ca).${spreadOptions ? ` ≤ 3h chỉ có thể khi ${spreadOptions}.` : ''}`;
    return (
        <div className="mt-4">
            {targets && (
                <div className={`mb-4 relative ${onboardingStep === 4 ? 'ring-2 ring-rose-500 animate-pulse' : ''}`}>
                    {onboardingStep === 4 && (
                         <div className="absolute top-full left-1/4 transform -translate-x-1/2 mt-2 w-56 bg-rose-600 text-white text-[11px] py-2 px-3 shadow-xl z-50 text-center font-medium">
                            <div className="font-bold mb-0.5">Bước 4: Cấu hình</div>
                            Bấm vào các nút bên dưới để cấu hình số lượng người cần thiết cho từng vị trí đặc biệt.
                            <div className="absolute bottom-full left-1/2 transform -translate-x-1/2 -mb-1 w-2.5 h-2.5 bg-rose-600 rotate-45"></div>
                        </div>
                    )}

                    {/* Targets row — flat inline layout */}
                    <div className="flex items-center gap-2 lg:gap-3 flex-wrap">
                        {/* Label */}
                        <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider flex items-center gap-1.5">
                            <AppIcon name="settings" size="md" className="text-slate-400" />
                            Mục tiêu
                        </span>

                        {/* KHO / TN / GH — mục tiêu số ngày theo giới */}
                        {roleChip('kho', roleTargets?.Kho, targets.kho)}
                        {roleChip('tn', roleTargets?.TN, targets.tn)}
                        {roleChip('gh', roleTargets?.GH, targets.gh)}

                        {/* Separator */}
                        <div className="w-px h-6 bg-slate-200"></div>

                        {/* Chênh SBH trong giới — mục tiêu ≤ 3h; không thể với ưu tiên đang chọn → nói rõ (amber), không chỉ đỏ */}
                        {spread !== undefined && (
                            <div
                                data-testid="phanca-chenh-sbh"
                                data-value={spread}
                                data-khong-the={spreadImpossible ? 'true' : undefined}
                                title={spreadTitle}
                                className={`flex flex-wrap items-center gap-x-2 gap-y-0.5 min-h-9 py-1 px-4 border text-sm transition-colors ${
                                    spreadOk
                                    ? 'bg-slate-50 border-slate-200 text-slate-600'
                                    : spreadImpossible
                                    ? 'bg-amber-50 border-amber-200 text-amber-800'
                                    : 'bg-rose-50 border-rose-200 text-rose-700'
                                }`}
                            >
                                <span className="font-semibold text-xs uppercase tracking-wider">Chênh SBH</span>
                                <span className="font-extrabold text-base">{fmtGap(spread)}h</span>
                                {spreadOk ? (
                                    <AppIcon name="success" size="md" className="text-emerald-500" />
                                ) : spreadImpossible ? (
                                    <span className="text-[11px] font-bold bg-amber-700 text-white px-1.5 py-px whitespace-nowrap">
                                        {spreadAnyPriority ? '≤ 3h: không thể với quy tắc này' : `≤ 3h: không thể với “${describeSbhBoostShort(sbhGenderBoost)}”`}
                                    </span>
                                ) : (
                                    <span className="text-[11px] font-bold bg-rose-600 text-white px-1.5 py-px uppercase">≤ 3h</span>
                                )}
                            </div>
                        )}

                        {/* Gender SBH Boost Control */}
                        {onSbhGenderBoostChange && (
                            <div className={`flex items-center gap-1.5 h-9 px-3 border text-xs transition-colors select-none ${
                                sbhGenderBoost.gender 
                                ? 'bg-sky-50 dark:bg-sky-900/30 border-sky-300 dark:border-sky-700 text-sky-800 dark:text-sky-300' 
                                : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                            }`}>
                                <span className="font-bold uppercase tracking-wider whitespace-nowrap">Ưu tiên SBH:</span>
                                <Select
                                    dense
                                    fullWidth={false}
                                    aria-label="Ưu tiên SBH theo giới tính"
                                    title="Nam = Nữ: trung bình hai giới bằng nhau. Đều từng người: mỗi người gần nhau nhất (trung bình Nam/Nữ có thể lệch). Giờ SBH tính theo nguyên ca nên thường không đạt cả hai cùng lúc."
                                    value={sbhGenderBoost.gender || (sbhGenderBoost.individual ? 'Deu' : '')}
                                    onChange={(e) => {
                                        const val = e.target.value as 'Nu' | 'Nam' | 'Deu' | '';
                                        onSbhGenderBoostChange({
                                            gender: val === 'Nu' || val === 'Nam' ? val : null,
                                            hours: sbhGenderBoost.hours || 5,
                                            individual: val === 'Deu',
                                        });
                                    }}
                                    className="h-6 pl-0 border-0 border-b border-dashed border-current rounded-none bg-transparent text-inherit font-bold"
                                >
                                    {/* "Không" cũ = Nam = Nữ (chủ dự án chốt 2026-12-01). "Đều từng người" = chênh trong giới nhỏ nhất. */}
                                    <option value="" className="text-slate-800 bg-white dark:bg-slate-800 dark:text-slate-200">Nam = Nữ</option>
                                    <option value="Deu" className="text-slate-800 bg-white dark:bg-slate-800 dark:text-slate-200">Đều từng người</option>
                                    <option value="Nu" className="text-slate-800 bg-white dark:bg-slate-800 dark:text-slate-200">Nữ cao hơn</option>
                                    <option value="Nam" className="text-slate-800 bg-white dark:bg-slate-800 dark:text-slate-200">Nam cao hơn</option>
                                </Select>

                                {sbhGenderBoost.gender && (
                                    <div className="flex items-center gap-1 ml-1 pl-1.5 border-l border-sky-200 dark:border-sky-700">
                                        <span className="font-bold text-sky-600 dark:text-sky-400">+</span>
                                        <Input
                                            dense
                                            fullWidth={false}
                                            aria-label="Số giờ ưu tiên"
                                            type="number" inputMode="decimal"
                                            min={1}
                                            max={50}
                                            value={sbhGenderBoost.hours}
                                            onChange={(e) => {
                                                const val = Math.max(1, Math.min(50, parseInt(e.target.value) || 1));
                                                onSbhGenderBoostChange({
                                                    ...sbhGenderBoost,
                                                    hours: val
                                                });
                                            }}
                                            className="w-10 h-6 px-0.5 text-center font-black border-sky-300 text-sky-900"
                                        />
                                        <span className="font-bold text-sky-600 dark:text-sky-400">h</span>
                                    </div>
                                )}
                            </div>
                        )}

                        {/* Kết quả thật của lịch đang xem — trước 2026-12-01 không hiện gì, chọn "Nữ cao hơn" mà Nam vẫn cao hơn cũng không biết.
                            Ô riêng (không nhét vào ô chọn) để màn hẹp tự xuống dòng thay vì ép mất chữ của ô chọn. */}
                        {onSbhGenderBoostChange && sbhGenderGap && (
                            <span
                                data-testid="phanca-sbh-gioi-thuc-te"
                                title="Giờ SBH trung bình của Nữ trừ của Nam trong lịch đang xem"
                                className={`flex items-center gap-1 h-9 px-3 border whitespace-nowrap font-bold text-xs ${sbhGenderGap.reached === null ? 'bg-slate-50 border-slate-200 text-slate-600' : sbhGenderGap.reached ? 'bg-emerald-50 border-emerald-200 text-emerald-700' : 'bg-rose-50 border-rose-200 text-rose-700'}`}
                            >
                                {sbhGenderGap.reached !== null && <AppIcon name={sbhGenderGap.reached ? 'success' : 'warning'} size="xs" />}
                                {sbhGenderGap.reached === null ? 'TB' : sbhGenderGap.reached ? 'Đạt' : 'Chưa đạt'}:{' '}
                                {Math.abs(sbhGenderGap.gap) < 0.05 ? 'Nam = Nữ' : `${sbhGenderGap.gap > 0 ? 'Nữ' : 'Nam'} hơn ${fmtGap(Math.abs(sbhGenderGap.gap))}h`}
                            </span>
                        )}

                        {/* TN in SBH toggle — pushed to right */}
                        <div className="ml-auto flex items-center gap-2">
                            {onAutoAddWeekendShiftsChange && (
                                <Checkbox
                                    checked={autoAddWeekendShifts}
                                    onChange={(e) => onAutoAddWeekendShiftsChange(e.target.checked)}
                                    label="Tăng ca 2,5 T7-CN"
                                    wrapperClassName="h-9 px-4 border border-slate-200 hover:border-sky-200 bg-white transition-colors group"
                                    labelClassName="font-semibold text-slate-600 group-hover:text-sky-600 text-xs transition-colors"
                                />
                            )}
                            {onAutoAddWeekendShift1Change && (
                                <Checkbox
                                    checked={autoAddWeekendShift1}
                                    onChange={(e) => onAutoAddWeekendShift1Change(e.target.checked)}
                                    label="Tăng ca 1 T7-CN"
                                    wrapperClassName="h-9 px-4 border border-slate-200 hover:border-sky-200 bg-white transition-colors group"
                                    labelClassName="font-semibold text-slate-600 group-hover:text-sky-600 text-xs transition-colors"
                                />
                            )}
                            <Checkbox
                                    checked={includeTnInSbh}
                                    onChange={(e) => onIncludeTnInSbhChange(e.target.checked)}
                                    label="Tính TN vào SBH"
                                    wrapperClassName="h-9 px-4 border border-slate-200 hover:border-sky-200 bg-white transition-colors group"
                                    labelClassName="font-semibold text-slate-600 group-hover:text-sky-600 text-xs transition-colors"
                                />
                        </div>
                    </div>
                </div>
            )}
            
            {/* Color legend — minimal */}
            <div className="flex gap-3 lg:gap-5 flex-wrap text-xs font-semibold text-slate-500 items-center border-t border-slate-100 pt-4 mt-2">
                <span className="uppercase tracking-wider text-slate-400 mr-1 text-[11px]">Ghi chú</span>
                <span className="flex items-center gap-2"><span className="w-4 h-4 bg-amber-50 border border-amber-200"></span> Giao hàng</span>
                <span className="flex items-center gap-2"><span className="w-4 h-4 bg-emerald-50 border border-emerald-200"></span> Kho</span>
                <span className="flex items-center gap-2"><span className="w-4 h-4 bg-sky-50 border border-sky-200"></span> Thu ngân</span>
                <span className="flex items-center gap-2"><span className="w-4 h-4 bg-white border border-slate-200"></span> Ca thường</span>

                {/* Chấm = đúng màu chấm góc ô ở phanca.css (.cell-direct-edit / -swap-initiator / -swap-partner). Bản cũ ghi "Xin nghỉ" tím —
                    không ô nào có chấm đó (off-request chỉ khai trong types, không nơi nào gán) — và thiếu chấm xanh của người đổi cùng. */}
                <div className="lg:ml-auto flex items-center gap-3 lg:gap-5 flex-wrap">
                    <span className="flex items-center gap-2"><span className="w-2.5 h-2.5 rounded-full bg-emerald-500"></span>Sửa trực tiếp</span>
                    <span className="flex items-center gap-2"><span className="w-2.5 h-2.5 rounded-full bg-rose-500"></span>Chủ động đổi</span>
                    <span className="flex items-center gap-2"><span className="w-2.5 h-2.5 rounded-full bg-sky-500"></span>Đổi cùng</span>
                </div>
            </div>
        </div>
    );
}

const MemoizedLegend = React.memo(Legend);
MemoizedLegend.displayName = 'Legend';
export default MemoizedLegend;