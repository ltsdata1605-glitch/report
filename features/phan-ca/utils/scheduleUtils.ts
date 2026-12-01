
import { StaffMember, StaffStats, ScheduleConfig, ScheduleTargets, BusySchedule, EditShiftModalInfo, ScheduleInfo, SolutionAction, BalancingFeedback, MonthlyStats } from '../types';
import { HOURS_CONFIG, KHO_TN_MIN_GAP_DAYS, GH_MIN_GAP_DAYS } from '../constants';
import { suggestRotationPattern } from './patternOptimizer';
import { genderAllowedForRole, roleGenderRule, type RoleGenderRules, type SpecialRoleTag } from './rules';

export const calculateTotalHours = (staff: StaffMember): number => {
    let total = 0;
    staff.schedule.forEach(info => {
        if (info && info.shift && info.shift !== 'OFF') {
            const cleanStr = info.shift.replace(/[^0-9]/g, '');
            for (const char of cleanStr) {
                if (HOURS_CONFIG[char]) total += HOURS_CONFIG[char];
            }
        }
    });
    return total;
};

export const calculateSpecialHours = (staff: StaffMember, includeTn: boolean = true): number => {
    let total = 0;
    staff.schedule.forEach(info => {
        if (info && info.role && (info.role.includes('(GH)') || info.role.includes('(Kho)') || (includeTn && info.role.includes('(TN)')))) {
            const cleanStr = info.shift.replace(/[^0-9]/g, '');
            for (const char of cleanStr) {
                if (HOURS_CONFIG[char]) total += HOURS_CONFIG[char];
            }
            if (info.addedWeekendShifts) {
                for (const char of info.addedWeekendShifts) {
                    if (HOURS_CONFIG[char]) total -= HOURS_CONFIG[char];
                }
            }
        }
    });
    return total;
};

export const calculateNormalHours = (staff: StaffMember): number => {
    let total = 0;
    staff.schedule.forEach(info => {
        if (info && info.role && info.role !== 'OFF') {
            if (!info.role.includes('(')) {
                const cleanStr = info.shift.replace(/[^0-9]/g, '');
                for (const char of cleanStr) {
                    if (HOURS_CONFIG[char]) total += HOURS_CONFIG[char];
                }
            } else {
                if (info.addedWeekendShifts) {
                    for (const char of info.addedWeekendShifts) {
                        if (HOURS_CONFIG[char]) total += HOURS_CONFIG[char];
                    }
                }
            }
        }
    });
    return total;
};

export const calculateGhHours = (staff: StaffMember): number => {
    let total = 0;
    staff.schedule.forEach(info => {
        if (info && info.role && info.role.includes('(GH)')) {
            const cleanStr = info.shift.replace(/[^0-9]/g, '');
            for (const char of cleanStr) {
                if (HOURS_CONFIG[char]) total += HOURS_CONFIG[char];
            }
            if (info.addedWeekendShifts) {
                for (const char of info.addedWeekendShifts) {
                    if (HOURS_CONFIG[char]) total -= HOURS_CONFIG[char];
                }
            }
        }
    });
    return total;
};

export const calculateKhoHours = (staff: StaffMember): number => {
    let total = 0;
    staff.schedule.forEach(info => {
        if (info && info.role && info.role.includes('(Kho)')) {
            const cleanStr = info.shift.replace(/[^0-9]/g, '');
            for (const char of cleanStr) {
                if (HOURS_CONFIG[char]) total += HOURS_CONFIG[char];
            }
            if (info.addedWeekendShifts) {
                for (const char of info.addedWeekendShifts) {
                    if (HOURS_CONFIG[char]) total -= HOURS_CONFIG[char];
                }
            }
        }
    });
    return total;
};

export const calculateTnHours = (staff: StaffMember): number => {
    let total = 0;
    staff.schedule.forEach(info => {
        if (info && info.role && info.role.includes('(TN)')) {
            const cleanStr = info.shift.replace(/[^0-9]/g, '');
            for (const char of cleanStr) {
                if (HOURS_CONFIG[char]) total += HOURS_CONFIG[char];
            }
            if (info.addedWeekendShifts) {
                for (const char of info.addedWeekendShifts) {
                    if (HOURS_CONFIG[char]) total -= HOURS_CONFIG[char];
                }
            }
        }
    });
    return total;
};

export const recalculateStatsForStaff = (staff: StaffMember): StaffStats => {
  const newStats: StaffStats = {
    gh: 0, kho: 0, tn: 0, offDays: 0,
    swapCount: staff.stats.swapCount,
  };
  staff.schedule.forEach(info => {
    if (info) {
      if (info.role.includes('(GH)')) newStats.gh++;
      if (info.role.includes('(Kho)')) newStats.kho++;
      if (info.role.includes('(TN)')) newStats.tn++;
      if (info.role === 'OFF') newStats.offDays++;
    }
  });
  return newStats;
};

/**
 * Thuật toán Cân bằng SBH Đa tầng (Refined version)
 * Cập nhật mới: Ưu tiên cân bằng công bằng vào cuối tuần (Sales Protection)
 */
