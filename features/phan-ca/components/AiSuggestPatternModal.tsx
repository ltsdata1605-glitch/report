
import React, { useState, useCallback, useMemo, useEffect, useRef } from 'react';
import { DailyRequirements, SchedulingRules, StaffInitialData } from '../types';
import { Modal } from '../../../components/shared/ui/Modal';
import { Button } from '../../../components/shared/ui/Button';
import { Input } from '../../../components/shared/ui/Input';
import { Select } from '../../../components/shared/ui/Select';
import { Textarea } from '../../../components/shared/ui/Textarea';
import { getErrorMessage } from '../../../utils/dataUtils';
import { useAuth } from '../../../contexts/AuthContext';
import { Tabs } from '../../../components/shared/ui/Tabs';
import { HOURS_CONFIG, KHO_TN_MIN_GAP_DAYS, GH_MIN_GAP_DAYS } from '../constants';
import { suggestShiftPattern } from '../services/geminiService';
import { validatePattern } from '../utils/patternValidation';
import { suggestRotationPattern, evaluateRotationPattern, roleCodeMinimums, type PatternMode, type PatternSuggestion } from '../utils/patternOptimizer';

interface AiSuggestPatternModalProps {
  onClose: () => void;
  onApply: (patterns: string[]) => void;
  departmentName: string;
  nams: StaffInitialData[];
  nus: StaffInitialData[];
  dailyRequirements: DailyRequirements;
  rules: SchedulingRules;
  /** Mã ca đang có trong mẫu của bộ phận — làm danh sách "ca thường dùng" mặc định (gợi ý dùng đúng các ca cửa hàng đang chạy). */
  currentCodes?: string[];
  /** Số ngày của lịch đang xếp (28–31) — giờ công/tháng và trần tính đúng tháng này. */
  days?: number;
}

const DEFAULT_COMMON_SHIFTS = '123, 456, 2345, 12, 56, 23, 45';

/**
 * Lỗi gọi AI → câu tiếng Việt nói rõ phải làm gì. Đo 2026-12-01 (log hàm generateWithGemini): MỌI lượt gọi bị Google trả 402
 * "Your prepayment credits are depleted" — tài khoản trả trước Gemini của dự án hết tiền; app hiện nguyên chuỗi JSON tiếng Anh và
 * XOÁ luôn phương án đã tính → người dùng thấy "Gợi ý AI không hoạt động".
 */
export const moTaLoiGoiAi = (e: unknown): string => {
    const raw = getErrorMessage(e) || '';
    const code = (e as { code?: string } | null)?.code ?? '';
    if (/402|prepayment|credits? (are )?depleted|billing/i.test(raw)) {
        return 'AI (Gemini) đang tạm dừng: tài khoản trả trước Gemini của dự án đã HẾT TIỀN (Google báo lỗi 402). Chủ tài khoản nạp thêm tại Google AI Studio (ai.studio → Billing) để dùng lại. Phương án tính toán bên dưới không cần AI — vẫn Áp Dụng được.';
    }
    if (/429|RESOURCE_EXHAUSTED|quota|rate.?limit/i.test(raw) || code.endsWith('resource-exhausted')) {
        return 'AI (Gemini) đang quá hạn mức gọi — thử lại sau ít phút. Phương án tính toán bên dưới không cần AI — vẫn Áp Dụng được.';
    }
    if (code.endsWith('unauthenticated')) return 'Cần đăng nhập để dùng AI. Phương án tính toán bên dưới vẫn Áp Dụng được.';
    if (code.endsWith('permission-denied')) return 'Tài khoản chưa được duyệt nên chưa dùng được AI. Phương án tính toán bên dưới vẫn Áp Dụng được.';
    if (/deadline|timeout|quá \d+s/i.test(raw) || code.endsWith('deadline-exceeded')) {
        return 'AI phản hồi quá lâu — thử lại sau. Phương án tính toán bên dưới vẫn Áp Dụng được.';
    }
    return `Không hỏi được AI: ${raw || 'lỗi không rõ'}. Phương án tính toán bên dưới vẫn Áp Dụng được.`;
};
const SLOT_KEYS = ['1', '2', '3', '4', '5', '6'];

type SpecialShiftRole = 'kho' | 'tn' | 'gh';

// Chuyển { "123": 2, "456": 2 } (SchedulingRules.kho/tn/gh) sang dạng danh sách
// { code, count }[] mà UI của modal này dùng để hiển thị/chỉnh sửa.
const rulesToShiftList = (roleRules: { [shiftCode: string]: number }): { code: string; count: number }[] => {
    const entries = Object.entries(roleRules);
    return entries.length > 0 ? entries.map(([code, count]) => ({ code, count })) : [{ code: '', count: 1 }];
};

const AiSuggestPatternModal: React.FC<AiSuggestPatternModalProps> = ({ onClose, onApply, departmentName, nams, nus, dailyRequirements, rules, currentCodes, days = 31 }) => {
    const { functions } = useAuth();
    const initialStaffInDept = useMemo(() => {
        const namCount = nams.filter(n => n.department === departmentName).length;
        const nuCount = nus.filter(n => n.department === departmentName).length;
        return { namCount, nuCount };
    }, [nams, nus, departmentName]);

    // Khởi tạo từ SchedulingRules thật (cấu hình ở "Chỉnh Sửa Quy Tắc") thay vì hard-code,
    // để gợi ý AI không bị lệch pha với cấu hình GH/Kho/TN đang thực sự áp dụng cho thuật
    // toán phân ca. Người dùng vẫn có thể chỉnh sửa tự do trong modal như trước.
    const [specialShifts, setSpecialShifts] = useState<{ [key in SpecialShiftRole]: { gender: 'Nam' | 'Nu' | 'All', shifts: { code: string; count: number }[] } }>({
        kho: { gender: rules.khoGender, shifts: rulesToShiftList(rules.kho) },
        tn: { gender: rules.tnGender, shifts: rulesToShiftList(rules.tn) },
        gh: { gender: rules.ghGender, shifts: rulesToShiftList(rules.gh) },
    });

    // Cập nhật mặc định theo yêu cầu: 208 giờ
    const [maxHours, setMaxHours] = useState(208);
    const [numNam, setNumNam] = useState(initialStaffInDept.namCount);
    const [numNu, setNumNu] = useState(initialStaffInDept.nuCount);

    // Mặc định = các mã ca bộ phận đang dùng (vd 123, 456, 2345, 12, 56, 23, 45) — mẫu cũ của modal ('…1235, 2456') thiếu 12/56 nên
    // không thể vừa đủ khung 5 vừa không dư khung 4 (đo 2026-12-01: 8/15/15/17/17/8 so với Yêu cầu 8/13/12/12/17/8).
    const [commonShifts, setCommonShifts] = useState(() => (currentCodes && currentCodes.length > 0 ? currentCodes.join(', ') : DEFAULT_COMMON_SHIFTS));
    const [slotRequirements, setSlotRequirements] = useState(dailyRequirements);

    // State cho bảng quy đổi giờ công
    const [hourConfig, setHourConfig] = useState<{ [key: string]: number }>({ ...HOURS_CONFIG });

    // 'match' = khớp Yêu cầu, ít dư nhất · 'hours' = dùng giờ công tới gần trần, phần dư rải theo tỉ lệ Yêu cầu.
    const [mode, setMode] = useState<PatternMode>('match');
    const [expectedAbsent, setExpectedAbsent] = useState(0);
    const [isLoading, setIsLoading] = useState(false);
    const [suggestion, setSuggestion] = useState<string[] | null>(null);
    const [source, setSource] = useState<'quick' | 'ai' | null>(null);
    const [optimized, setOptimized] = useState<PatternSuggestion | null>(null);
    const [feasibilityWarnings, setFeasibilityWarnings] = useState<string[]>([]);
    const [error, setError] = useState<string | null>(null);
    const [draggedIndex, setDraggedIndex] = useState<number | null>(null);

    const totalStaff = numNam + numNu;
    const roleMinimums = useMemo(() => roleCodeMinimums({
        kho: Object.fromEntries(specialShifts.kho.shifts.filter(x => x.code.trim()).map(x => [x.code.trim(), x.count])),
        tn: Object.fromEntries(specialShifts.tn.shifts.filter(x => x.code.trim()).map(x => [x.code.trim(), x.count])),
        gh: Object.fromEntries(specialShifts.gh.shifts.filter(x => x.code.trim()).map(x => [x.code.trim(), x.count])),
    }), [specialShifts]);
    const allowedCodeList = useMemo(() => [...new Set([...commonShifts.split(',').map(x => x.trim()).filter(Boolean), ...Object.keys(roleMinimums)])], [commonShifts, roleMinimums]);
    const evaluation = useMemo(() => suggestion ? evaluateRotationPattern(suggestion, totalStaff, slotRequirements, hourConfig, days) : null,
        [suggestion, totalStaff, slotRequirements, hourConfig, days]);
    const runOptimizer = useCallback(() => suggestRotationPattern({
        staffCount: totalStaff,
        requirements: slotRequirements,
        allowedCodes: allowedCodeList,
        maxHoursPerMonth: maxHours,
        days,
        mode,
        hourConfig,
        expectedAbsentPerDay: expectedAbsent,
        minCodeCounts: roleMinimums,
    }), [totalStaff, slotRequirements, allowedCodeList, maxHours, days, mode, hourConfig, expectedAbsent, roleMinimums]);

    const validateSuggestion = useCallback((candidate: unknown[]): string[] => {
        const allowedCodes = allowedCodeList;
        const expectedLength = totalStaff;
        const result = validatePattern(candidate, { allowedCodes, expectedLength });
        if (result.errors.length > 0) {
            setError(result.errors.join(' '));
            return [];
        }
        setError(null);
        return result.pattern.length > 0 ? result.pattern : [];
    }, [allowedCodeList, totalStaff]);

    // Ước lượng nhanh xem mẫu ca AI trả về có đủ "nguyên liệu" (số lượng nhân sự, độ phủ ca)
    // để thuật toán phân ca thật (scheduleService.ts/scheduleUtils.ts) đáp ứng các ràng buộc
    // công bằng hiện có hay không — CHỈ là ước lượng tham khảo dựa trên toán học đơn giản
    // (giả định xoay vòng đều), không mô phỏng chính xác từng ngày. Từ khi có bước "luôn đảm
    // bảo có người" trong scheduleService.ts, ca sẽ không còn bị bỏ trống, nhưng nếu thiếu
    // nhân sự so với ước lượng ở đây, hệ thống có thể phải phá vỡ giãn cách công bằng để bù.
    const checkFeasibility = useCallback((pattern: string[]): string[] => {
        const warnings: string[] = [];
        const totalStaff = numNam + numNu;
        if (totalStaff === 0 || pattern.length === 0) return warnings;

        // Độ phủ từng khung so với Yêu cầu: xem bảng "Dự kiến" (tính đúng như bộ xếp lịch, không ước lượng).
        // 3. Giao Hàng: đủ Nam để giãn cách GH_MIN_GAP_DAYS ngày/lần (giả định xoay vòng đều)
        const ghPerDay = specialShifts.gh.shifts.reduce((sum, s) => sum + (s.count || 0), 0);
        if (ghPerDay > 0) {
            const ghPool = specialShifts.gh.gender === 'Nu' ? numNu : specialShifts.gh.gender === 'Nam' ? numNam : totalStaff;
            const neededForGap = ghPerDay * (GH_MIN_GAP_DAYS + 1);
            if (ghPool < neededForGap) {
                warnings.push(`Giao Hàng: cần tối thiểu ~${neededForGap} người phù hợp (hiện có ${ghPool}) để giãn cách ${GH_MIN_GAP_DAYS} ngày/lần cho mỗi người — nếu thiếu, hệ thống vẫn đảm bảo luôn có người làm GH nhưng có thể phải rút ngắn giãn cách.`);
            }
        }

        // 4. Kho: đủ người (theo giới tính áp dụng) để giãn cách 2 ngày/lần VÀ không quá 1 lần
        // trong khối Thứ 6-7-CN (ước lượng riêng theo từng giới vì Kho cân bằng Nam-Nam, Nữ-Nữ)
        const khoPerDay = specialShifts.kho.shifts.reduce((sum, s) => sum + (s.count || 0), 0);
        if (khoPerDay > 0) {
            const checkKhoPool = (poolSize: number, share: number, label: string) => {
                if (share <= 0) return;
                const needed = Math.max(share * (KHO_TN_MIN_GAP_DAYS + 1), share * 3);
                if (poolSize < needed) {
                    warnings.push(`Kho (${label}): cần tối thiểu ~${needed} người (hiện có ${poolSize}) để đáp ứng giãn cách ${KHO_TN_MIN_GAP_DAYS} ngày/lần và không quá 1 lần trong khối Thứ 6-7-CN.`);
                }
            };
            if (specialShifts.kho.gender === 'All') {
                checkKhoPool(numNam, Math.ceil(khoPerDay / 2), 'Nam');
                checkKhoPool(numNu, Math.ceil(khoPerDay / 2), 'Nữ');
            } else if (specialShifts.kho.gender === 'Nam') {
                checkKhoPool(numNam, khoPerDay, 'Nam');
            } else {
                checkKhoPool(numNu, khoPerDay, 'Nữ');
            }
        }

        // 5. Thu Ngân: đủ người để giãn cách 2 ngày/lần
        const tnPerDay = specialShifts.tn.shifts.reduce((sum, s) => sum + (s.count || 0), 0);
        if (tnPerDay > 0) {
            const tnPool = specialShifts.tn.gender === 'Nu' ? numNu : specialShifts.tn.gender === 'Nam' ? numNam : totalStaff;
            const needed = tnPerDay * (KHO_TN_MIN_GAP_DAYS + 1);
            if (tnPool < needed) {
                warnings.push(`Thu Ngân: cần tối thiểu ~${needed} người (hiện có ${tnPool}) để giãn cách ${KHO_TN_MIN_GAP_DAYS} ngày/lần.`);
            }
        }

        return warnings;
    }, [numNam, numNu, specialShifts]);

    const handleSpecialShiftChange = (role: SpecialShiftRole, index: number, field: 'code' | 'count', value: string) => {
        const updatedRole = { ...specialShifts[role] };
        if (field === 'count') {
            updatedRole.shifts[index].count = parseInt(value, 10) || 1;
        } else {
            updatedRole.shifts[index].code = value;
        }
        setSpecialShifts(prev => ({ ...prev, [role]: updatedRole }));
    };

    const addSpecialShift = (role: SpecialShiftRole) => {
        const updatedRole = { ...specialShifts[role] };
        updatedRole.shifts.push({ code: '', count: 1 });
        setSpecialShifts(prev => ({ ...prev, [role]: updatedRole }));
    };

    const removeSpecialShift = (role: SpecialShiftRole, index: number) => {
        const updatedRole = { ...specialShifts[role] };
        updatedRole.shifts = updatedRole.shifts.filter((_, i) => i !== index);
        setSpecialShifts(prev => ({ ...prev, [role]: updatedRole }));
    };

    const moveSuggestionItem = (index: number, direction: 'left' | 'right') => {
        if (!suggestion) return;
        const newSuggestion = [...suggestion];
        const targetIndex = direction === 'left' ? index - 1 : index + 1;

        if (targetIndex >= 0 && targetIndex < newSuggestion.length) {
            [newSuggestion[index], newSuggestion[targetIndex]] = [newSuggestion[targetIndex], newSuggestion[index]];
            setSuggestion(newSuggestion);
        }
    };

    // --- Drag and Drop Handlers ---
    const handleDragStart = (e: React.DragEvent, index: number) => {
        setDraggedIndex(index);
        e.dataTransfer.effectAllowed = "move";
        // Ẩn bóng mờ mặc định của trình duyệt một chút để đẹp hơn (tuỳ chọn)
        e.dataTransfer.setData("text/plain", index.toString());
    };

    const handleDragOver = (e: React.DragEvent, index: number) => {
        e.preventDefault(); // Cần thiết để cho phép drop
        e.dataTransfer.dropEffect = "move";
    };

    const handleDrop = (e: React.DragEvent, targetIndex: number) => {
        e.preventDefault();
        if (draggedIndex === null || draggedIndex === targetIndex || !suggestion) return;

        const newSuggestion = [...suggestion];
        const itemToMove = newSuggestion[draggedIndex];

        // Xóa item ở vị trí cũ và chèn vào vị trí mới
        newSuggestion.splice(draggedIndex, 1);
        newSuggestion.splice(targetIndex, 0, itemToMove);

        setSuggestion(newSuggestion);
        setDraggedIndex(null);
    };

    const handleHourConfigChange = (slot: string, value: string) => {
        const numValue = parseFloat(value);
        if (!isNaN(numValue)) {
            setHourConfig(prev => ({ ...prev, [slot]: numValue }));
        }
    };

    const handleGenerate = useCallback(async () => {
        // KHÔNG xoá phương án đang hiện: AI hỏng (hết tiền, mạng, quá lâu) thì người dùng vẫn còn mẫu để Áp Dụng.
        setIsLoading(true);
        setError(null);

        const totalStaff = numNam + numNu;
        if (totalStaff <= 0) {
            setError('Cần nhập số nhân sự.');
            setIsLoading(false);
            return;
        }
        // Phương án tối ưu (thuật toán) để so — AI hay "sáng tạo" ra mẫu dư/thiếu, nên luôn đặt cạnh nhau.
        const reference = runOptimizer();
        setOptimized(reference);
        const hourText = SLOT_KEYS.map(k => `khung ${k} = ${hourConfig[k] ?? 0}h`).join(', ');
        const reqText = SLOT_KEYS.map(k => `khung ${k}: ${slotRequirements[k] || 0} người`).join('; ');
        const roleText = Object.entries(roleMinimums).map(([code, n]) => `${n} mục "${code}"`).join(', ') || 'không có';
        const objective = mode === 'match'
            ? 'Số mục chứa mỗi khung PHẢI ≥ Yêu cầu của khung đó, và DƯ CÀNG ÍT CÀNG TỐT (không lấp thêm giờ công khi đã đủ).'
            : `Số mục chứa mỗi khung PHẢI ≥ Yêu cầu; dùng thêm giờ công tới gần ${maxHours}h/người/tháng, phần dư chia THEO TỈ LỆ Yêu cầu các khung.`;
        const prompt = `Bạn là chuyên gia xếp ca cho siêu thị điện máy. Hãy tạo MẪU CA XOAY cho bộ phận "${departmentName}" có ${totalStaff} nhân viên (Nam ${numNam}, Nữ ${numNu}).

CÁCH HỆ THỐNG DÙNG MẪU (quan trọng): mẫu có ĐÚNG ${totalStaff} mục; ngày d nhân viên thứ i làm mục (i + d) mod ${totalStaff}. Vì vậy MỖI NGÀY MỖI MỤC CÓ ĐÚNG 1 NGƯỜI, và số người có mặt ở khung k = số mục có chứa chữ số k.
Khung giờ và giờ công: ${hourText}. Mã ca là chuỗi chữ số khung, vd "123" = 08:00–15:00.
Yêu cầu số người có mặt mỗi ngày: ${reqText}.${expectedAbsent > 0 ? ` Mỗi ngày dự kiến ${expectedAbsent} người nghỉ — cần dư đúng chừng ấy để ngày có người nghỉ vẫn đủ.` : ''}

MỤC TIÊU theo thứ tự ưu tiên:
1. ${objective}
2. Giờ công trung bình mỗi người/tháng (30 ngày) ≤ ${maxHours}h.
3. Bắt buộc có ít nhất: ${roleText} (để gán Kho/Thu Ngân/Giao Hàng mà không làm lệch số người).
4. Chỉ dùng các mã: ${allowedCodeList.join(', ')}. TUYỆT ĐỐI KHÔNG dùng "OFF" (ngày nghỉ hệ thống tự xử lý).
5. Thứ tự các mục: một người đi qua các mục liền nhau theo ngày, nên tránh mục kết thúc 21:30 ngay trước mục bắt đầu 08:00 (nghỉ < 12 tiếng), xen kẽ ca sáng/chiều.

Trả về JSON đúng định dạng: {"ca_xoay": ["mã ca", ...]} với đúng ${totalStaff} phần tử.`;

        // AI hỏng / trả mẫu sai → hiện phương án tính toán (không cần AI) để vẫn dùng được.
        const showReference = () => {
            if (reference.pattern.length === 0) return;
            setSuggestion(reference.pattern);
            setSource('quick');
            setFeasibilityWarnings([...reference.warnings, ...checkFeasibility(reference.pattern)]);
        };
        try {
            const caXoay = await suggestShiftPattern(functions, prompt);
            const validPattern = validateSuggestion(caXoay);
            if (validPattern.length === 0) { showReference(); return; }
            setSuggestion(validPattern);
            setSource('ai');
            setFeasibilityWarnings(checkFeasibility(validPattern));
        } catch (e: unknown) {
            console.error(e);
            setError(moTaLoiGoiAi(e));
            showReference();
        } finally {
            setIsLoading(false);
        }
    }, [functions, departmentName, numNam, numNu, maxHours, slotRequirements, hourConfig, roleMinimums, mode, expectedAbsent, allowedCodeList, runOptimizer, validateSuggestion, checkFeasibility]);

    const handleGenerateDeterministic = useCallback(() => {
        setError(null);
        setSuggestion(null);
        setFeasibilityWarnings([]);
        if (numNam + numNu <= 0 || allowedCodeList.length === 0) {
            setError('Cần nhập số nhân sự và danh sách ca thường dùng.');
            return;
        }
        const result = runOptimizer();
        setOptimized(result);
        if (result.pattern.length === 0) {
            setError(result.warnings[0] || 'Không thể sinh mẫu ca — kiểm tra lại danh sách ca thường dùng.');
            return;
        }
        setSuggestion(result.pattern);
        setSource('quick');
        setFeasibilityWarnings([...result.warnings, ...checkFeasibility(result.pattern)]);
    }, [numNam, numNu, allowedCodeList, runOptimizer, checkFeasibility]);

    // Mở hộp là tính ngay mẫu khớp Yêu cầu (vài chục ms) — người dùng thấy bảng Yêu cầu/Dự kiến tức thì; đổi mục tiêu hoặc dự phòng
    // người nghỉ thì tính lại (trừ khi đang xem kết quả AI). Sửa các ô khác thì bấm "Tính lại mẫu".
    const generateRef = useRef(handleGenerateDeterministic);
    generateRef.current = handleGenerateDeterministic;
    const sourceRef = useRef(source);
    sourceRef.current = source;
    useEffect(() => {
        if (sourceRef.current !== 'ai') generateRef.current();
    }, [mode, expectedAbsent]);

    /** AI lệch Yêu cầu nhiều hơn phương án tối ưu → nói rõ và cho đổi sang phương án tối ưu bằng 1 lần bấm. */
    const aiWorseThanOptimized = source === 'ai' && evaluation && optimized?.evaluation
        && (evaluation.personSlotsUnder > optimized.evaluation.personSlotsUnder
            || (evaluation.personSlotsUnder === optimized.evaluation.personSlotsUnder && evaluation.personSlotsOver > optimized.evaluation.personSlotsOver));

    const renderSpecialShiftConfig = (role: SpecialShiftRole, title: string) => (
        <div className="p-3 bg-white dark:bg-slate-800 rounded-control border border-slate-200 dark:border-slate-700">
            <h4 className="font-bold text-slate-700 dark:text-slate-300 mb-2">{title}</h4>
            <div className="mb-2">
                <label htmlFor={`ai-gioi-tinh-${role}`} className="text-xs font-medium text-slate-600 dark:text-slate-400">Giới tính:</label>
                <Select
                    id={`ai-gioi-tinh-${role}`}
                    value={specialShifts[role].gender}
                    onChange={(e) => setSpecialShifts(prev => ({ ...prev, [role]: { ...prev[role], gender: e.target.value as 'Nam' | 'Nu' | 'All' } }))}
                    className="mt-1"
                >
                    <option value="All">Không yêu cầu</option>
                    <option value="Nam">Chỉ Nam</option>
                    <option value="Nu">Chỉ Nữ</option>
                </Select>
            </div>
            <div className="space-y-2">
                {specialShifts[role].shifts.map((shift, index) => (
                    <div key={index} className="flex items-center gap-2">
                        <div className="flex-1 min-w-0"><Input type="text" value={shift.code} onChange={e => handleSpecialShiftChange(role, index, 'code', e.target.value)} placeholder="Mã ca" aria-label={`Mã ca ${title} ${index + 1}`} /></div>
                        <div className="flex-1 min-w-0"><Input type="number" inputMode="decimal" value={shift.count} onChange={e => handleSpecialShiftChange(role, index, 'count', e.target.value)} min="1" aria-label={`Số người ca ${title} ${index + 1}`} /></div>
                        <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => removeSpecialShift(role, index)}
                            icon="delete"
                            aria-label="Xóa ca"
                            className="text-rose-500 hover:text-rose-700 hover:bg-rose-50 h-[var(--btn-height-icon)] w-[var(--btn-height-icon)]"
                        />
                    </div>
                ))}
            </div>
            <Button variant="inline-link" onClick={() => addSpecialShift(role)} className="mt-2 text-xs font-semibold">+ Thêm ca</Button>
        </div>
    );

    return (
        <Modal panelClassName="phanca-root"
            isOpen
            onClose={onClose}
            zIndex="z-[70]"
            maxWidth="xl"
            title={<>Gợi Ý Ca Xoay cho <span className="text-sky-600 dark:text-sky-400">{departmentName}</span></>}
            footer={
                <div className="flex justify-end gap-3">
                    <Button variant="secondary" onClick={onClose}>Hủy</Button>
                    <Button variant="secondary" onClick={handleGenerate} isLoading={isLoading}>Hỏi AI</Button>
                    <Button variant="secondary" onClick={handleGenerateDeterministic}>Tính lại mẫu</Button>
                    <Button
                        onClick={() => suggestion && onApply(suggestion)}
                        disabled={!suggestion || isLoading}
                        className="bg-emerald-600 hover:bg-emerald-700"
                    >
                        Áp Dụng
                    </Button>
                </div>
            }
        >
            <div className="modal-bleed p-5 bg-slate-50 dark:bg-slate-900/40">
                <p className="text-xs text-slate-500 italic mb-3">
                    Gợi ý tạo <strong>mẫu ca xoay</strong> dài đúng số nhân viên của bộ phận: mỗi ngày mỗi mục đúng 1 người, nên số người mỗi khung
                    giờ trong lịch sẽ <strong>bằng đúng cột "Dự kiến"</strong> bên dưới (trừ ngày có người nghỉ). Ai làm Giao Hàng/Kho/Thu Ngân ngày nào
                    vẫn do thuật toán phân ca gán khi tạo lại lịch.
                </p>
                <div className="mb-4 flex flex-col lg:flex-row lg:items-end gap-3">
                    <div className="min-w-0">
                        <span className="block text-sm font-bold text-slate-700 mb-1">Mục tiêu</span>
                        <Tabs
                            variant="segment" size="sm" activeId={mode}
                            onChange={(id) => setMode(id as PatternMode)}
                            items={[{ id: 'match', label: 'Khớp yêu cầu (ít dư nhất)' }, { id: 'hours', label: 'Dùng đủ giờ công' }]}
                        />
                    </div>
                    <div className="w-full lg:w-56">
                        <label htmlFor="ai-du-phong-nghi" className="block text-sm font-bold text-slate-700 mb-1">Dự phòng người nghỉ/ngày</label>
                        <Input id="ai-du-phong-nghi" type="number" inputMode="numeric" min="0" value={expectedAbsent}
                            onChange={e => setExpectedAbsent(Math.max(0, parseInt(e.target.value, 10) || 0))} />
                    </div>
                    <p className="text-xs text-slate-500 lg:pb-2 lg:flex-1">
                        {mode === 'match'
                            ? 'Đủ Yêu cầu mọi khung với ít người dư nhất — giờ công mỗi người thấp hơn trần nếu bộ phận đông người.'
                            : `Đủ Yêu cầu và dùng giờ công tới gần ${maxHours}h/người; phần dư chia theo tỉ lệ Yêu cầu các khung.`}
                    </p>
                </div>
                {(isLoading || error || suggestion) && (
                    <div className="mb-4 p-4 bg-white dark:bg-slate-800 rounded-control border border-slate-200 dark:border-slate-700">
                        <h3 className="font-bold text-[17px] text-center mb-2 text-slate-800 leading-7">
                            {source === 'ai' ? 'Kết quả từ AI' : 'Kết quả gợi ý'}
                        </h3>
                        {isLoading && <div className="flex justify-center items-center p-4"><div className="spinner !w-8 !h-8 !border-4"></div></div>}
                        {error && <div className="p-3 bg-rose-100 dark:bg-rose-900/30 text-rose-700 dark:text-rose-400 rounded text-center">{error}</div>}
                        {suggestion && (
                            <div>
                                <p className="text-sm text-slate-600 mb-2 text-center">Mẫu {suggestion.length} mục cho {totalStaff} nhân viên (kéo thả để sắp xếp):</p>
                                <div className="flex flex-wrap gap-2 justify-center items-center bg-slate-100 dark:bg-slate-900/60 p-4 rounded min-h-[60px]">
                                    {suggestion.map((s, i) => (
                                        <div
                                            key={i}
                                            className={`group relative flex items-center transition-all duration-200 ${draggedIndex === i ? 'opacity-50 scale-95' : 'opacity-100'}`}
                                            draggable
                                            onDragStart={(e) => handleDragStart(e, i)}
                                            onDragOver={(e) => handleDragOver(e, i)}
                                            onDrop={(e) => handleDrop(e, i)}
                                        >
                                             {i > 0 && (
                                                <Button
                                                    variant="ghost"
                                                    size="icon"
                                                    onClick={() => moveSuggestionItem(i, 'left')}
                                                    icon="back"
                                                    className="h-6 w-6 opacity-100 lg:opacity-0 lg:group-hover:opacity-100 absolute -left-2 z-10 text-slate-400 hover:text-sky-600"
                                                    title="Di chuyển sang trái"
                                                    aria-label="Di chuyển sang trái"
                                                />
                                            )}
                                            <span className="bg-sky-100 dark:bg-sky-900/40 text-sky-800 dark:text-sky-300 font-mono font-bold px-3 py-1.5 rounded shadow-sm border border-sky-200 dark:border-sky-800 cursor-grab active:cursor-grabbing hover:bg-sky-200 dark:hover:bg-sky-900/60 transition-colors select-none">
                                                {s}
                                            </span>
                                             {i < suggestion.length - 1 && (
                                                <Button
                                                    variant="ghost"
                                                    size="icon"
                                                    onClick={() => moveSuggestionItem(i, 'right')}
                                                    icon="next"
                                                    className="h-6 w-6 opacity-100 lg:opacity-0 lg:group-hover:opacity-100 absolute -right-2 z-10 text-slate-400 hover:text-sky-600"
                                                    title="Di chuyển sang phải"
                                                    aria-label="Di chuyển sang phải"
                                                />
                                            )}
                                        </div>
                                    ))}
                                </div>
                                <div className="text-center mt-2 text-xs text-slate-500 dark:text-slate-400 italic">Mẹo: Kéo thả các ô màu xanh để thay đổi thứ tự</div>

                                {evaluation && (
                                    <div className="mt-3 overflow-x-auto">
                                        <table className="w-full border-collapse text-sm tabular-nums" data-testid="du-kien-ca-xoay">
                                            <thead>
                                                <tr>
                                                    <th className="border border-slate-200 bg-slate-50 px-2 py-1 text-left text-[11px] font-bold uppercase tracking-wider text-slate-500">Khung</th>
                                                    {evaluation.perSlot.map(r => (
                                                        <th key={r.slot} className="border border-slate-200 bg-slate-50 px-2 py-1 text-center text-[11px] font-bold uppercase tracking-wider text-slate-500">Ca {r.slot}</th>
                                                    ))}
                                                </tr>
                                            </thead>
                                            <tbody>
                                                <tr>
                                                    <td className="border border-slate-200 px-2 py-1 font-semibold text-slate-600">Yêu cầu</td>
                                                    {evaluation.perSlot.map(r => <td key={r.slot} className="border border-slate-200 px-2 py-1 text-center font-bold text-slate-700">{r.required}</td>)}
                                                </tr>
                                                <tr>
                                                    <td className="border border-slate-200 px-2 py-1 font-semibold text-slate-600">Dự kiến/ngày</td>
                                                    {evaluation.perSlot.map(r => {
                                                        const tone = r.min < r.required ? 'text-rose-600 bg-rose-50/60' : r.max > r.required ? 'text-amber-600 bg-amber-50/60' : 'text-emerald-600';
                                                        return (
                                                            <td key={r.slot} className={`border border-slate-200 px-2 py-1 text-center font-black ${tone}`}>
                                                                {r.min === r.max ? r.min : `${r.min}–${r.max}`}
                                                            </td>
                                                        );
                                                    })}
                                                </tr>
                                            </tbody>
                                        </table>
                                        <p className="mt-2 text-xs text-slate-600">
                                            Giờ công mỗi người/tháng: <strong>{evaluation.hoursPerPerson.min === evaluation.hoursPerPerson.max ? evaluation.hoursPerPerson.avg : `${evaluation.hoursPerPerson.min}–${evaluation.hoursPerPerson.max}`}h</strong> (tháng {days} ngày, trần {maxHours}h, chưa trừ ngày nghỉ; ai nhận ca Giao hàng/Kho/Thu Ngân dài hơn sẽ lệch thêm vài giờ)
                                            {' · '}Dư {Math.round(evaluation.personSlotsOver / days * 10) / 10} · thiếu {Math.round(evaluation.personSlotsUnder / days * 10) / 10} người·khung/ngày
                                            {evaluation.shortRestTransitions > 0 ? ` · ${evaluation.shortRestTransitions} chỗ nghỉ < 12 tiếng giữa 2 ngày` : ''}
                                        </p>
                                    </div>
                                )}

                                {aiWorseThanOptimized && optimized && (
                                    <div className="mt-3 p-3 bg-amber-50 border border-amber-200 rounded-control text-xs text-amber-800">
                                        Gợi ý AI lệch Yêu cầu nhiều hơn phương án tính toán
                                        (AI: dư {Math.round((evaluation?.personSlotsOver ?? 0) / days * 10) / 10}, thiếu {Math.round((evaluation?.personSlotsUnder ?? 0) / days * 10) / 10};
                                        tính toán: dư {Math.round((optimized.evaluation?.personSlotsOver ?? 0) / days * 10) / 10}, thiếu {Math.round((optimized.evaluation?.personSlotsUnder ?? 0) / days * 10) / 10} người·khung/ngày).
                                        <Button variant="inline-link" className="ml-1 text-xs font-semibold" onClick={() => { setSuggestion(optimized.pattern); setSource('quick'); setFeasibilityWarnings([...optimized.warnings, ...checkFeasibility(optimized.pattern)]); }}>
                                            Dùng phương án tính toán
                                        </Button>
                                    </div>
                                )}

                                {feasibilityWarnings.length > 0 && (
                                    <div className="mt-3 p-3 bg-amber-50 border border-amber-200 rounded-control">
                                        <h4 className="text-xs font-black uppercase tracking-wider text-amber-700 mb-1.5">Lưu ý</h4>
                                        <ul className="list-disc list-inside space-y-1 text-xs text-amber-800">
                                            {feasibilityWarnings.map((w, i) => <li key={i}>{w}</li>)}
                                        </ul>
                                    </div>
                                )}
                                {optimized?.overCapAlternative && source === 'quick' && (
                                    <div className="mt-2 text-xs text-slate-600">
                                        <Button variant="inline-link" className="text-xs font-semibold" onClick={() => setSuggestion(optimized.overCapAlternative!.pattern)}>
                                            Xem phương án đủ Yêu cầu (vượt trần: ~{Math.round(optimized.overCapAlternative.evaluation.hoursPerPerson.avg)}h/người)
                                        </Button>
                                    </div>
                                )}
                            </div>
                        )}
                    </div>
                )}
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                    {/* Column 1: Special Shifts */}
                    <div className="space-y-4">
                        {renderSpecialShiftConfig('kho', 'Kho')}
                        {renderSpecialShiftConfig('tn', 'Thu Ngân')}
                        {renderSpecialShiftConfig('gh', 'Giao Hàng')}
                    </div>
                    {/* Column 2: General Config */}
                    <div className="space-y-4">
                        <div className="p-3 bg-white dark:bg-slate-800 rounded-control border border-slate-200 dark:border-slate-700">
                            <label htmlFor="ai-gio-cong-max" className="block text-sm font-bold text-slate-700 dark:text-slate-300 mb-1">Giờ công MAX/tháng</label>
                            <Input id="ai-gio-cong-max" type="number" inputMode="decimal" value={maxHours} onChange={e => setMaxHours(parseInt(e.target.value))} />
                        </div>
                        <div className="p-3 bg-white dark:bg-slate-800 rounded-control border border-slate-200 dark:border-slate-700">
                            <label className="block text-sm font-bold text-slate-700 dark:text-slate-300 mb-1">Số lượng nhân sự Nam/Nữ</label>
                            <div className="flex gap-2">
                                 <div className="flex-1 min-w-0"><Input type="number" inputMode="decimal" value={numNam} onChange={e => setNumNam(parseInt(e.target.value))} placeholder="Nam" title="Nam" aria-label="Số nhân sự Nam" /></div>
                                 <div className="flex-1 min-w-0"><Input type="number" inputMode="decimal" value={numNu} onChange={e => setNumNu(parseInt(e.target.value))} placeholder="Nữ" title="Nữ" aria-label="Số nhân sự Nữ" /></div>
                            </div>
                        </div>

                        {/* Bảng Quy Đổi Giờ Công */}
                        <div className="p-3 bg-white dark:bg-slate-800 rounded-control border border-slate-200 dark:border-slate-700">
                            <h4 className="font-bold text-slate-700 dark:text-slate-300 mb-2">Bảng Quy Đổi Giờ Công</h4>
                            <div className="grid grid-cols-3 gap-2">
                                {['1', '2', '3', '4', '5', '6'].map(slot => (
                                    <div key={slot}>
                                        <label className="text-xs font-medium text-slate-600 dark:text-slate-400 block">Ca {slot}</label>
                                        <div className="flex items-center">
                                            <Input
                                                type="number" inputMode="decimal"
                                                value={hourConfig[slot]}
                                                onChange={(e) => handleHourConfigChange(slot, e.target.value)}
                                                aria-label={`Giờ công ca ${slot}`}
                                                step="0.5"
                                            />
                                            <span className="ml-1 text-xs text-slate-500 dark:text-slate-400">h</span>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </div>

                        <div className="p-3 bg-white dark:bg-slate-800 rounded-control border border-slate-200 dark:border-slate-700">
                            <label htmlFor="ai-ca-thuong-dung" className="block text-sm font-bold text-slate-700 dark:text-slate-300 mb-1">Ca thường dùng (cách nhau bởi dấu phẩy)</label>
                            <Textarea id="ai-ca-thuong-dung" value={commonShifts} onChange={e => setCommonShifts(e.target.value)} rows={3} />
                        </div>
                    </div>
                    {/* Column 3: Slot Requirements */}
                    <div className="p-3 bg-white dark:bg-slate-800 rounded-control border border-slate-200 dark:border-slate-700">
                         <h4 className="font-bold text-slate-700 dark:text-slate-300 mb-2">Yêu cầu nhân sự tối thiểu/ca</h4>
                         <div className="grid grid-cols-2 gap-3">
                            {Object.keys(slotRequirements).map(slot => (
                                <div key={slot}>
                                    <label htmlFor={`ai-yeu-cau-ca-${slot}`} className="text-sm font-medium text-slate-600 dark:text-slate-400">Ca {slot}</label>
                                    <Input
                                        id={`ai-yeu-cau-ca-${slot}`}
                                        type="number" inputMode="decimal"
                                        value={slotRequirements[slot as keyof DailyRequirements]}
                                        onChange={e => setSlotRequirements(prev => ({...prev, [slot]: parseInt(e.target.value)}))}
                                        className="mt-1"
                                    />
                                </div>
                            ))}
                         </div>
                    </div>
                </div>

            </div>
        </Modal>
    );
};

export default AiSuggestPatternModal;