export const autoRefineSchedule = (
    staffList: StaffMember[],
    config: ScheduleConfig,
    targets?: ScheduleTargets,
    busySchedule: BusySchedule = {},
    rules?: Partial<RoleGenderRules>,
): StaffMember[] => {
    let refinedList = structuredClone(staffList);
    const includeTn = config.includeTn !== undefined ? config.includeTn : true;
    // Điều kiện giới tính của từng vai trò (Quy tắc GH/Kho/TN: Chỉ Nam / Chỉ Nữ / Không yêu cầu). Trước 2026-12-01 các bước dưới
    // KHÔNG nhận quy tắc: GH viết cứng "Nam", TN không kiểm gì → chọn TN "Chỉ Nữ" vẫn bị đổi sang Nam (đo: 10–30 ca/tháng).
    // Mọi chỗ trao vai trò cho người khác phải qua genderFits. Không truyền `rules` → như mặc định (GH Nam, Kho/TN không yêu cầu).
    const genderFits = (roleTag: string | undefined, staff: StaffMember) =>
        !roleTag || !['GH', 'Kho', 'TN'].includes(roleTag) || genderAllowedForRole(rules, roleTag as SpecialRoleTag, staff.gender);
    
    // Fix: Mở rộng phạm vi cân bằng cho tất cả nhân viên vận hành (giống logic lúc phân ca)
    // Thay vì chỉ lọc "All In One", ta lọc loại trừ các bộ phận quản lý/tiếp đón
    const allInOneStaff = refinedList.filter((s: StaffMember) => 
        !s.department.toLowerCase().includes('quản lý') && 
        !s.department.toLowerCase().includes('trưởng ca') &&
        !s.department.toLowerCase().includes('tiếp đón') &&
        !s.department.toLowerCase().includes('kế toán')
    );
    
    if (allInOneStaff.length < 2) return refinedList;

    const { year, month, startDay, duration } = config;

    // Cache thứ-trong-tuần (0=CN...6=T7) cho toàn bộ chu kỳ — tính 1 lần duy nhất thay vì
    // gọi lại `new Date(...).getDay()` hàng chục nghìn lần rải rác trong các vòng lặp lồng
    // nhau bên dưới (mỗi pass × mỗi cặp nhân viên × mỗi ngày).
    const dayOfWeekCache: number[] = [];
    for (let d = 1; d <= duration; d++) {
        dayOfWeekCache[d] = new Date(year, month - 1, startDay + d - 1).getDay();
    }
    const isWeekendDay = (d: number) => dayOfWeekCache[d] === 0 || dayOfWeekCache[d] === 6;

    const refreshAllStats = () => {
        refinedList.forEach((s: StaffMember) => { s.stats = recalculateStatsForStaff(s); });
    };

    // Helper: Kiểm tra xem ca làm việc có phải là ca đặc biệt (SBH) không
    const isSpecial = (s: ScheduleInfo | null) => s && (s.role.includes('(GH)') || s.role.includes('(Kho)') || s.role.includes('(TN)'));
    const MIN_GAP = KHO_TN_MIN_GAP_DAYS; // Kho/TN: yêu cầu cách ít nhất 2 ngày
    const GH_MIN_GAP = GH_MIN_GAP_DAYS; // Giao Hàng: cách ít nhất 6 ngày kể từ lần GH gần nhất (~1 tuần/lần, tính rolling để không dồn cục ở ranh giới tuần lịch)

    // Helper: Kiểm tra xem nếu đặt một ca Special vào ngày dayIdx thì có an toàn không (có vi phạm khoảng cách không)
    // ignoreDayIdx: Bỏ qua ngày này khi kiểm tra (dùng khi chúng ta đang định di chuyển ca từ ignoreDayIdx sang dayIdx)
    // roleTag: loại ca đặc biệt SẼ được đặt vào dayIdx ('GH'|'Kho'|'TN') — dùng để áp riêng khoảng cách 6 ngày cho GH
    // Hoán đổi ô lịch giữa 2 người cùng ngày chỉ hợp lệ khi MỖI người nhận mã ca hợp lịch bận của mình (2026-12-01: các bước
    // cân bằng dưới đây trước đây không kiểm → đo được người báo bận chiều vẫn nhận "456 (TN)", bận sáng nhận "123 (Kho)").
    const codeFitsBusy = (staff: StaffMember, dayIdx: number, code: string | undefined) => {
        if (!code || code === 'OFF') return true;
        const busy = busySchedule[staff.id]?.[dayIdx];
        if (busy === 'off') return false;
        if (busy === 'morning' && /[123]/.test(code)) return false;
        if (busy === 'afternoon' && /[456]/.test(code)) return false;
        return true;
    };
    const swapFitsBusy = (a: StaffMember, b: StaffMember, dayIdx: number) =>
        codeFitsBusy(a, dayIdx, b.schedule[dayIdx]?.shift) && codeFitsBusy(b, dayIdx, a.schedule[dayIdx]?.shift);

    const isSafeForSpecial = (staff: StaffMember, dayIdx: number, ignoreDayIdx?: number, roleTag?: string) => {
        // Ràng buộc tuyệt đối: Ngày hôm trước đã làm ca GH thì hôm nay không làm ca đặc biệt
        if (dayIdx - 1 >= 1 && dayIdx - 1 !== ignoreDayIdx && staff.schedule[dayIdx - 1]?.role.includes('(GH)')) return false;

        if (roleTag === 'GH') {
            // Giao Hàng: chỉ cần cách lần GH gần nhất của CHÍNH người đó >= 6 ngày
            // (không tính các ca đặc biệt khác như Kho/TN — chúng có khoảng cách riêng)
            for (let k = 1; k <= GH_MIN_GAP; k++) {
                const prev = staff.schedule[dayIdx - k];
                const next = staff.schedule[dayIdx + k];
                if (dayIdx - k !== ignoreDayIdx && prev?.role.includes('(GH)')) return false;
                if (dayIdx + k !== ignoreDayIdx && next?.role.includes('(GH)')) return false;
            }
            return true;
        }

        // Không làm ca đặc biệt 2 ngày liên tiếp nhau (cách ít nhất 1 ngày)
        const prev = staff.schedule[dayIdx - 1];
        const next = staff.schedule[dayIdx + 1];
        if (dayIdx - 1 !== ignoreDayIdx && isSpecial(prev)) return false;
        if (dayIdx + 1 !== ignoreDayIdx && isSpecial(next)) return false;

        // Cách ca CÙNG LOẠI ít nhất MIN_GAP (2 ngày)
        if (roleTag) {
            for (let k = 1; k <= MIN_GAP; k++) {
                const p = staff.schedule[dayIdx - k];
                const n = staff.schedule[dayIdx + k];
                if (dayIdx - k !== ignoreDayIdx && p?.role.includes(`(${roleTag})`)) return false;
                if (dayIdx + k !== ignoreDayIdx && n?.role.includes(`(${roleTag})`)) return false;
            }
        }
        return true;
    };

    const hasWeekendGh = (s: StaffMember) => {
        for (let d = 1; d <= duration; d++) {
            if (isWeekendDay(d) && s.schedule[d]?.role.includes('(GH)')) {
                return true;
            }
        }
        return false;
    };

    // Helper: Kiểm tra xem nếu đặt một ca KHO vào ngày dayIdx thì có an toàn không
    const isSafeForKho = (staff: StaffMember, dayIdx: number, ignoreDayIdx?: number) => {
        // Ràng buộc tuyệt đối: Ngày hôm trước đã làm ca GH thì hôm nay không làm ca đặc biệt
        if (dayIdx - 1 >= 1 && dayIdx - 1 !== ignoreDayIdx && staff.schedule[dayIdx - 1]?.role.includes('(GH)')) return false;

        // Ràng buộc tuyệt đối: Nam có ca GH cuối tuần thì không được làm Kho cuối tuần
        const day = dayOfWeekCache[dayIdx];
        if (staff.gender === 'Nam' && (day === 0 || day === 6)) {
            if (hasWeekendGh(staff)) return false;
        }

        // Khoảng cách KHO ít nhất 2 ngày
        for (let k = 1; k <= 2; k++) {
            const prev = staff.schedule[dayIdx - k];
            const next = staff.schedule[dayIdx + k];
            if (dayIdx - k !== ignoreDayIdx && prev?.role.includes('(Kho)')) return false;
            if (dayIdx + k !== ignoreDayIdx && next?.role.includes('(Kho)')) return false;
        }
        
        // Không sắp ca kho liên tục rơi vào thứ 7 và chủ nhật (của cùng 1 tuần/cuối tuần)
        if (day === 6) { // Thứ 7
            const sun = staff.schedule[dayIdx + 1];
            if (dayIdx + 1 !== ignoreDayIdx && sun?.role.includes('(Kho)')) return false;
        } else if (day === 0) { // Chủ nhật
            const sat = staff.schedule[dayIdx - 1];
            if (dayIdx - 1 !== ignoreDayIdx && sat?.role.includes('(Kho)')) return false;
        }
        return true;
    };

    /**
     * BƯỚC 1 & 2: CÂN BẰNG SỐ LƯỢNG (QUANTITY BALANCING)
     * Đảm bảo tổng số ca GH/Kho/TN của mọi người là ngang nhau.
     */
    // Trả về true nếu có ít nhất 1 lần đổi ca xảy ra — dùng để biết bước "chốt hạ" ở cuối có
    // thực sự làm thay đổi gì không, tránh chạy lại cân bằng SBH (tốn kém) một cách vô ích.
    const balanceSpecificRole = (roleTag: 'GH' | 'Kho' | 'TN', targetGender: 'Nam' | 'Nu' | 'All'): boolean => {
        const statKey = roleTag.toLowerCase() as keyof StaffStats;
        const candidates = allInOneStaff.filter((s: StaffMember) => (targetGender === 'All' || s.gender === targetGender) && genderFits(roleTag, s));

        if (candidates.length < 2) return false;

        let anySwapped = false;

        // Tăng số vòng lặp để tìm kiếm sâu hơn
        for (let pass = 0; pass < 30; pass++) {
            refreshAllStats();
            candidates.sort((a, b) => b.stats[statKey] - a.stats[statKey]);

            const high = candidates[0];
            const low = candidates[candidates.length - 1];

            // Chấp nhận chênh lệch tối đa 1 ca.
            if (high.stats[statKey] - low.stats[statKey] <= 1) break;

            let swapped = false;

            // Duyệt ngẫu nhiên hoặc từ đầu để tránh dồn cục
            const days = Array.from({length: duration}, (_, i) => i + 1);

            // 1. Cố gắng đổi ca giữ nguyên shift
            for (const d of days) {
                const hSched = high.schedule[d];
                const lSched = low.schedule[d];

                if (
                    hSched && hSched.role.includes(`(${roleTag})`) &&
                    lSched && !lSched.role.includes('(') && lSched.role !== 'OFF' &&
                    hSched.shift === lSched.shift
                ) {
                    const maxAllowed = targets ? (targets[statKey as keyof ScheduleTargets] as number || Infinity) : Infinity;
                    const isForced = high.stats[statKey] > maxAllowed;
                    
                    const isSafe = roleTag === 'Kho' ? isSafeForKho(low, d) : isSafeForSpecial(low, d, undefined, roleTag);
                    if (roleTag === 'Kho' && !isSafe) continue;
                    if (roleTag !== 'Kho' && !isForced && !isSafe) continue;

                    high.schedule[d]!.role = hSched.shift;
                    low.schedule[d]!.role = `${lSched.shift} (${roleTag})`;
                    swapped = true;
                    break; 
                }
            }

            // 2. Nếu không được, chấp nhận đổi chéo shift để đạt được sự cân bằng — chọn ngày có
            // CHÊNH LỆCH GIỜ GIỮA 2 MÃ CA NHỎ NHẤT (thay vì ngày đầu tiên tìm được) để hạn chế
            // tối đa việc làm xáo trộn cân bằng tổng giờ công (SBH) đã đạt được ở bước khác.
            if (!swapped) {
                let bestDay = -1;
                let bestHourDelta = Infinity;

                for (const d of days) {
                    const hSched = high.schedule[d];
                    const lSched = low.schedule[d];

                    if (
                        hSched && hSched.role.includes(`(${roleTag})`) &&
                        lSched && !lSched.role.includes('(') && lSched.role !== 'OFF'
                    ) {
                        const maxAllowed = targets ? (targets[statKey as keyof ScheduleTargets] as number || Infinity) : Infinity;
                        const isForced = high.stats[statKey] > maxAllowed;

                        const isSafe = roleTag === 'Kho' ? isSafeForKho(low, d) : isSafeForSpecial(low, d, undefined, roleTag);
                        if (roleTag === 'Kho' && !isSafe) continue;
                        if (roleTag !== 'Kho' && !isForced && !isSafe) continue;
                        if (!swapFitsBusy(high, low, d)) continue;

                        const hHours = hSched.shift.split('').reduce((sum, c) => sum + (HOURS_CONFIG[c] || 0), 0);
                        const lHours = lSched.shift.split('').reduce((sum, c) => sum + (HOURS_CONFIG[c] || 0), 0);
                        const hourDelta = Math.abs(hHours - lHours);
                        if (hourDelta < bestHourDelta) {
                            bestHourDelta = hourDelta;
                            bestDay = d;
                        }
                    }
                }

                if (bestDay !== -1) {
                    const hSched = high.schedule[bestDay]!;
                    const lSched = low.schedule[bestDay]!;
                    const hShift = hSched.shift;
                    const lShift = lSched.shift;

                    high.schedule[bestDay] = { shift: lShift, role: lShift, isManual: true };
                    low.schedule[bestDay] = { shift: hShift, role: `${hShift} (${roleTag})`, isManual: true };
                    swapped = true;
                }
            }

            if (swapped) anySwapped = true;
            if (!swapped) break;
        }

        return anySwapped;
    };

    /**
     * BƯỚC MỚI: BẢO VỆ QUYỀN LỢI CUỐI TUẦN (WEEKEND FAIRNESS)
     * Đảm bảo không ai bị làm Kho/GH quá nhiều vào T7/CN.
     */
    const balanceWeekendFairness = () => {
        // Đếm số ca đặc biệt vào cuối tuần của mỗi người
        const countWeekendSpecial = (staff: StaffMember) => {
            let count = 0;
            for (let d = 1; d <= duration; d++) {
                if (isWeekendDay(d)) {
                    if (staff.schedule[d]?.role.includes('(')) count++;
                }
            }
            return count;
        };

        for (let pass = 0; pass < 10; pass++) {
            allInOneStaff.sort((a, b) => countWeekendSpecial(b) - countWeekendSpecial(a));
            const sufferingStaff = allInOneStaff[0]; // Người làm cuối tuần nhiều nhất
            const luckyStaff = allInOneStaff[allInOneStaff.length - 1]; // Người làm cuối tuần ít nhất

            if (countWeekendSpecial(sufferingStaff) - countWeekendSpecial(luckyStaff) <= 1) break;

            let swapped = false;
            // Tìm một ngày cuối tuần mà SufferingStaff đang làm Support, còn LuckyStaff làm thường
            for (let d = 1; d <= duration; d++) {
                if (!isWeekendDay(d)) continue;

                const sSched = sufferingStaff.schedule[d];
                const lSched = luckyStaff.schedule[d];

                // Logic đổi: Đẩy vai trò Support từ người khổ sang người sướng
                // Điều kiện: Cùng mã ca, Suffering đang làm Support, Lucky đang rảnh (ca thường)
                if (
                    sSched && sSched.role.includes('(') &&
                    lSched && !lSched.role.includes('(') && lSched.role !== 'OFF' &&
                    sSched.shift === lSched.shift
                ) {
                    // Người nhận phải đúng giới tính quy tắc của vai trò (GH/Kho/TN — Chỉ Nam / Chỉ Nữ / Không yêu cầu)
                    const roleTag = sSched.role.match(/\(([^)]+)\)/)?.[1]; // GH, Kho, TN
                    if (!genderFits(roleTag, luckyStaff)) continue;

                    // Nếu là Kho, chỉ đổi cùng giới tính để đảm bảo cân bằng số lượng Kho theo giới tính
                    if (roleTag === 'Kho' && sufferingStaff.gender !== luckyStaff.gender) continue;

                    // Kiểm tra an toàn khoảng cách cho người nhận (luckyStaff)
                    const isSafe = roleTag === 'Kho' ? isSafeForKho(luckyStaff, d) : isSafeForSpecial(luckyStaff, d, undefined, roleTag);
                    if (!isSafe) continue;

                    // Swap role
                    sufferingStaff.schedule[d]!.role = sSched.shift;
                    luckyStaff.schedule[d]!.role = `${lSched.shift} (${roleTag})`;
                    
                    swapped = true;
                    break;
                }
            }
            if (!swapped) break;
        }
    };

    /**
     * BƯỚC MỚI: PHÂN BỔ ĐỀU CÁC NGÀY TRONG TUẦN (DAY OF WEEK BALANCING)
     * Tránh việc một người luôn phải làm Support vào thứ 2, hoặc thứ 3...
     */
    const balanceDayOfWeekDistribution = () => {
        // Helper lấy thứ trong tuần (0: CN, 1: T2, ..., 6: T7)
        const getDayOfWeek = (d: number) => dayOfWeekCache[d];

        // Duyệt qua từng thứ trong tuần (0 -> 6)
        for (let dayOfWeek = 0; dayOfWeek <= 6; dayOfWeek++) {
            // Đếm số ca đặc biệt của mỗi người vào thứ này
            const countSpecialOnDay = (staff: StaffMember) => {
                let count = 0;
                for (let d = 1; d <= duration; d++) {
                    if (getDayOfWeek(d) === dayOfWeek) {
                        if (staff.schedule[d]?.role.includes('(')) count++;
                    }
                }
                return count;
            };

            // Cố gắng cân bằng cho thứ này
            for (let pass = 0; pass < 5; pass++) {
                allInOneStaff.sort((a, b) => countSpecialOnDay(b) - countSpecialOnDay(a));
                const overloaded = allInOneStaff[0];
                const underloaded = allInOneStaff[allInOneStaff.length - 1];

                if (countSpecialOnDay(overloaded) - countSpecialOnDay(underloaded) <= 1) break;

                let swapped = false;
                // Tìm một ngày (có thứ = dayOfWeek) để đổi
                for (let d = 1; d <= duration; d++) {
                    if (getDayOfWeek(d) !== dayOfWeek) continue;

                    const oSched = overloaded.schedule[d];
                    const uSched = underloaded.schedule[d];

                    // Logic đổi: Overloaded nhả Support cho Underloaded
                    if (
                        oSched && oSched.role.includes('(') &&
                        uSched && !uSched.role.includes('(') && uSched.role !== 'OFF' &&
                        oSched.shift === uSched.shift
                    ) {
                        const roleTag = oSched.role.match(/\(([^)]+)\)/)?.[1]; // GH, Kho, TN
                        if (!genderFits(roleTag, underloaded)) continue;

                        // Nếu là Kho, chỉ đổi cùng giới tính
                        if (roleTag === 'Kho' && overloaded.gender !== underloaded.gender) continue;

                        // Kiểm tra an toàn khoảng cách cho người nhận (underloaded)
                        const isSafe = roleTag === 'Kho' ? isSafeForKho(underloaded, d) : isSafeForSpecial(underloaded, d, undefined, roleTag);
                        if (!isSafe) continue;

                        overloaded.schedule[d]!.role = oSched.shift;
                        underloaded.schedule[d]!.role = `${uSched.shift} (${roleTag})`;
                        swapped = true;
                        break;
                    }
                }
                if (!swapped) break;
            }
        }
    };

    /**
     * BƯỚC MỚI: ĐẢM BẢO KHOẢNG CÁCH GIỮA CÁC CA SBH (GH/Kho/TN)
     * Yêu cầu: Không làm liên tiếp, tốt nhất là cách ít nhất 2 ngày.
     * Cập nhật: Sử dụng chiến thuật Self-Swap (đổi ngày làm của chính mình) và Peer-Swap (đổi với người khác) mạnh mẽ hơn.
     */
    const ensureSpecialShiftSpacing = () => {
        for (let pass = 0; pass < 10; pass++) { 
            let hasChange = false;
            const shuffledStaff = [...allInOneStaff].sort(() => Math.random() - 0.5);

            for (const staff of shuffledStaff) {
                for (let d = 1; d <= duration; d++) {
                    if (!isSpecial(staff.schedule[d])) continue;

                    // Nếu ngày hiện tại vi phạm khoảng cách (quá gần ca special khác)
                    const roleTag = staff.schedule[d]!.role.match(/\(([^)]+)\)/)?.[1];
                    const isKho = roleTag === 'Kho';
                    const currentSafe = isKho ? isSafeForKho(staff, d) : isSafeForSpecial(staff, d, undefined, roleTag);
                    if (!currentSafe) {
                        let fixed = false;

                        // CHIẾN THUẬT: PEER-SWAP (Đổi với người khác)
                        // Tìm người khác có thể nhận ca Special này vào ngày d
                        for (const partner of shuffledStaff) {
                            if (partner.id === staff.id) continue;

                            const pSched = partner.schedule[d];
                            // Partner phải đang làm ca thường
                            if (pSched && !pSched.role.includes('(') && pSched.role !== 'OFF') {
                                // Kiểm tra xem Partner nhận Special vào ngày d có an toàn không
                                const partnerSafe = isKho ? isSafeForKho(partner, d) : isSafeForSpecial(partner, d, undefined, roleTag);
                                if (partnerSafe) {
                                    if (!swapFitsBusy(staff, partner, d)) continue;
                                    // Người nhận phải đúng giới tính quy tắc của vai trò (GH/Kho/TN)
                                    if (!genderFits(roleTag, partner)) continue;

                                    // Nếu là Kho, chỉ đổi cùng giới tính
                                    if (roleTag === 'Kho' && staff.gender !== partner.gender) continue;

                                    // Tráo đổi ca làm việc của 2 người tại ngày d
                                    // strict: ô có thể null → spread ra {} (hành vi cũ giữ nguyên, chỉ ghi kiểu)
                                    const temp = { ...staff.schedule[d] } as ScheduleInfo;
                                    staff.schedule[d] = { ...partner.schedule[d] } as ScheduleInfo;
                                    partner.schedule[d] = temp;

                                    fixed = true;
                                    hasChange = true;
                                    break;
                                }
                            }
                        }
                    }
                }
            }
            if (!hasChange) break;
        }
    };

    /**
     * BƯỚC MỚI: PHÁ VỠ RẬP KHUÔN GIỜ (TIME DISTRIBUTION)
     * Cố gắng đảo ca Support giữa Sáng và Chiều nếu có thể
     * (Vd: A toàn làm Kho sáng, B toàn làm Kho chiều -> Đổi cho nhau 1 ít)
     */
    const balanceTimeDistribution = (roleTag: 'GH' | 'Kho', targetGender: 'Nam' | 'Nu' | 'All' = 'All') => {
        const candidates = allInOneStaff.filter(s => {
            if (!genderFits(roleTag, s)) return false;
            if (targetGender !== 'All' && s.gender !== targetGender) return false;
            return true;
        });
        const THRESHOLD = 2; // Chấp nhận lệch tối đa 2 ca (VD: 4 sáng - 2 chiều)
        // Thiếu hẳn một giới tính (hộp nhập NV mặc định chọn Nữ cho mọi người) → danh sách rỗng → candidates[0].id văng lỗi, cả
        // lượt "Tạo lịch" hỏng không báo gì (2026-10-20). Dưới 2 người thì không có ai để đổi — như balanceSpecificRole.
        if (candidates.length < 2) return;

        for (let pass = 0; pass < 10; pass++) {
            let hasAction = false;
            const imbalanceMap = new Map<string, { morning: number, afternoon: number, diff: number }>();

            // 1. Tính toán độ lệch Sáng/Chiều
            candidates.forEach(staff => {
                let morning = 0;
                let afternoon = 0;
                for (let d = 1; d <= duration; d++) {
                    const r = staff.schedule[d]?.role;
                    if (r && r.includes(`(${roleTag})`)) {
                        // Giả định ca sáng chứa 1,2,3; ca chiều chứa 4,5,6
                        if (r.includes('1') || r.includes('2') || r.includes('3')) morning++;
                        else if (r.includes('4') || r.includes('5') || r.includes('6')) afternoon++;
                    }
                }
                imbalanceMap.set(staff.id, { morning, afternoon, diff: morning - afternoon });
            });

            // 2. Sắp xếp người bị lệch nhiều nhất lên đầu
            candidates.sort((a, b) => Math.abs(imbalanceMap.get(b.id)!.diff) - Math.abs(imbalanceMap.get(a.id)!.diff));
            
            const mostImbalanced = candidates[0];
            const info = imbalanceMap.get(mostImbalanced.id)!;

            if (Math.abs(info.diff) <= THRESHOLD) break; // Đã cân bằng tương đối

            const isHeavyMorning = info.diff > 0; // Dư sáng -> Cần nhả Sáng hoặc nhận Chiều
            
            // 3. Tìm cơ hội đổi
            for (let d = 1; d <= duration; d++) {
                const sSched = mostImbalanced.schedule[d];
                // Chỉ xét ngày đang làm Support loại này
                if (!sSched || !sSched.role.includes(`(${roleTag})`)) continue;

                const isMorningShift = ['1','2','3'].some(c => sSched.shift.includes(c));
                const isAfternoonShift = ['4','5','6'].some(c => sSched.shift.includes(c));

                // Nếu đang dư Sáng, chỉ tìm ngày mình làm Support Sáng để đẩy đi
                // Nếu đang dư Chiều, chỉ tìm ngày mình làm Support Chiều để đẩy đi
                if ((isHeavyMorning && !isMorningShift) || (!isHeavyMorning && !isAfternoonShift)) continue;

                // Tìm đối tác đổi
                for (const partner of candidates) {
                    if (partner.id === mostImbalanced.id) continue;
                    
                    const pSched = partner.schedule[d];
                    // Đối tác phải làm cùng ca (Shift) nhưng đang rảnh (không làm Support)
                    if (!pSched || pSched.shift !== sSched.shift || pSched.role.includes('(') || pSched.role === 'OFF') continue;

                    const pInfo = imbalanceMap.get(partner.id)!;
                    
                    // Đánh giá: Nếu đổi thì đối tác có tốt lên (hoặc không tệ đi) không?
                    // Nếu MostImbalanced nhả Sáng cho Partner:
                    // Partner: Morning tăng 1. Diff (M-A) tăng 1.
                    // Nếu Partner đang thiếu Sáng (Diff < 0) -> Tốt.
                    // Nếu Partner đang cân bằng (Diff ~ 0) -> Chấp nhận được.
                    // Nếu Partner đang dư Sáng (Diff > 0) -> Không nên.

                    const currentPartnerImbalance = Math.abs(pInfo.diff);
                    const newPartnerDiff = pInfo.diff + (isHeavyMorning ? 1 : -1);
                    const newPartnerImbalance = Math.abs(newPartnerDiff);

                    // Chỉ đổi nếu độ lệch của đối tác giảm đi hoặc giữ nguyên (ưu tiên giảm)
                    // Hoặc nếu độ lệch mới vẫn nằm trong ngưỡng an toàn
                    if (newPartnerImbalance < currentPartnerImbalance || newPartnerImbalance <= THRESHOLD) {
                        // Kiểm tra an toàn khoảng cách cho người nhận (partner)
                        const isSafe = roleTag === 'Kho' ? isSafeForKho(partner, d) : isSafeForSpecial(partner, d, undefined, roleTag);
                        if (!isSafe) continue;

                        // Thực hiện đổi
                        mostImbalanced.schedule[d]!.role = sSched.shift; // Trở về ca thường
                        partner.schedule[d]!.role = `${sSched.shift} (${roleTag})`; // Nhận Support
                        
                        hasAction = true;
                        break; 
                    }
                }
                if (hasAction) break;
            }
            if (!hasAction) break; // Không tìm được nước đi nào, dừng lại để tránh lặp vô tận
        }
    };

    /**
     * BƯỚC MỚI: NGĂN CHẶN LÀM KHO/GH NHIỀU HƠN 1 LẦN TRONG KHỐI THỨ 6 - THỨ 7 - CN
     * Mục tiêu: Mỗi nhân viên chỉ nên làm tối đa 1 ca Kho hoặc Giao Hàng trong cả 3 ngày
     * Thứ 6, Thứ 7, Chủ Nhật của cùng 1 tuần (không tính Thu Ngân — TN không bị ràng buộc này).
     */
    const isKhoOrGh = (s: ScheduleInfo | null) => !!s && (s.role.includes('(Kho)') || s.role.includes('(GH)'));

    const preventWeekendDoubleShift = () => {
        // Duyệt qua từng nhân viên
        for (const staff of allInOneStaff) {
            // Duyệt qua từng tuần
            let currentWeekStart = 1;
            while (currentWeekStart <= duration) {
                // Xác định ngày Thứ 6, Thứ 7, CN của tuần này
                let friday = -1;
                let saturday = -1;
                let sunday = -1;

                for (let i = 0; i < 7; i++) {
                    const d = currentWeekStart + i;
                    if (d > duration) break;
                    const day = dayOfWeekCache[d];
                    if (day === 5) friday = d;
                    if (day === 6) saturday = d;
                    if (day === 0) sunday = d;
                }

                const weekendBlock = [friday, saturday, sunday].filter(d => d !== -1);
                // Các ngày trong khối T6-7-CN mà nhân viên này đang làm Kho/GH — giữ ngày sớm nhất, đổi bớt các ngày còn lại
                let specialDays = weekendBlock.filter(d => isKhoOrGh(staff.schedule[d]));

                while (specialDays.length > 1) {
                    const dayToSwap = specialDays[specialDays.length - 1];
                    const shiftToSwap = staff.schedule[dayToSwap]!;
                    const roleTag = shiftToSwap.role.match(/\(([^)]+)\)/)?.[1]; // GH hoặc Kho

                    // Tìm người thay thế hợp lệ
                    let swapped = false;
                    for (const partner of allInOneStaff) {
                        if (partner.id === staff.id) continue;

                        // Partner phải:
                        // 1. Không làm ca đặc biệt vào ngày này (đang làm ca thường)
                        // 2. Không đang làm Kho/GH vào bất kỳ ngày nào khác trong khối T6-7-CN này
                        //    (để tránh đẩy vi phạm sang người khác)
                        const pDayShift = partner.schedule[dayToSwap];
                        const partnerHasOtherWeekendSpecial = weekendBlock.some(d => d !== dayToSwap && isKhoOrGh(partner.schedule[d]));

                        if (pDayShift && !isSpecial(pDayShift) && pDayShift.role !== 'OFF' && !partnerHasOtherWeekendSpecial) {
                            // Check các ràng buộc khác
                            if (!genderFits(roleTag, partner)) continue;
                            if (roleTag === 'Kho' && staff.gender !== partner.gender) continue;
                            const isSafe = roleTag === 'Kho' ? isSafeForKho(partner, dayToSwap) : isSafeForSpecial(partner, dayToSwap, undefined, roleTag);
                            if (!isSafe) continue;

                            // Thực hiện đổi
                            staff.schedule[dayToSwap]!.role = shiftToSwap.shift; // Về ca thường
                            partner.schedule[dayToSwap]!.role = `${pDayShift.shift} (${roleTag})`; // Nhận ca đặc biệt

                            swapped = true;
                            break;
                        }
                    }

                    if (!swapped) break; // Không tìm được người thay — dừng để tránh lặp vô ích
                    specialDays = weekendBlock.filter(d => isKhoOrGh(staff.schedule[d]));
                }

                currentWeekStart += 7;
            }
        }
    };

    // Cân bằng số ca Kho cuối tuần (Thứ 7 / Chủ nhật)
    const balanceWeekendKhoFairness = () => {
        const countWeekendKho = (staff: StaffMember) => {
            let count = 0;
            for (let d = 1; d <= duration; d++) {
                if (isWeekendDay(d)) {
                    if (staff.schedule[d]?.role.includes('(Kho)')) count++;
                }
            }
            return count;
        };

        for (let pass = 0; pass < 15; pass++) {
            allInOneStaff.sort((a, b) => countWeekendKho(b) - countWeekendKho(a));
            const suffering = allInOneStaff[0];
            const lucky = allInOneStaff[allInOneStaff.length - 1];

            if (countWeekendKho(suffering) - countWeekendKho(lucky) <= 1) break;

            let swapped = false;
            for (let d = 1; d <= duration; d++) {
                if (!isWeekendDay(d)) continue;

                const sSched = suffering.schedule[d];
                const lSched = lucky.schedule[d];

                if (
                    sSched && sSched.role.includes('(Kho)') &&
                    lSched && !lSched.role.includes('(') && lSched.role !== 'OFF' &&
                    suffering.gender === lucky.gender
                ) {
                    if (!isSafeForKho(lucky, d)) continue;
                    if (!swapFitsBusy(suffering, lucky, d)) continue;

                    const temp = { ...suffering.schedule[d]! };
                    const lTemp = { ...lucky.schedule[d]! };

                    suffering.schedule[d] = { shift: lTemp.shift, role: lTemp.shift, isManual: true };
                    lucky.schedule[d] = { shift: temp.shift, role: `${temp.shift} (Kho)`, isManual: true };
                    swapped = true;
                    break;
                }
            }
            if (!swapped) break;
        }
    };

    // --- THỰC THI ---

    // Nhóm cân bằng số ca GH/TN = đúng giới tính trong quy tắc (trước viết cứng GH "Nam", TN "All" → TN "Chỉ Nữ" bị chia cho Nam).
    const ghGenderRule = roleGenderRule(rules, 'GH');
    const tnGenderRule = roleGenderRule(rules, 'TN');

    // 1. Cân bằng số lượng tuyệt đối trước
    balanceSpecificRole('GH', ghGenderRule);
    balanceSpecificRole('Kho', 'Nam');
    balanceSpecificRole('Kho', 'Nu');
    // Chỉ cân bằng TN riêng lẻ nếu TN không được tính vào SBH tổng
    // Nếu TN tính vào SBH, ta sẽ để bước balanceTotalSpecialLoad phân bổ TN để bù trừ cho GH
    if (!includeTn) {
        balanceSpecificRole('TN', tnGenderRule);
    }

    // 2. Tinh chỉnh lại để đảm bảo công bằng cuối tuần (QUAN TRỌNG: Chạy sau để ghi đè)
    balanceWeekendFairness();
    
    // 2.1. Ngăn chặn làm cả T7 và CN (Mới)
    preventWeekendDoubleShift();

    // 2.1b. Cân bằng số ca Kho cuối tuần (Mới)
    balanceWeekendKhoFairness();

    // 2.2. Cân bằng phân bổ các ngày trong tuần (Mới)
    balanceDayOfWeekDistribution();

    // 2.3. Đảm bảo khoảng cách giữa các ca SBH (Mới)
    ensureSpecialShiftSpacing();

    // 2.5. Cân bằng phân bổ Sáng/Chiều (Mới)
    balanceTimeDistribution('Kho', 'Nam');
    balanceTimeDistribution('Kho', 'Nu');

    // 3. Chạy lại cân bằng số lượng nhẹ một lần nữa để đảm bảo bước 2 không làm lệch tổng số quá nhiều
    // Nhưng lần này ưu tiên giữ nguyên các ngày cuối tuần đã fix
    // (Logic trong balanceSpecificRole sẽ tự tìm các ngày thường để bù lại nếu số lượng bị lệch do bước 2)
    balanceSpecificRole('GH', ghGenderRule);
    balanceSpecificRole('Kho', 'Nam');
    balanceSpecificRole('Kho', 'Nu');

    // 4. Cân bằng tổng thể giờ công (SBH)
    const boost = config.sbhGenderBoost;
    const boostGender = boost?.gender;
    const boostHours = (boostGender && boost.hours > 0) ? boost.hours : 0;
    // targetDelta: mức độ Nữ cao hơn Nam (dương nếu Nữ cao hơn, âm nếu Nam cao hơn)
    const targetDelta = boostGender === 'Nu' ? boostHours : (boostGender === 'Nam' ? -boostHours : 0);

    // Ca vai trò có TÍNH vào giờ SBH không (TN chỉ tính khi bật "Tính TN vào SBH") và số giờ SBH của ô — khớp calculateSpecialHours.
    // Trước đây các bước dưới đổi cả ô TN khi TN KHÔNG tính vào SBH: tưởng là bớt giờ cho người cao nhưng giờ SBH không đổi → đổi vô ích
    // (và đẩy TN sang người khác giới).
    const countsInSbh = (info: ScheduleInfo | null | undefined): info is ScheduleInfo =>
        !!info && (info.role.includes('(GH)') || info.role.includes('(Kho)') || (includeTn && info.role.includes('(TN)')));
    const hoursOfCode = (code: string) => code.split('').reduce((sum, c) => sum + (HOURS_CONFIG[c] || 0), 0);
    const sbhCellHours = (info: ScheduleInfo) => hoursOfCode(info.shift) - hoursOfCode(info.addedWeekendShifts || '');

    /**
     * Đưa chênh SBH trung bình Nữ − Nam về mục tiêu (Ưu tiên SBH: Nữ/Nam cao hơn X giờ; không ưu tiên = 0).
     * Mỗi lượt: chuyển 1 ca vai trò (tính vào SBH) từ người giới đang thừa sang người giới đang thiếu, CHỈ khi làm khoảng cách tới
     * mục tiêu nhỏ đi; chạy tới khi không còn nước đi nào như vậy. Bản cũ dừng khi còn cách mục tiêu 1,5h và chỉ 25 lượt.
     * Giữ: giới tính quy tắc của vai trò, cơ cấu Kho T2/T5, khoảng cách giữa các ca vai trò, lịch bận.
     */
    const balanceGenderGap = () => {
        const nams = allInOneStaff.filter(s => s.gender === 'Nam');
        const nus = allInOneStaff.filter(s => s.gender === 'Nu');
        if (nams.length === 0 || nus.length === 0) return;
        const sbh = new Map(allInOneStaff.map(s => [s.id, calculateSpecialHours(s, includeTn)]));
        let sumNam = nams.reduce((t, s) => t + (sbh.get(s.id) || 0), 0);
        let sumNu = nus.reduce((t, s) => t + (sbh.get(s.id) || 0), 0);
        const gapOf = (namTotal: number, nuTotal: number) => nuTotal / nus.length - namTotal / nams.length;

        for (let pass = 0; pass < 500; pass++) {
            const gap = gapOf(sumNam, sumNu);
            const err = Math.abs(gap - targetDelta);
            const needMoreNu = gap < targetDelta;
            // Người thừa nhiều nhất nhả trước, người thiếu nhiều nhất nhận trước → vẫn công bằng trong từng giới.
            const sourceGroup = [...(needMoreNu ? nams : nus)].sort((a, b) => (sbh.get(b.id) || 0) - (sbh.get(a.id) || 0));
            const targetGroup = [...(needMoreNu ? nus : nams)].sort((a, b) => (sbh.get(a.id) || 0) - (sbh.get(b.id) || 0));

            let moved = false;
            outerLoop:
            for (const sourceStaff of sourceGroup) {
                for (const targetStaff of targetGroup) {
                    for (let d = 1; d <= duration; d++) {
                        const sSched = sourceStaff.schedule[d];
                        const tSched = targetStaff.schedule[d];
                        if (!countsInSbh(sSched) || !tSched || tSched.role.includes('(') || tSched.role === 'OFF') continue;
                        const roleTag = sSched.role.match(/\(([^)]+)\)/)?.[1];
                        if (!genderFits(roleTag, targetStaff)) continue;
                        // Bảo toàn cơ cấu giới tính ca Kho Thứ 2 & Thứ 5 (đổi chéo Nam–Nữ là đổi cơ cấu).
                        const dayOfWeek = dayOfWeekCache[d];
                        if (roleTag === 'Kho' && (dayOfWeek === 1 || dayOfWeek === 4)) continue;

                        const h = sbhCellHours(sSched);
                        const newGap = needMoreNu ? gapOf(sumNam - h, sumNu + h) : gapOf(sumNam + h, sumNu - h);
                        if (Math.abs(newGap - targetDelta) >= err - 1e-9) continue;

                        const isSafe = roleTag === 'Kho' ? isSafeForKho(targetStaff, d) : isSafeForSpecial(targetStaff, d, undefined, roleTag);
                        if (!isSafe) continue;
                        if (!swapFitsBusy(sourceStaff, targetStaff, d)) continue;

                        sourceStaff.schedule[d] = { shift: tSched.shift, role: tSched.shift, isManual: true };
                        targetStaff.schedule[d] = { shift: sSched.shift, role: `${sSched.shift} (${roleTag})`, isManual: true };
                        sbh.set(sourceStaff.id, (sbh.get(sourceStaff.id) || 0) - h);
                        sbh.set(targetStaff.id, (sbh.get(targetStaff.id) || 0) + h);
                        if (needMoreNu) { sumNam -= h; sumNu += h; } else { sumNam += h; sumNu -= h; }
                        moved = true;
                        break outerLoop;
                    }
                }
            }
            if (!moved) break;
        }
        refreshAllStats();
    };

    const balanceTotalSpecialLoad = () => {
        // Cân bằng giờ công trung bình giữa Nam và Nữ trước (có tính đến sbhGenderBoost)
        balanceGenderGap();

        // Cân bằng chi tiết từng cá nhân (Iterative Individual Balancing)
        const balanceIndividualGroup = (group: StaffMember[]) => {
            if (group.length < 2) return;
            for (let pass = 0; pass < 30; pass++) {
                refreshAllStats();
                group.sort((a, b) => calculateSpecialHours(b, includeTn) - calculateSpecialHours(a, includeTn));
                const high = group[0];
                const low = group[group.length - 1];
                const currentDiff = calculateSpecialHours(high, includeTn) - calculateSpecialHours(low, includeTn);

                if (currentDiff <= 3) break; // Đạt mục tiêu chênh lệch tối đa 3h trong nhóm

                let swapped = false;
                for (let d = 1; d <= duration; d++) {
                    const hSched = high.schedule[d];
                    const lSched = low.schedule[d];

                    if (countsInSbh(hSched) && lSched && !isSpecial(lSched) && lSched.role !== 'OFF') {
                        const roleTag = hSched.role.match(/\(([^)]+)\)/)?.[1];
                        if (!genderFits(roleTag, low)) continue;
                        if (roleTag === 'GH') {
                            // KHÔNG CHO PHÉP nếu việc đổi GH làm lố chênh lệch GH đã được cân bằng
                            if (high.stats.gh <= low.stats.gh) continue;
                        }

                        // Bảo toàn cấu trúc giới tính ca Kho Thứ 2 & Thứ 5 (cấm hoán đổi Nam-Nữ)
                        const dayOfWeek = dayOfWeekCache[d];
                        if (roleTag === 'Kho' && (dayOfWeek === 1 || dayOfWeek === 4) && high.gender !== low.gender) continue;

                        const isSafe = roleTag === 'Kho' ? isSafeForKho(low, d) : isSafeForSpecial(low, d, undefined, roleTag);
                        if (!isSafe) continue;
                        if (!swapFitsBusy(high, low, d)) continue;

                        const hHours = sbhCellHours(hSched);

                        // Chỉ đổi nếu chênh lệch mới nhỏ hơn chênh lệch cũ
                        const newH = calculateSpecialHours(high, includeTn) - hHours;
                        const newL = calculateSpecialHours(low, includeTn) + hHours;
                        if (Math.abs(newH - newL) < currentDiff) {
                            high.schedule[d] = { shift: lSched.shift, role: lSched.shift, isManual: true };
                            low.schedule[d] = { shift: hSched.shift, role: `${hSched.shift} (${roleTag})`, isManual: true };
                            swapped = true;
                            break;
                        }
                    }
                }
                if (!swapped) break;
            }
        };

        if (boostHours > 0) {
            const nams = allInOneStaff.filter(s => s.gender === 'Nam');
            const nus = allInOneStaff.filter(s => s.gender === 'Nu');
            balanceIndividualGroup(nams);
            balanceIndividualGroup(nus);
        } else {
            balanceIndividualGroup(allInOneStaff);
        }
    };

    // 4. Thực thi cân bằng tổng thể giờ công
    balanceTotalSpecialLoad();

    /**
     * BƯỚC CUỐI: TINH CHỈNH VÉT CẠN (GREEDY POLISH)
     * Thử mọi cặp nhân viên và mọi ngày để xem có thể đổi ca nhằm giảm độ lệch chuẩn không.
     * Cập nhật: Ưu tiên giảm chênh lệch cực đại (Max - Min) xuống dưới 3h.
     */
    const greedyPolishGroup = (group: StaffMember[]) => {
        if (group.length < 2) return;
        for (let pass = 0; pass < 20; pass++) {
            let improved = false;
            refreshAllStats();
            const specialHoursCache = new Map<string, number>();
            const getSpecialHours = (s: StaffMember) => {
                let h = specialHoursCache.get(s.id);
                if (h === undefined) {
                    h = calculateSpecialHours(s, includeTn);
                    specialHoursCache.set(s.id, h);
                }
                return h;
            };
            group.sort((a, b) => getSpecialHours(b) - getSpecialHours(a));

            for (let i = 0; i < group.length; i++) {
                for (let j = group.length - 1; j > i; j--) {
                    const sHigh = group[i];
                    const sLow = group[j];

                    const hHigh = getSpecialHours(sHigh);
                    const hLow = getSpecialHours(sLow);
                    const currentDiff = hHigh - hLow;

                    if (currentDiff <= 1) continue;

                    for (let d = 1; d <= duration; d++) {
                        const schedHigh = sHigh.schedule[d];
                        const schedLow = sLow.schedule[d];

                        // S1 làm ca vai trò (tính vào SBH), S2 làm thường
                        if (countsInSbh(schedHigh) && schedLow && !isSpecial(schedLow) && schedLow.role !== 'OFF') {
                            const roleTag = schedHigh.role.match(/\(([^)]+)\)/)?.[1];
                            if (!genderFits(roleTag, sLow)) continue;
                            if (roleTag === 'GH') {
                                // KHÔNG CHO PHÉP nếu việc đổi GH làm lố chênh lệch GH đã được cân bằng
                                if (sHigh.stats.gh <= sLow.stats.gh) continue;
                            }

                            // Bảo toàn cấu trúc giới tính ca Kho Thứ 2 & Thứ 5 (cấm hoán đổi Nam-Nữ)
                            const dayOfWeek = dayOfWeekCache[d];
                            if (roleTag === 'Kho' && (dayOfWeek === 1 || dayOfWeek === 4) && sHigh.gender !== sLow.gender) continue;

                            const isSafe = roleTag === 'Kho' ? isSafeForKho(sLow, d) : isSafeForSpecial(sLow, d, undefined, roleTag);
                            if (!isSafe) continue;
                            if (!swapFitsBusy(sHigh, sLow, d)) continue;

                            const shiftHours = sbhCellHours(schedHigh);
                            const newDiff = Math.abs((hHigh - shiftHours) - (hLow + shiftHours));

                            if (newDiff < currentDiff) {
                                sHigh.schedule[d] = { shift: schedLow.shift, role: schedLow.shift, isManual: true };
                                sLow.schedule[d] = { shift: schedHigh.shift, role: `${schedHigh.shift} (${roleTag})`, isManual: true };
                                improved = true;
                                break;
                            }
                        }
                    }
                    if (improved) break;
                }
                if (improved) break;
            }
            if (!improved) break;
        }
    };

    const greedyPolish = () => {
        if (boostHours > 0) {
            const nams = allInOneStaff.filter(s => s.gender === 'Nam');
            const nus = allInOneStaff.filter(s => s.gender === 'Nu');
            greedyPolishGroup(nams);
            greedyPolishGroup(nus);
        } else {
            greedyPolishGroup(allInOneStaff);
        }
    };

    greedyPolish();

    // Chạy lại ensureSpecialShiftSpacing và preventWeekendDoubleShift một lần cuối để chắc chắn không có vi phạm nào bị tạo ra bởi các bước cân bằng sau
    ensureSpecialShiftSpacing();
    preventWeekendDoubleShift();

    // CHỐT HẠ THEO ƯU TIÊN TUYỆT ĐỐI CỦA NGƯỜI DÙNG:
    // 1. LUÔN LUÔN ƯU TIÊN SỐ NGÀY GIAO HÀNG (GH) CỦA NAM PHẢI BẰNG NHAU HẾT MỨC CÓ THỂ
    const ghChangedAtFinalLock = balanceSpecificRole('GH', ghGenderRule);
    // 2. Số ngày làm kho của nữ với nữ tương đương với nhau
    const khoChangedAtFinalLock = balanceSpecificRole('Kho', 'Nu');

    // BƯỚC CUỐI: CÂN BẰNG LẠI GIỜ CÔNG SBH (không phân biệt Nam/Nữ) SAU KHI CHỐT SỐ LƯỢNG
    // Bước "chốt hạ" ở trên chỉ tối ưu SỐ LƯỢNG ca GH/Kho — khi phải đổi chéo 2 mã ca khác
    // giờ để cân bằng số lượng, nó có thể vô tình làm giờ công SBH lệch lại so với những gì
    // balanceTotalSpecialLoad/greedyPolish vừa cân bằng trước đó. CHỈ chạy lại 2 bước cân bằng
    // giờ công này (khá tốn kém) NẾU bước chốt hạ thực sự có đổi ca gì — nếu không đổi gì (số
    // lượng GH/Kho đã cân bằng sẵn từ trước) thì giờ công SBH cũng không bị ảnh hưởng, chạy lại
    // sẽ chỉ tốn thời gian vô ích.
    if (ghChangedAtFinalLock || khoChangedAtFinalLock) {
        balanceTotalSpecialLoad();
        greedyPolish();
    }

    /**
     * BƯỚC MỚI: CÂN BẰNG TỔNG GIỜ CÔNG (giờ thường + giờ đặc biệt)
     * Các bước trên chỉ cân bằng GIỜ SBH và SỐ CA GH/Kho — tổng giờ công thực tế
     * (bao gồm cả ca thường) trước đây không được chủ động cân bằng, nên khi ai đó
     * có busySchedule (báo bận/nghỉ) làm mất một số ca thường thành OFF không được
     * bù, tổng giờ công của họ sẽ thấp hơn hẳn đồng nghiệp mà không có cơ chế sửa.
     * Chỉ hoán đổi MÃ CA THƯỜNG (không có nhãn GH/Kho/TN) giữa 2 người trong cùng
     * 1 ngày — không đụng tới số liệu GH/Kho/TN/SBH đã cân bằng ở các bước trên.
     */
    const balanceTotalWorkHours = () => {
        const morningRegex = /[123]/;
        const afternoonRegex = /[456]/;
        const isShiftBlockedByBusy = (staff: StaffMember, d: number, shiftCode: string) => {
            const busyStatus = busySchedule[staff.id]?.[d];
            if (!busyStatus || busyStatus === 'off') return busyStatus === 'off';
            const isMorningShift = morningRegex.test(shiftCode);
            const isAfternoonShift = afternoonRegex.test(shiftCode);
            return (busyStatus === 'morning' && isMorningShift) || (busyStatus === 'afternoon' && isAfternoonShift);
        };
        const shiftHours = (shiftCode: string) => shiftCode.split('').reduce((sum, c) => sum + (HOURS_CONFIG[c] || 0), 0);

        for (let pass = 0; pass < 30; pass++) {
            allInOneStaff.sort((a, b) => calculateTotalHours(b) - calculateTotalHours(a));
            const high = allInOneStaff[0];
            const low = allInOneStaff[allInOneStaff.length - 1];
            const currentDiff = calculateTotalHours(high) - calculateTotalHours(low);

            if (currentDiff <= 2) break; // Chấp nhận chênh lệch tối đa 2 giờ

            let swapped = false;
            for (let d = 1; d <= duration; d++) {
                const hSched = high.schedule[d];
                const lSched = low.schedule[d];
                if (!hSched || !lSched) continue;
                if (hSched.role === 'OFF' || lSched.role === 'OFF') continue;
                // Chỉ đổi ca thường — không đụng ca đã gán GH/Kho/TN
                if (hSched.role.includes('(') || lSched.role.includes('(')) continue;
                if (hSched.shift === lSched.shift) continue;

                if (isShiftBlockedByBusy(low, d, hSched.shift)) continue;
                if (isShiftBlockedByBusy(high, d, lSched.shift)) continue;

                const hHours = shiftHours(hSched.shift);
                const lHours = shiftHours(lSched.shift);
                const newDiff = Math.abs((calculateTotalHours(high) - hHours + lHours) - (calculateTotalHours(low) - lHours + hHours));

                if (newDiff < currentDiff) {
                    high.schedule[d] = { shift: lSched.shift, role: lSched.shift, isManual: true };
                    low.schedule[d] = { shift: hSched.shift, role: hSched.shift, isManual: true };
                    swapped = true;
                    break;
                }
            }
            if (!swapped) break;
        }
    };
    balanceTotalWorkHours();

    /**
     * BƯỚC MỚI: TINH CHỈNH HỢP NHẤT (UNIFIED SCORING)
     * Thay vì các pass tuần tự triệt tiêu nhau, bước này dùng MỘT hàm đánh giá tổng hợp.
     * Mỗi lượt đổi chỉ được chấp nhận nếu điểm tổng thể giảm (tốt hơn).
     * Chạy đến khi hội tụ (không tìm được swap nào cải thiện).
     */
    const unifiedScoringPass = () => {
        const W_GH_COUNT = 20;
        const W_KHO_COUNT = 15;
        const W_SBH_HOURS = 10;
        const W_GENDER_GAP = 30; // mỗi giờ lệch khỏi mục tiêu Nữ − Nam (một ca Kho đổi giới ≈ 0,9h) — nặng hơn lệch trong giới
        const W_SPACING = 25;
        const W_WEEKEND = 8;
        const W_TOTAL_HOURS = 5;

        const stdDev = (values: number[]) => {
            if (values.length < 2) return 0;
            const mean = values.reduce((a, b) => a + b, 0) / values.length;
            return Math.sqrt(values.reduce((sum, v) => sum + (v - mean) ** 2, 0) / values.length);
        };

        const countSpacingViolations = () => {
            let violations = 0;
            for (const staff of allInOneStaff) {
                for (let d = 1; d <= duration; d++) {
                    const s = staff.schedule[d];
                    if (!s || !isSpecial(s)) continue;
                    const roleTag = s.role.match(/\(([^)]+)\)/)?.[1];
                    const gap = roleTag === 'GH' ? GH_MIN_GAP : MIN_GAP;
                    for (let k = 1; k <= gap; k++) {
                        const next = staff.schedule[d + k];
                        if (next?.role.includes(`(${roleTag})`)) violations++;
                    }
                    if (d + 1 <= duration && isSpecial(staff.schedule[d + 1])) violations++;
                }
            }
            return violations;
        };

        const countWeekendSpecialPerStaff = () =>
            allInOneStaff.map(s => {
                let c = 0;
                for (let d = 1; d <= duration; d++) if (isWeekendDay(d) && isSpecial(s.schedule[d])) c++;
                return c;
            });

        const computeScore = () => {
            refreshAllStats();
            const nams = allInOneStaff.filter(s => s.gender === 'Nam');
            const nus = allInOneStaff.filter(s => s.gender === 'Nu');

            const ghCounts = allInOneStaff.filter(s => genderFits('GH', s)).map(s => s.stats.gh);
            const khoCountsNam = nams.map(s => s.stats.kho);
            const khoCountsNu = nus.map(s => s.stats.kho);
            const sbhOf = (s: StaffMember) => calculateSpecialHours(s, includeTn);
            const totalHours = allInOneStaff.map(s => calculateTotalHours(s));
            const weekendSpecial = countWeekendSpecialPerStaff();
            // Có "Ưu tiên SBH" theo giới: đều TRONG từng giới + giữ chênh Nữ − Nam đúng mục tiêu. Bản cũ tối thiểu độ lệch SBH của
            // CẢ nhóm → kéo Nam và Nữ về bằng nhau, xoá mất phần "Nữ cao hơn X giờ" vừa cân ở bước trước.
            let sbhTerm: number;
            if (boostHours > 0 && nams.length > 0 && nus.length > 0) {
                const namHours = nams.map(sbhOf);
                const nuHours = nus.map(sbhOf);
                const gap = nuHours.reduce((a, b) => a + b, 0) / nus.length - namHours.reduce((a, b) => a + b, 0) / nams.length;
                sbhTerm = W_SBH_HOURS * (stdDev(namHours) + stdDev(nuHours)) + W_GENDER_GAP * Math.abs(gap - targetDelta);
            } else {
                sbhTerm = W_SBH_HOURS * stdDev(allInOneStaff.map(sbhOf));
            }

            return (
                W_GH_COUNT * stdDev(ghCounts) +
                W_KHO_COUNT * (stdDev(khoCountsNam) + stdDev(khoCountsNu)) +
                sbhTerm +
                W_SPACING * countSpacingViolations() +
                W_WEEKEND * stdDev(weekendSpecial) +
                W_TOTAL_HOURS * stdDev(totalHours)
            );
        };

        let currentScore = computeScore();

        for (let pass = 0; pass < 40; pass++) {
            let improved = false;
            refreshAllStats();

            for (let i = 0; i < allInOneStaff.length && !improved; i++) {
                for (let j = i + 1; j < allInOneStaff.length && !improved; j++) {
                    const sA = allInOneStaff[i];
                    const sB = allInOneStaff[j];

                    for (let d = 1; d <= duration; d++) {
                        const aS = sA.schedule[d];
                        const bS = sB.schedule[d];
                        if (!aS || !bS) continue;
                        if (aS.role === 'OFF' || bS.role === 'OFF') continue;

                        const aIsSpecial = isSpecial(aS);
                        const bIsSpecial = isSpecial(bS);
                        if (aIsSpecial === bIsSpecial) continue;

                        const specialStaff = aIsSpecial ? sA : sB;
                        const normalStaff = aIsSpecial ? sB : sA;
                        const specialSched = aIsSpecial ? aS : bS;
                        const normalSched = aIsSpecial ? bS : aS;

                        if (normalSched.role.includes('(')) continue;

                        const roleTag = specialSched.role.match(/\(([^)]+)\)/)?.[1];
                        if (!roleTag) continue;

                        if (!genderFits(roleTag, normalStaff)) continue;
                        if (roleTag === 'Kho' && specialStaff.gender !== normalStaff.gender) continue;

                        const isSafe = roleTag === 'Kho'
                            ? isSafeForKho(normalStaff, d)
                            : isSafeForSpecial(normalStaff, d, undefined, roleTag);
                        if (!isSafe) continue;
                        if (!swapFitsBusy(specialStaff, normalStaff, d)) continue;

                        const origSpecial = { ...specialSched };
                        const origNormal = { ...normalSched };
                        specialStaff.schedule[d] = { shift: normalSched.shift, role: normalSched.shift };
                        normalStaff.schedule[d] = { shift: specialSched.shift, role: `${specialSched.shift} (${roleTag})` };

                        const newScore = computeScore();
                        if (newScore < currentScore - 0.1) {
                            currentScore = newScore;
                            improved = true;
                        } else {
                            specialStaff.schedule[d] = origSpecial;
                            normalStaff.schedule[d] = origNormal;
                        }
                    }
                }
            }
            if (!improved) break;
        }
    };

    unifiedScoringPass();

    // APPLY NEXT-DAY 56/456 RULE FOR GIAO HÀNG (GH) SHIFTS
    refinedList.forEach((staff: StaffMember) => {
        for (let d = 1; d < duration; d++) {
            const currentDay = staff.schedule[d];
            if (currentDay && currentDay.role.includes('(GH)')) {
                const nextDay = staff.schedule[d + 1];
                if (nextDay && nextDay.role !== 'OFF' && !nextDay.role.includes('(')) {
                    const busyStatus = busySchedule[staff.id]?.[d + 1];
                    if (busyStatus === 'off') continue;
                    const hasMorning = /[123]/.test(nextDay.shift);
                    const forcedShift = hasMorning ? '56' : '456';
                    const conflictsMorning = busyStatus === 'morning' && /[123]/.test(forcedShift);
                    const conflictsAfternoon = busyStatus === 'afternoon' && /[456]/.test(forcedShift);
                    if (conflictsMorning || conflictsAfternoon) continue;
                    if (nextDay.shift === forcedShift) continue;
                    // Giữ nguyên số người mỗi khung (2026-12-01): nếu cùng ngày có NV thường cùng bộ phận đang đúng mã 56/456 (không
                    // làm GH hôm trước, giờ bận cho phép) thì người đó nhận mã cũ — đổi chéo. Không có ai mới ép mã như trước.
                    const oldShift = nextDay.shift;
                    const partner = refinedList.find(other => {
                        if (other === staff || other.department !== staff.department) return false;
                        const info = other.schedule[d + 1];
                        if (!info || info.role !== info.shift || info.shift !== forcedShift) return false;
                        if (other.schedule[d]?.role.includes('(GH)')) return false;
                        const otherBusy = busySchedule[other.id]?.[d + 1];
                        if (otherBusy === 'off') return false;
                        if (otherBusy === 'morning' && /[123]/.test(oldShift)) return false;
                        if (otherBusy === 'afternoon' && /[456]/.test(oldShift)) return false;
                        return true;
                    });
                    if (partner) partner.schedule[d + 1] = { shift: oldShift, role: oldShift };
                    staff.schedule[d + 1] = {
                        shift: forcedShift,
                        role: forcedShift
                    };
                }
            }
        }
    });

    // APPLY AUTOMATIC WEEKEND OVERTIME SHIFTS
    refinedList.forEach((staff: StaffMember) => {
        for (let d = 1; d <= duration; d++) {
            const info = staff.schedule[d];
            if (info && info.role !== 'OFF') {
                let added = "";
                let newShift = info.shift;

                const isSatSun = isWeekendDay(d);

                const busyStatus = busySchedule[staff.id]?.[d];
                const canAddSlot = (slot: string) => busyStatus !== 'off'
                    && !(busyStatus === 'morning' && /[123]/.test(slot))
                    && !(busyStatus === 'afternoon' && /[456]/.test(slot));

                // 1. Overtime Ca 2,5 on Sat, Sun (T7-CN)
                if (config.autoAddWeekendShifts && isSatSun) {
                    if (!newShift.includes('2') && canAddSlot('2')) {
                        newShift += '2';
                        added += '2';
                    }
                    if (!newShift.includes('5') && canAddSlot('5')) {
                        newShift += '5';
                        added += '5';
                    }
                }

                // 2. Overtime Ca 1 on Sat, Sun (T7-CN)
                if (config.autoAddWeekendShift1 && isSatSun && !newShift.includes('1') && canAddSlot('1')) {
                    newShift += '1';
                    added += '1';
                }

                if (added) {
                    newShift = newShift.split('').sort().join('');
                    let newRole = newShift;
                    const match = info.role.match(/\(([^)]+)\)/);
                    if (match) {
                        newRole = `${newShift} (${match[1]})`;
                    }
                    
                    staff.schedule[d] = {
                        ...info,
                        shift: newShift,
                        role: newRole,
                        addedWeekendShifts: (info.addedWeekendShifts || "") + added,
                        isManual: true
                    };
                }
            }
        }
    });

    refreshAllStats();
    return refinedList;
};


export const calculateTotalHoursForWeek = (staff: StaffMember, startDay: number, endDay: number): number => {
    let total = 0;
    for (let d = startDay; d <= endDay; d++) {
        if (d >= staff.schedule.length) continue;
        const info = staff.schedule[d];
        if (info && info.role !== 'OFF') {
            const cleanStr = info.shift.replace(/[^0-9]/g, '');
            for (const char of cleanStr) { if (HOURS_CONFIG[char]) total += HOURS_CONFIG[char]; }
        }
    }
    return total;
};

export const calculateSpecialHoursForWeek = (staff: StaffMember, startDay: number, endDay: number, includeTn: boolean = true): number => {
    let total = 0;
    for (let d = startDay; d <= endDay; d++) {
        if (d >= staff.schedule.length) continue;
        const info = staff.schedule[d];
        if (info && (info.role.includes('(GH)') || info.role.includes('(Kho)') || (includeTn && info.role.includes('(TN)')))) {
            const cleanStr = info.shift.replace(/[^0-9]/g, '');
            for (const char of cleanStr) { if (HOURS_CONFIG[char]) total += HOURS_CONFIG[char]; }
            if (info.addedWeekendShifts) {
                for (const char of info.addedWeekendShifts) {
                    if (HOURS_CONFIG[char]) total -= HOURS_CONFIG[char];
                }
            }
        }
    }
    return total;
};

export const calculateNormalHoursForWeek = (staff: StaffMember, startDay: number, endDay: number): number => {
    let total = 0;
    for (let d = startDay; d <= endDay; d++) {
        if (d >= staff.schedule.length) continue;
        const info = staff.schedule[d];
        if (info && info.role !== 'OFF') {
            if (!info.role.includes('(')) {
                const cleanStr = info.shift.replace(/[^0-9]/g, '');
                for (const char of cleanStr) { if (HOURS_CONFIG[char]) total += HOURS_CONFIG[char]; }
            } else {
                if (info.addedWeekendShifts) {
                    for (const char of info.addedWeekendShifts) {
                        if (HOURS_CONFIG[char]) total += HOURS_CONFIG[char];
                    }
                }
            }
        }
    }
    return total;
};

export const recalculateStatsForWeek = (staff: StaffMember, startDay: number, endDay: number): StaffStats => {
  const weeklyStats: StaffStats = { gh: 0, kho: 0, tn: 0, offDays: 0, swapCount: 0 };
  for (let d = startDay; d <= endDay; d++) {
    if (d >= staff.schedule.length) continue;
    const info = staff.schedule[d];
    if (info) {
      if (info.role.includes('(GH)')) weeklyStats.gh++;
      if (info.role.includes('(Kho)')) weeklyStats.kho++;
      if (info.role.includes('(TN)')) weeklyStats.tn++;
      if (info.role === 'OFF') weeklyStats.offDays++;
    }
  }
  return weeklyStats;
};

export const isContiguous = (shiftCode: string): boolean => {
    if (!shiftCode || !/^\d+$/.test(shiftCode)) return true;
    const digits = shiftCode.split('').map(Number).sort((a, b) => a - b);
    for (let i = 0; i < digits.length - 1; i++) {
        if (digits[i + 1] !== digits[i] + 1) return false;
    }
    return true;
};

export const findAutomaticReplacement = (shiftToCover: string, dayIndex: number, allStaff: StaffMember[], excludeId: string, busySchedule: BusySchedule, includeTn: boolean = true): SolutionAction[] | null => {
    const vacantDigits = new Set(shiftToCover.split('').filter(d => /\d/.test(d)));
    if (vacantDigits.size === 0) return null;

    const potentialPartners = allStaff.filter(s => {
        const isManagerOrReception = s.department.toLowerCase().includes('quản lý') || s.department.toLowerCase().includes('tiếp đón');
        if (s.id === excludeId || isManagerOrReception) return false;
        const busyStatus = busySchedule[s.id]?.[dayIndex];
        if (busyStatus === 'off') return false;
        const sched = s.schedule[dayIndex];
        return sched && !sched.role.includes('(') && !sched.isManual;
    }).sort((a, b) => calculateSpecialHours(a, includeTn) - calculateSpecialHours(b, includeTn));

    const findSplitCover = (partners: StaffMember[], required: Set<string>): SolutionAction[] | null => {
        if (required.size === 0) return [];
        if (partners.length === 0) return null;
        const partner = partners[0];
        const remainingPartners = partners.slice(1);
        const originalShift = partner.schedule[dayIndex]!.shift;
        const originalDigits = new Set(originalShift.split(''));
        const canContribute = new Set([...required].filter(d => !originalDigits.has(d)));
        const canContributeArr = Array.from(canContribute);
        for (let i = 1; i < (1 << canContributeArr.length); i++) {
            const subset = new Set<string>();
            for (let j = 0; j < canContributeArr.length; j++) if ((i >> j) & 1) subset.add(canContributeArr[j]);
            const potentialNewDigits = new Set([...originalDigits, ...subset]);
            const potentialNewCode = Array.from(potentialNewDigits).sort().join('');
            if (isContiguous(potentialNewCode)) {
                const newRequired = new Set(required);
                subset.forEach(d => newRequired.delete(d));
                const subSolution = findSplitCover(remainingPartners, newRequired);
                if (subSolution !== null) {
                    return [{ staff: partner, originalShift: partner.schedule[dayIndex]!, newShift: { shift: potentialNewCode, role: potentialNewCode } }, ...subSolution];
                }
            }
        }
        return findSplitCover(remainingPartners, required);
    };
    return findSplitCover(potentialPartners, vacantDigits);
};

/**
 * Sinh mẫu Ca Xoay xác định khớp Yêu cầu — giữ tên cũ cho nơi đang gọi; thuật toán thật ở utils/patternOptimizer.ts
 * (2026-12-01: bản tham lam cũ ra mẫu ⌈N/2⌉ mục vượt trần giờ và dư nặng, xem chú thích đầu file đó).
 * Trả về mẫu dài đúng `totalStaff` mục (mỗi NV một mục mỗi ngày → số người mỗi khung cố định).
 */
export const generateDeterministicPattern = (
    totalStaff: number,
    requirements: { [slot: string]: number },
    commonShiftCodes: string[],
    maxHoursPerMonth: number = 208,
    hourConfig: { [key: string]: number } = HOURS_CONFIG,
): string[] => suggestRotationPattern({
    staffCount: totalStaff,
    requirements,
    allowedCodes: commonShiftCodes,
    maxHoursPerMonth,
    hourConfig,
    mode: 'match',
}).pattern;

export const generateBalancingFeedback = (currentStats: MonthlyStats, previousStats: MonthlyStats): BalancingFeedback => {
    const reduced: string[] = [];
    const increased: string[] = [];
    const staffIds = Object.keys(currentStats);
    if (staffIds.length === 0) return { reduced: [], increased: [], message: '' };
    let totalAll = 0;
    staffIds.forEach(id => totalAll += currentStats[id].totalSpecialHours);
    const avg = totalAll / staffIds.length;
    staffIds.forEach(id => {
        const stat = currentStats[id];
        if (stat.totalSpecialHours > avg * 1.1) reduced.push(id.split(' - ')[1] || id);
        else if (stat.totalSpecialHours < avg * 0.9) increased.push(id.split(' - ')[1] || id);
    });
    return { reduced, increased, message: `Hệ thống đã tự động cân bằng giờ công dựa trên định mức nhân sự.` };
};
