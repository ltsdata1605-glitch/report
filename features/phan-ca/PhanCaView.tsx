import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { AppIcon } from '../../components/shared/ui/icon/AppIcon';
import './phanca.css';
import { exportToImage, generateBusyTemplateTSV } from './utils/exportUtils';
import { startExportJob } from '../../components/shared/export';
import { recalculateStatsForStaff, calculateTotalHours, calculateSpecialHours, findAutomaticReplacement, autoRefineSchedule, generateBalancingFeedback } from './utils/scheduleUtils';
import { parseStaffFromExcelBuffer } from './utils/excelImport';
import { splitCalendarWeeks } from './utils/weekUtils';
import * as idb from './db/idb';
import { uploadStaffListIfManager } from './services/staffShareService';
import Controls from './components/Controls';
import Legend from './components/Legend';
import ScheduleTable from './components/ScheduleTable';
import VerticalIndividualSchedule from './components/VerticalIndividualSchedule';
import MobileStaffDayView from './components/MobileStaffDayView';
import { Tabs } from '../../components/shared/ui/Tabs';
import EditRulesModal from './components/EditRulesModal';
import EditShiftModal from './components/EditShiftModal';
import DailyStatsTable from './components/DailyStatsTable';
import ImportStaffModal from './components/ImportStaffModal';
import EditPatternModal from './components/EditPatternModal';
import SuggestionModal from './components/SuggestionModal';
import HistoryModal from './components/HistoryModal';
import GoogleSheetExportModal from './components/GoogleSheetExportModal';
import ConflictListModal from './components/ConflictListModal';
import BusyReportModal from './components/BusyReportModal';
import AiSuggestPatternModal from './components/AiSuggestPatternModal';
import SbhGenderBanner, { describeSbhBoost } from './components/SbhGenderBanner';
import { PhanCaToolbar } from './components/PhanCaToolbar';
import { ConfirmDialog } from '../../components/shared/ui/ConfirmDialog';
import { Button } from '../../components/shared/ui/Button';
import { SectionCard } from '../../components/shared/ui/SectionCard';
import { SectionHeader } from '../../components/shared/ui/SectionHeader';
import { Banner } from '../../components/shared/ui/Banner';
import { EmptyState } from '../../components/shared/ui/EmptyState';
import { exportScheduleToGoogleSheet } from './services/googleSheetsExport';
import { usePhanCaData } from './hooks/usePhanCaData';
import {
  StaffMember,
  ScheduleInfo,
  SchedulingRules,
  BalancingFeedback,
  EditShiftModalInfo,
  ImportedStaff,
  StaffWithGender,
  BusySchedule,
  MonthlyStats,
  ScheduleConfig,
  StaffInitialData,
  SbhGenderBoost,
  RequirementsByDepartment
} from './types';
import { createFullSchedule, lichKhopSoNgay } from './services/scheduleService';
import { abbreviateVietnameseName } from './utils/stringUtils';
import { DEFAULT_DEPARTMENT_PATTERNS, rotateArray, ZERO_REQUIREMENTS } from './constants';
import { resolveDepartmentRequirement, summarizeCoverage, patternSupplyPerSlot, TIME_SLOTS } from './utils/requirements';
import { findKhoCompositionIssues } from './utils/khoComposition';
import { estimateSbhGenderBounds, hasWorkingDay, isSbhBalancedStaff, SBH_GAP_TOLERANCE, summarizeSbhByGender, targetSbhGap } from './utils/sbhGender';
import { computeRoleDayTargets } from './utils/roleTargets';
import { useSbhSpreadVerdict } from './hooks/useSbhSpreadVerdict';
import { suggestRotationPattern, roleCodeMinimums } from './utils/patternOptimizer';
import { normalizePatternCode } from './utils/patternValidation';
const App: React.FC = () => {
  const {
    isImportingRef,
    hydratedScopeRef,
    monthYear, setMonthYear,
    startDay, setStartDay,
    duration, setDuration,
    supermarkets, setSupermarkets,
    currentSupermarket, setCurrentSupermarket,
    staffList, setStaffList,
    targets, setTargets,
    scheduleHistory, setScheduleHistory,
    nams, setNams,
    nus, setNus,
    rules, setRules,
    departmentPatterns, setDepartmentPatterns,
    dailyRequirements,
    requirementsByDept, setRequirementsByDept,
    busySchedule,
    departmentFilter, setDepartmentFilter,
    includeTnInSbh, setIncludeTnInSbh,
    autoAddWeekendShifts, setAutoAddWeekendShifts,
    autoAddWeekendShift1, setAutoAddWeekendShift1,
    sbhGenderBoost, setSbhGenderBoost,
    shiftDefinitions, setShiftDefinitions,
    unresolvedConflicts, setUnresolvedConflicts,
    isDbLoaded,
    isDataLoadedForSupermarket, setIsDataLoadedForSupermarket,
    year, month,
    uniqueDepartments,
    staffCountByDept,
    getKey,
    showToast,
    handleSupermarketChange,
    confirmDeleteStaffList,
    logHistory,
    user, userRole, departmentId,
  } = usePhanCaData();
  const [onboardingStep, setOnboardingStep] = useState<number>(0);
  // Điện thoại: 'bang' = bảng cả nhóm (như cũ) · 'nhanVien' = xem từng nhân viên theo ngày (2026-10-30). Trên máy tính luôn là bảng.
  const [cheDoXem, setCheDoXem] = useState<'bang' | 'nhanVien'>('bang');
  const [isEditRulesModalOpen, setEditRulesModalOpen] = useState(false);
  const [isEditShiftModalOpen, setEditShiftModalOpen] = useState(false);
  const [isImportModalOpen, setImportModalOpen] = useState(false);
  const [isEditPatternModalOpen, setEditPatternModalOpen] = useState(false);
  const [isHistoryModalOpen, setHistoryModalOpen] = useState(false);
  const [isConflictModalOpen, setConflictModalOpen] = useState(false);
  // Confirm Dialog State
  const [confirmDialog, setConfirmDialog] = useState<{
      isOpen: boolean;
      title: string;
      message: string;
      onConfirm: () => void;
      variant?: 'danger' | 'warning' | 'info' | 'success';
      confirmText?: string;
  }>({ isOpen: false, title: '', message: '', onConfirm: () => {} });
  const showConfirm = (options: { title: string; message: string; onConfirm: () => void; variant?: 'danger' | 'warning' | 'info' | 'success'; confirmText?: string; }) => {
      setConfirmDialog({ ...options, isOpen: true });
  };
  const closeConfirm = () => setConfirmDialog(prev => ({ ...prev, isOpen: false }));
  const [balancingFeedback, setBalancingFeedback] = useState<BalancingFeedback | null>(null);

  const [editingRuleKey, setEditingRuleKey] = useState<'kho' | 'tn' | 'gh' | null>(null);
  const [editingCellInfo, setEditingCellInfo] = useState<EditShiftModalInfo | null>(null);
  const [employeeToDelete, setEmployeeToDelete] = useState<string | null>(null);
  const [importedStaff, setImportedStaff] = useState<ImportedStaff[]>([]);
  const [statsDay, setStatsDay] = useState<number>(1);
  const [isExportingImage, setIsExportingImage] = useState(false);
  const [staffListForExport, setStaffListForExport] = useState<StaffMember[] | null>(null);
  const [weeklyExportConfig, setWeeklyExportConfig] = useState<{start: number, end: number} | null>(null);
  const [currentHighlightedId, setCurrentHighlightedId] = useState<string | null>(null);
  const [exportTitle, setExportTitle] = useState<string>('');
  const tableRef = useRef<HTMLTableElement>(null);
  const exportContainerRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const busyFileInputRef = useRef<HTMLInputElement>(null);
  const durationDebounceTimer = useRef<number | null>(null);
  // Yêu cầu vừa sửa trong hộp Ca Xoay — "Lưu Thay Đổi" ghi Yêu cầu rồi tạo lịch NGAY trong cùng lượt bấm, lúc state chưa kịp cập nhật.
  const pendingRequirementsRef = useRef<RequirementsByDepartment | null>(null);
  const handleDeleteStaffList = () => {
      showConfirm({
          title: 'Xóa danh sách nhân viên',
          message: 'Bạn có chắc chắn muốn xóa danh sách nhân viên hiện tại? Lịch phân ca, mẫu ca, và lịch bận cũng sẽ bị xóa.',
          variant: 'danger',
          confirmText: 'Xác nhận Xóa',
          onConfirm: () => { closeConfirm(); confirmDeleteStaffList(); },
      });
  };
  const handleImportClick = () => fileInputRef.current?.click();
  const handleFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async (e) => {
        try {
            const data = new Uint8Array(e.target?.result as ArrayBuffer);
            const imported = await parseStaffFromExcelBuffer(data);
            if (imported.length > 0) { setImportedStaff(imported); setImportModalOpen(true); }
            else showToast("Không tìm thấy dữ liệu nhân viên hợp lệ.", 'error');
        } catch (error) { showToast("Lỗi khi xử lý file Excel.", 'error'); }
        finally { if (fileInputRef.current) fileInputRef.current.value = ''; }
    };
    reader.readAsArrayBuffer(file);
  };
  const generateNewSchedule = useCallback((options: {
    forDepartment?: string;
    allDepartments?: boolean;
    busyScheduleOverride?: BusySchedule;
    patternsOverride?: { [key: string]: string[] };
    rulesOverride?: SchedulingRules;
    namsOverride?: StaffInitialData[];
    nusOverride?: StaffInitialData[];
    autoAddWeekendShiftsOverride?: boolean;
    autoAddWeekendShift1Override?: boolean;
    sbhGenderBoostOverride?: SbhGenderBoost;
    requirementsOverride?: RequirementsByDepartment;
  } = {}) => {
      const { forDepartment, allDepartments, busyScheduleOverride, patternsOverride, rulesOverride, namsOverride, nusOverride, autoAddWeekendShiftsOverride, autoAddWeekendShift1Override, sbhGenderBoostOverride, requirementsOverride } = options;
      const currentNams = namsOverride || nams;
      const currentNus = nusOverride || nus;
      if (!monthYear || isNaN(startDay) || isNaN(duration) || !(rulesOverride || rules) || (currentNams.length === 0 && currentNus.length === 0)) return;
      const [yearVal, monthVal] = monthYear.split('-').map(Number);
      (async () => {
        const d = new Date(yearVal, monthVal - 1, 1); d.setMonth(d.getMonth() - 1);
        const prevMonthYear = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
        const prevStatsKey = getKey(`monthly_stats-${prevMonthYear}`);
        const previousMonthStats = await idb.loadData<MonthlyStats>(prevStatsKey) || {};
        const config: ScheduleConfig = { 
            year: yearVal, 
            month: monthVal, 
            startDay, 
            duration, 
            includeTn: includeTnInSbh,
            autoAddWeekendShifts: autoAddWeekendShiftsOverride !== undefined ? autoAddWeekendShiftsOverride : autoAddWeekendShifts,
            autoAddWeekendShift1: autoAddWeekendShift1Override !== undefined ? autoAddWeekendShift1Override : autoAddWeekendShift1,
            sbhGenderBoost: sbhGenderBoostOverride !== undefined ? sbhGenderBoostOverride : sbhGenderBoost
        };
        const targetDepartment = allDepartments ? undefined : (forDepartment || departmentFilter);
        const effectiveRules = rulesOverride || rules;
        const effectivePatterns = patternsOverride || departmentPatterns;
        const effectiveBusySchedule = busyScheduleOverride || busySchedule;
        let namsToSchedule = currentNams; let nusToSchedule = currentNus;
        if (targetDepartment) {
            namsToSchedule = currentNams.filter(n => n.department === targetDepartment);
            nusToSchedule = currentNus.filter(n => n.department === targetDepartment);
        }
        if (namsToSchedule.length === 0 && nusToSchedule.length === 0) return;
        // Yêu cầu riêng TỪNG bộ phận (bộ phận Quản lý/Tiếp đón không bị bù theo Yêu cầu bán hàng như bản 30/11).
        const requirementForDepartment = (dept: string) => resolveDepartmentRequirement(dept, requirementsOverride || requirementsByDept, dailyRequirements);
        const { staffList: newStaffListForDept, targets: newTargets } = createFullSchedule({ config, nams: namsToSchedule, nus: nusToSchedule, rules: effectiveRules, departmentPatterns: effectivePatterns, requirementForDepartment, busySchedule: effectiveBusySchedule, previousMonthStats });
        const refinedStaffListForDept = autoRefineSchedule(newStaffListForDept, config, newTargets, effectiveBusySchedule, effectiveRules);
        let finalStaffList;
        if (targetDepartment && staffList.length > 0) {
            const otherDeptsStaff = staffList.filter(s => s.department !== targetDepartment);
            finalStaffList = [...otherDeptsStaff, ...refinedStaffListForDept];
        } else {
            finalStaffList = refinedStaffListForDept;
        }
        setStaffList(finalStaffList); setTargets(newTargets); setStatsDay(1);
        if (!targetDepartment) { setScheduleHistory([]); setUnresolvedConflicts([]); }
        setOnboardingStep(0);
        const currentStatsToSave: MonthlyStats = {};
        finalStaffList.forEach(staff => currentStatsToSave[staff.id] = { gh: staff.stats.gh, kho: staff.stats.kho, tn: staff.stats.tn, totalSpecialHours: calculateSpecialHours(staff, includeTnInSbh) });
        const currentStatsKey = getKey(`monthly_stats-${monthYear}`);
        await idb.saveData(currentStatsKey, currentStatsToSave);
        setBalancingFeedback(generateBalancingFeedback(currentStatsToSave, previousMonthStats));
      })();
  }, [monthYear, startDay, duration, nams, nus, rules, departmentPatterns, busySchedule, dailyRequirements, requirementsByDept, includeTnInSbh, autoAddWeekendShifts, autoAddWeekendShift1, sbhGenderBoost, staffList, departmentFilter, getKey]);
  useEffect(() => {
    if (durationDebounceTimer.current) clearTimeout(durationDebounceTimer.current);
    // Audit D06: trước đây chạy mỗi khi nams/nus/duration đổi — kể cả lúc NẠP dữ liệu đã lưu (mở tính
    // năng, đổi tháng) → 1 giây sau tự sinh lịch mới đè lên lịch đã sửa tay. Chỉ tự sinh khi CHƯA có
    // lịch cho phạm vi đang xem, hoặc lịch hiện có không khớp số ngày (người dùng đổi số ngày).
    const scheduleFitsDuration = lichKhopSoNgay(staffList, duration);
    if (isDbLoaded && isDataLoadedForSupermarket && (nams.length > 0 || nus.length > 0) && !scheduleFitsDuration) {
        durationDebounceTimer.current = window.setTimeout(() => generateNewSchedule({ allDepartments: true }), 1000);
    }
    return () => { if (durationDebounceTimer.current) clearTimeout(durationDebounceTimer.current); };
  }, [duration, isDbLoaded, isDataLoadedForSupermarket, nams, nus, staffList, generateNewSchedule]);
  const getSortedStaffForExport = (): StaffMember[] => {
    const staffListCopy = structuredClone(staffList) as StaffMember[];
    const hasImportIndex = staffListCopy.some(s => s.importIndex !== undefined);
    let depts: string[];
    if (hasImportIndex) {
        const getDeptMinIndex = (dept: string) => {
            const deptStaff = staffListCopy.filter(s => s.department === dept);
            return Math.min(...deptStaff.map(s => s.importIndex ?? 999999));
        };
        depts = [...new Set(staffListCopy.map(s => s.department))].sort((a, b) => {
            return getDeptMinIndex(a) - getDeptMinIndex(b);
        });
    } else {
        depts = [...new Set(staffListCopy.map(s => s.department))].sort();
    }
    let result: StaffMember[] = [];
    depts.forEach(dept => {
        const deptStaff = staffListCopy.filter(s => s.department === dept);
        if (hasImportIndex) {
            const sortedDeptStaff = deptStaff.sort((a, b) => {
                const indexA = a.importIndex ?? 999999;
                const indexB = b.importIndex ?? 999999;
                if (indexA !== indexB) return indexA - indexB;
                return a.name.localeCompare(b.name);
            });
            result.push(...sortedDeptStaff);
        } else {
            const namsInDept = deptStaff.filter(s => s.gender === 'Nam').sort((a: StaffMember, b: StaffMember) => a.name.localeCompare(b.name));
            const nusInDept = deptStaff.filter(s => s.gender === 'Nu').sort((a: StaffMember, b: StaffMember) => a.name.localeCompare(b.name));
            let i = 0, j = 0;
            while (i < namsInDept.length || j < nusInDept.length) {
                if (i < namsInDept.length) result.push(namsInDept[i++]);
                if (j < nusInDept.length) result.push(nusInDept[j++]);
            }
        }
    });
    return result;
  };
  const handleAutoAddWeekendShiftsChange = useCallback((checked: boolean) => {
    setAutoAddWeekendShifts(checked);
    logHistory(checked ? "Tự động tăng ca 2,5 T7-CN" : "Gỡ tự động tăng ca 2,5 T7-CN");
    generateNewSchedule({ autoAddWeekendShiftsOverride: checked });
  }, [generateNewSchedule, logHistory]);
  const handleAutoAddWeekendShift1Change = useCallback((checked: boolean) => {
    setAutoAddWeekendShift1(checked);
    logHistory(checked ? "Tự động tăng ca 1 T7-CN" : "Gỡ tự động tăng ca 1 T7-CN");
    generateNewSchedule({ autoAddWeekendShift1Override: checked });
  }, [generateNewSchedule, logHistory, setAutoAddWeekendShift1]);
  const handleSbhGenderBoostChange = useCallback((boost: SbhGenderBoost) => {
    setSbhGenderBoost(boost);
    logHistory(`Ưu tiên SBH: ${describeSbhBoost(boost)}`);
    generateNewSchedule({ sbhGenderBoostOverride: boost });
  }, [generateNewSchedule, logHistory, setSbhGenderBoost]);
  // --- XUẤT ẢNH ---
  const handleExportAll = async () => {
    setIsExportingImage(true);
    setStaffListForExport(getSortedStaffForExport());
    setExportTitle(`Lịch Công Tác: ${currentSupermarket || 'Cửa Hàng'}`);
    setWeeklyExportConfig(null);
    const [yearVal, monthVal] = monthYear.split('-').map(Number);
    const filename = `Lịch Toàn Bộ - Tháng ${monthVal}-${yearVal}.png`;
    setTimeout(() => {
        exportToImage(exportContainerRef, filename).finally(() => {
            setIsExportingImage(false);
            setStaffListForExport(null);
            setExportTitle('');
        });
    }, 400);
  };
  const handleExportWeekly = async () => {
    const list = getSortedStaffForExport();
    if (list.length === 0) return showToast("Chưa có lịch để xuất.", 'error');
    setIsExportingImage(true);
    setStaffListForExport(list);
    const [yearVal, monthVal] = monthYear.split('-').map(Number);
    const weeks = splitCalendarWeeks(yearVal, monthVal, startDay, duration);
    // Bảng tiến trình chung (components/shared/export): thanh %, Huỷ, tổng kết tuần lỗi
    const job = startExportJob({ title: 'Xuất lịch theo tuần', total: weeks.length });
    try {
        for (let i = 0; i < weeks.length; i++) {
            if (job.cancelled) break;
            const week = weeks[i];
            const nhan = `Tuần ${i + 1} (ngày ${week.start}–${week.end})`;
            job.item(i, nhan);
            setWeeklyExportConfig(week);
            setExportTitle(`Lịch Tuần ${i + 1} - ${currentSupermarket}`);
            await new Promise(resolve => setTimeout(resolve, 800));
            try {
                await exportToImage(exportContainerRef, `Lịch Tuần ${i + 1} - Tháng ${monthVal}-${yearVal}.png`);
                job.result(nhan, 'ok');
            } catch (err) {
                job.result(nhan, 'failed', err instanceof Error ? err.message : undefined);
            }
            await new Promise(resolve => setTimeout(resolve, 300));
        }
    } finally {
        job.finish();
        setWeeklyExportConfig(null);
        setStaffListForExport(null);
        setIsExportingImage(false);
        setExportTitle('');
    }
  };
  const handleExportIndividual = () => {
    const list = getSortedStaffForExport();
    if (list.length === 0) return showToast("Chưa có lịch để xuất.", 'error');
    showConfirm({
        title: 'Xuất Lịch Cá Nhân',
        message: 'Hệ thống sẽ tiến hành xuất file cho từng nhân viên. Bạn có đồng ý?',
        variant: 'info',
        confirmText: 'Đồng ý',
        onConfirm: async () => {
            closeConfirm();
            setIsExportingImage(true);
            setWeeklyExportConfig(null);
            const [yearVal, monthVal] = monthYear.split('-').map(Number);
            const job = startExportJob({ title: 'Xuất lịch cá nhân', total: list.length });
            try {
                for (let i = 0; i < list.length; i++) {
                    if (job.cancelled) break;
                    const staff = list[i];
                    const nhan = staff.name.split(' - ')[1] || staff.name;
                    job.item(i, nhan);
                    setStaffListForExport([staff]);
                    setExportTitle(staff.name);
                    await new Promise(resolve => setTimeout(resolve, 1000));
                    const sanitizedStaffName = staff.name.replace(/[\\/:*?"<>|]/g, '').trim();
                    try {
                        await exportToImage(exportContainerRef, `Lịch Cá Nhân - ${sanitizedStaffName} - Tháng ${monthVal}-${yearVal}.png`);
                        job.result(nhan, 'ok');
                    } catch (err) {
                        console.warn("Export error:", err);
                        job.result(nhan, 'failed', err instanceof Error ? err.message : undefined);
                    }
                    await new Promise(resolve => setTimeout(resolve, 400));
                }
            } finally {
                job.finish();
                setStaffListForExport(null);
                setIsExportingImage(false);
                setExportTitle('');
            }
        }
    });
  };
  const handleExportExcel = async () => {
    if (!nams.length && !nus.length) return showToast("Chưa có dữ liệu.", 'error');
    const XLSX = await import('xlsx');
    const sortedList = getSortedStaffForExport();
    const [yearVal, monthVal] = monthYear.split('-').map(Number);
    const data: (string | number)[][] = [['LỊCH PHÂN CA'], ['HỌ VÀ TÊN', 'SBH', 'TỔNG', ...Array.from({length: duration}, (_, i) => `Ngày ${i+1}`)]];
    sortedList.forEach(staff => {
        const row = [staff.name, Math.round(calculateSpecialHours(staff, includeTnInSbh)), Math.round(calculateTotalHours(staff))];
        for (let d = 1; d <= duration; d++) row.push(staff.schedule[d]?.role || '');
        data.push(row);
    });
    const ws = XLSX.utils.aoa_to_sheet(data);
    const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, "Lich");
    XLSX.writeFile(wb, `Lich_${monthVal}_${yearVal}.xlsx`);
  };
  const handleExportGoogleSheet = async () => {
    await exportScheduleToGoogleSheet({
        nams, nus, monthYear, duration, startDay, includeTnInSbh,
        getSortedStaffForExport, showToast,
    });
  };
  const handleSaveShift = (newShiftData: ScheduleInfo) => {
    if (!editingCellInfo) return;
    const { employeeId, dayIndex } = editingCellInfo;
    setStaffList(currentStaffList => {
      const newStaffList = structuredClone(currentStaffList);
      const staff = newStaffList.find((s: StaffMember) => s.id === employeeId);
      if (staff) {
        const originalShift = staff.schedule[dayIndex] || { role: 'Trống', shift: 'Trống' };
        if (JSON.stringify(originalShift) !== JSON.stringify(newShiftData)) {
            staff.stats.swapCount++;
            addChangeHistory(staff, dayIndex, originalShift.role, newShiftData.role);
        }
        staff.schedule[dayIndex] = { ...newShiftData, isManual: true };
        staff.stats = recalculateStatsForStaff(staff);
      }
      return newStaffList;
    });
    setUnresolvedConflicts(prev => prev.filter(c => !(c.employeeId === employeeId && c.dayIndex === dayIndex)));
    setEditShiftModalOpen(false); setEditingCellInfo(null);
  };
  const addChangeHistory = (staff: StaffMember, dayIndex: number, fromRole: string, toRole: string) => {
      const [yearVal, monthVal] = monthYear.split('-').map(Number);
      const dateString = `${new Date(yearVal, monthVal - 1, startDay + dayIndex - 1).getDate()}/${monthVal}`;
      staff.changeHistory.push({ dayIndex, date: dateString, from: fromRole, to: toRole });
  };
  const handleDeleteEmployee = useCallback((id: string) => {
      setEmployeeToDelete(id);
  }, []);
  const handleEditShift = useCallback((id: string, d: number) => {
      setStaffList(currentList => {
          const staff = currentList.find(s => s.id === id);
          if (!staff) return currentList;
          const [yearVal, monthVal] = monthYear.split('-').map(Number);
          const dateString = `${new Date(yearVal, monthVal - 1, startDay + d - 1).getDate()}/${monthVal}`;
          const currentShift = staff.schedule[d] || { shift: 'Trống', role: 'Trống' };
          const isSpecialShift = (currentShift.role || '').includes('(');
          setEditingCellInfo({
              employeeId: id,
              dayIndex: d,
              employeeName: staff.name,
              department: staff.department,
              gender: staff.gender,
              date: dateString,
              currentShift,
              isSpecialShift,
              employeeStats: staff.stats,
              changeHistory: staff.changeHistory
          });
          setEditShiftModalOpen(true);
          return currentList;
      });
  }, [monthYear, startDay]);
  const scheduleConfig = useMemo(() => ({
    year,
    month,
    startDay,
    duration
  }), [year, month, startDay, duration]);
  // Yêu cầu của bộ phận đang xem + đối chiếu với lịch HIỆN TẠI (tính lại sau mọi lần tạo lịch, sửa tay, đổi Yêu cầu, realtime).
  const viewRequirement = useMemo(
    () => resolveDepartmentRequirement(departmentFilter, requirementsByDept, dailyRequirements),
    [departmentFilter, requirementsByDept, dailyRequirements],
  );
  const coverage = useMemo(() => {
    // Chưa có lịch cho bộ phận này (đang chờ tự sinh / chưa bấm Tạo lịch) → không đối chiếu, tránh báo "thiếu" toàn bảng.
    const deptStaff = staffList.filter(s => s.department === departmentFilter && s.schedule.some(info => !!info?.shift));
    return deptStaff.length > 0 ? summarizeCoverage(deptStaff, scheduleConfig, viewRequirement, departmentFilter) : null;
  }, [staffList, scheduleConfig, viewRequirement, departmentFilter]);
  // Mẫu ca của bộ phận tự cấp bao nhiêu người mỗi khung (khi cả bộ phận đi làm) — nguyên nhân chính của DƯ (đo 2026-12-01: ~90%).
  const patternSupply = useMemo(
    () => patternSupplyPerSlot(departmentPatterns[departmentFilter] || [], staffCountByDept[departmentFilter] || 0),
    [departmentPatterns, departmentFilter, staffCountByDept],
  );
  // Mức dư THẤP NHẤT có thể với số người + mã ca của bộ phận (tính như Gợi ý ca xoay, vài chục ms): mẫu đang dùng đã ở mức này
  // thì không khuyên "dùng Gợi ý" nữa (tránh vòng lặp vô nghĩa) mà nói rõ phần dư là bắt buộc.
  const minimalOverPerDay = useMemo(() => {
    const staffCount = staffCountByDept[departmentFilter] || 0;
    const codes = [...new Set((departmentPatterns[departmentFilter] || []).map(c => normalizePatternCode(c)).filter((c): c is string => !!c))];
    if (!viewRequirement || staffCount === 0 || codes.length === 0) return null;
    const best = suggestRotationPattern({ staffCount, requirements: viewRequirement, allowedCodes: codes, maxHoursPerMonth: 208, mode: 'match', minCodeCounts: roleCodeMinimums(rules), days: duration });
    return best.evaluation ? best.evaluation.personSlotsOver / duration : null;
  }, [staffCountByDept, departmentFilter, departmentPatterns, viewRequirement, rules, duration]);
  const khoIssues = useMemo(() => findKhoCompositionIssues(staffList, scheduleConfig, rules), [staffList, scheduleConfig, rules]);
  // "Ưu tiên SBH: Nữ/Nam cao hơn X giờ" có đạt không (đo trên lịch HIỆN TẠI của bộ phận đang xem) + cận lý thuyết để nói vì sao
  // không thể đạt (vd GH 2 ca/ngày chỉ Nam). Trước 2026-12-01 không có gì báo — chủ dự án chọn "Nữ cao hơn" mà Nam vẫn cao hơn.
  const sbhGenderStatus = useMemo(() => {
    const deptStaff = staffList.filter(s => s.department === departmentFilter && isSbhBalancedStaff(s) && hasWorkingDay(s));
    const summary = summarizeSbhByGender(deptStaff, includeTnInSbh);
    if (!summary) return null;
    // null = "Đều từng người" (không đặt mục tiêu giữa hai giới); 0 = Nam = Nữ; ±X = Nữ/Nam cao hơn X giờ.
    const target = targetSbhGap(sbhGenderBoost);
    const bounds = target === null ? null : estimateSbhGenderBounds({ rules, nam: summary.nam, nu: summary.nu, includeTn: includeTnInSbh, ...scheduleConfig });
    return { target, summary, bounds, reached: target === null ? null : Math.abs(summary.gap - target) <= SBH_GAP_TOLERANCE };
  }, [sbhGenderBoost, staffList, departmentFilter, includeTnInSbh, rules, scheduleConfig]);
  // Mục tiêu số ngày Kho/TN/GH THEO GIỚI (2026-12-04): cùng mô hình bộ cân bằng nhắm tới — vai trò chỉ một giới, cơ cấu Kho T2/T5,
  // mức "Ưu tiên SBH". Quy tắc áp cho TỪNG bộ phận (nút "Tạo lịch" xếp riêng bộ phận đang xem) → đếm người trong bộ phận đang xem:
  // có lịch → người cân SBH có ngày làm; chưa có lịch → danh sách NV có mẫu ca.
  const roleDayTargets = useMemo(() => {
    const inDept = (s: { department: string }) => !departmentFilter || departmentFilter === 'all' || s.department === departmentFilter;
    let nam: number;
    let nu: number;
    const deptSchedule = staffList.filter(s => inDept(s) && isSbhBalancedStaff(s) && hasWorkingDay(s));
    if (deptSchedule.length > 0) {
      nam = deptSchedule.filter(s => s.gender === 'Nam').length;
      nu = deptSchedule.length - nam;
    } else {
      const eligible = (s: StaffInitialData) => inDept(s) && isSbhBalancedStaff(s) && (departmentPatterns[s.department]?.length ?? 0) > 0;
      nam = nams.filter(eligible).length;
      nu = nus.filter(eligible).length;
    }
    return computeRoleDayTargets({ rules, nam, nu, includeTn: includeTnInSbh, ...scheduleConfig, targetGap: targetSbhGap(sbhGenderBoost) });
  }, [staffList, nams, nus, departmentFilter, departmentPatterns, rules, includeTnInSbh, scheduleConfig, sbhGenderBoost]);
  // Ô "Chênh SBH" đỏ vì KHÔNG THỂ ≤ 3h cùng ưu tiên đang chọn (chứng minh theo số ca) hay vì lịch chưa khéo.
  const spreadVerdict = useSbhSpreadVerdict({ staffList, rules, includeTn: includeTnInSbh, config: scheduleConfig, boost: sbhGenderBoost, spread: targets?.sbhDiff });
  const handleEditRule = useCallback((k: 'kho' | 'tn' | 'gh') => {
    setEditingRuleKey(k);
    setEditRulesModalOpen(true);
  }, []);
  const handleShowConflicts = useCallback(() => {
    setConflictModalOpen(true);
  }, []);
  const handleGenerateClick = useCallback(() => {
    generateNewSchedule();
  }, [generateNewSchedule]);
  const handleDateControlClick = useCallback(() => {
    if (onboardingStep === 3) setOnboardingStep(4);
  }, [onboardingStep]);
  const handleSwapShifts = useCallback((id1: string, id2: string, dayIndex: number) => {
      setStaffList(prev => {
          const idx1 = prev.findIndex(s => s.id === id1);
          const idx2 = prev.findIndex(s => s.id === id2);
          if (idx1 === -1 || idx2 === -1) return prev;
          const newList = [...prev];
          // Clone deep targets
          const s1 = { ...newList[idx1], schedule: [...newList[idx1].schedule], stats: { ...newList[idx1].stats }, changeHistory: [...(newList[idx1].changeHistory || [])] };
          const s2 = { ...newList[idx2], schedule: [...newList[idx2].schedule], stats: { ...newList[idx2].stats }, changeHistory: [...(newList[idx2].changeHistory || [])] };
          const raw1 = s1.schedule[dayIndex];
          const raw2 = s2.schedule[dayIndex];
          // Handle empty shifts with empty string for cleanliness
          const shift1 = raw1 ? { ...raw1 } : { shift: '', role: '', isManual: false };
          const shift2 = raw2 ? { ...raw2 } : { shift: '', role: '', isManual: false };
          // Swap
          s1.schedule[dayIndex] = { 
              ...shift2, 
              isManual: true, 
              manualChangeInfo: { 
                  type: 'swap-initiator', 
                  originalShiftRole: shift1.role || 'Trống', 
                  partnerId: id2 
              } 
          };
          s2.schedule[dayIndex] = { 
              ...shift1, 
              isManual: true, 
              manualChangeInfo: { 
                  type: 'swap-partner', 
                  originalShiftRole: shift2.role || 'Trống', 
                  partnerId: id1 
              } 
          };
          // Update stats
          s1.stats = recalculateStatsForStaff(s1);
          s2.stats = recalculateStatsForStaff(s2);
          s1.stats.swapCount = (s1.stats.swapCount || 0) + 1;
          s2.stats.swapCount = (s2.stats.swapCount || 0) + 1;
          // History
          const [y, m] = monthYear.split('-').map(Number);
          const dateStr = `${new Date(y, m - 1, startDay + dayIndex - 1).getDate()}/${m}`;
          if (!s1.changeHistory) s1.changeHistory = [];
          s1.changeHistory.push({ 
              dayIndex, 
              date: dateStr, 
              from: shift1.role || 'Trống', 
              to: shift2.role || 'Trống',
              description: `Đổi ca với ${s2.name}`
          });
          if (!s2.changeHistory) s2.changeHistory = [];
          s2.changeHistory.push({ 
              dayIndex, 
              date: dateStr, 
              from: shift2.role || 'Trống', 
              to: shift1.role || 'Trống',
              description: `Đổi ca với ${s1.name}`
          });
          newList[idx1] = s1;
          newList[idx2] = s2;
          return newList;
      });
      setUnresolvedConflicts(prev => prev.filter(c => !((c.employeeId === id1 || c.employeeId === id2) && c.dayIndex === dayIndex)));
  }, [monthYear, startDay]);
  const handleConfirmImport = async (staffWithGenders: StaffWithGender[], supermarketName: string) => {
    isImportingRef.current = true; 
    try {
        const newNams = staffWithGenders.filter(s => s.gender === 'Nam').map(s => ({ name: s.name, department: s.department, importIndex: s.importIndex }));
        const newNus = staffWithGenders.filter(s => s.gender === 'Nu').map(s => ({ name: s.name, department: s.department, importIndex: s.importIndex }));
        const depts = [...new Set(staffWithGenders.map(s => s.department))];
        const patternsToSet: { [key: string]: string[] } = {};
        depts.forEach(dept => {
            if (dept.includes("Quản Lý") || dept.includes("Trưởng Ca")) patternsToSet[dept] = DEFAULT_DEPARTMENT_PATTERNS['BP Quản lý/Trưởng Ca'];
            else if (dept.includes("Tiếp Đón") || dept.includes("Thu Ngân")) patternsToSet[dept] = DEFAULT_DEPARTMENT_PATTERNS['BP Tiếp Đón Khách Hàng'];
            else patternsToSet[dept] = DEFAULT_DEPARTMENT_PATTERNS['BP All In One'];
        });
        const keyPrefix = `${supermarketName}::`;
        await idb.saveData(keyPrefix + 'nams', newNams);
        await idb.saveData(keyPrefix + 'nus', newNus);
        await idb.saveData(keyPrefix + 'departmentPatterns', patternsToSet);
        if (!supermarkets.includes(supermarketName)) {
            const updatedSupermarkets = [...supermarkets, supermarketName].sort();
            setSupermarkets(updatedSupermarkets); 
            await idb.saveData('meta_supermarkets', updatedSupermarkets);
        }
        setNams(newNams); 
        setNus(newNus); 
        setDepartmentPatterns(patternsToSet);
        setCurrentSupermarket(supermarketName);
        if (depts.length > 0) {
            setDepartmentFilter(depts[0]);
        } else {
            setDepartmentFilter('');
        }
        hydratedScopeRef.current = `${supermarketName}|${monthYear}`; // dữ liệu nhập là bản đúng của phạm vi này
        setIsDataLoadedForSupermarket(true);
        setImportModalOpen(false);
        // Chia sẻ danh sách NV lên biData/{maKho} để tài khoản cùng Kho dùng được
        if (user) {
            uploadStaffListIfManager(user, departmentId, userRole, newNams, newNus, supermarketName)
                .catch(e => console.warn('[Phân Ca] Lỗi upload danh sách NV dùng chung:', e));
        }
        setTimeout(() => {
            generateNewSchedule({
                forDepartment: depts.length > 0 ? depts[0] : '',
                namsOverride: newNams,
                nusOverride: newNus,
                patternsOverride: patternsToSet
            });
            isImportingRef.current = false;
        }, 300);
    } catch (error) {
        console.warn("Import error:", error);
        showToast("Có lỗi xảy ra khi lưu dữ liệu nhân viên.", 'error');
        isImportingRef.current = false;
    }
  };
  const hasStaff = nams.length > 0 || nus.length > 0;
  const hasPatternsForCurrentDept = (departmentPatterns[departmentFilter]?.length ?? 0) > 0;
  // LUÔN ĐẢM BẢO listForTable ĐƯỢC GOM NHÓM THEO BỘ PHẬN VÀ XEN KẼ GIỚI TÍNH
  const listForTable = useMemo(() => {
    if (staffListForExport) return staffListForExport;
    const baseList = staffList.filter(s => !departmentFilter || s.department === departmentFilter);
    const depts = [...new Set(baseList.map(s => s.department))].sort();
    let result: StaffMember[] = [];
    depts.forEach(dept => {
        const deptStaff = baseList.filter(s => s.department === dept);
        const namsInDept = deptStaff.filter(s => s.gender === 'Nam').sort((a: StaffMember, b: StaffMember) => a.name.localeCompare(b.name));
        const nusInDept = deptStaff.filter(s => s.gender === 'Nu').sort((a: StaffMember, b: StaffMember) => a.name.localeCompare(b.name));
        let i = 0, j = 0;
        while (i < namsInDept.length || j < nusInDept.length) {
            if (i < namsInDept.length) result.push(namsInDept[i++]);
            if (j < nusInDept.length) result.push(nusInDept[j++]);
        }
    });
    return result;
  }, [staffListForExport, staffList, departmentFilter]);
  const isIndividualExport = isExportingImage && staffListForExport && staffListForExport.length === 1 && !weeklyExportConfig;
  return (
    <div className="phanca-root phan-ca-layout min-h-dvh bg-slate-50 pb-20">
      {/* Bảng chờ / tiến trình xuất ảnh: dùng bảng chung components/shared/export (tự gắn vào trang) */}
      <PhanCaToolbar
          hasStaff={hasStaff}
          onImportClick={handleImportClick}
          onDeleteStaffList={handleDeleteStaffList}
          onOpenEditPattern={() => setEditPatternModalOpen(true)}
          onExportAll={handleExportAll}
          onExportWeekly={handleExportWeekly}
          onExportIndividual={handleExportIndividual}
          onExportExcel={handleExportExcel}
          onExportGoogleSheet={handleExportGoogleSheet}
      />
      <main className="max-w-[1600px] [--trang-max:1600px] mx-auto ycx-tranh-dock mt-3 lg:mt-6">
        {/* Chưa có nhân viên: nói rõ bước tiếp theo (trước chỉ thấy form mờ 40% và khối "DỮ LIỆU ĐANG TRỐNG" ở cuối trang). */}
        {!hasStaff && !isExportingImage && (
          <Banner
            tone="info"
            title="Bắt đầu bằng danh sách nhân viên"
            action={{ label: 'Nhập nhân viên', onClick: handleImportClick }}
            className="mb-3 lg:mb-4 mx-3 lg:mx-0"
            data-testid="phanca-chua-co-nv"
          >
            Chọn file Excel danh sách nhân viên (tải ở trang Quản lý phân ca của hệ thống), tạo ca xoay rồi bấm “Tạo lịch”.
          </Banner>
        )}
        <SectionCard className={`p-3 lg:p-6 mb-3 lg:mb-6 ${isExportingImage ? 'export-hidden' : ''}`}>
          <Controls
            monthYear={monthYear} setMonthYear={setMonthYear} startDay={startDay} setStartDay={setStartDay} duration={duration} setDuration={setDuration}
            onGenerate={handleGenerateClick} departments={uniqueDepartments} departmentFilter={departmentFilter} setDepartmentFilter={setDepartmentFilter}
            supermarkets={supermarkets} currentSupermarket={currentSupermarket} setSupermarket={handleSupermarketChange} onboardingStep={onboardingStep}
            hasStaff={hasStaff} hasPatternsForCurrentDept={hasPatternsForCurrentDept} onDateControlClick={handleDateControlClick}
          />
        </SectionCard>
        <SectionCard ref={exportContainerRef} className={isIndividualExport ? 'max-w-5xl mx-auto' : ''}>
          {!isIndividualExport && (
            <SectionHeader
              title={exportTitle || `LỊCH PHÂN CA - ${currentSupermarket || 'Cửa Hàng'}`}
              icon="calendar"
            >
              {!isExportingImage && (
                <Button variant="ghost" size="icon" onClick={() => setHistoryModalOpen(true)} title="Lịch sử thay đổi" className="text-slate-400">
                  <AppIcon name="clock" size="md" />
                </Button>
              )}
            </SectionHeader>
          )}
          
          <div className="p-3 lg:p-6 space-y-4">
            {!isIndividualExport && (
              <div>
                 <Legend 
                   targets={targets} 
                   onEditRule={handleEditRule} 
                   includeTnInSbh={includeTnInSbh} 
                   onIncludeTnInSbhChange={setIncludeTnInSbh} 
                   onboardingStep={onboardingStep} 
                   autoAddWeekendShifts={autoAddWeekendShifts}
                   onAutoAddWeekendShiftsChange={handleAutoAddWeekendShiftsChange}
                   autoAddWeekendShift1={autoAddWeekendShift1}
                   onAutoAddWeekendShift1Change={handleAutoAddWeekendShift1Change}
                   sbhGenderBoost={sbhGenderBoost}
                   onSbhGenderBoostChange={handleSbhGenderBoostChange}
                   sbhGenderGap={sbhGenderStatus ? { gap: sbhGenderStatus.summary.gap, reached: sbhGenderStatus.reached } : null}
                   roleTargets={roleDayTargets}
                   spreadVerdict={spreadVerdict}
                 />
              </div>
            )}

            <div className={isExportingImage ? 'export-hidden' : ''}>
               <DailyStatsTable
                  staffList={staffList} config={scheduleConfig} requirements={viewRequirement}
                  setRequirements={(r) => setRequirementsByDept(prev => ({ ...prev, [departmentFilter]: r }))}
                  selectedDay={statsDay} setSelectedDay={setStatsDay} departmentFilter={departmentFilter} unresolvedConflicts={unresolvedConflicts} onShowUnresolvedConflicts={handleShowConflicts}
               />
               {coverage && viewRequirement && (coverage.cellsUnder > 0 || coverage.cellsOver > 0) && (() => {
                 const fmt = (v: number) => (Math.round(v * 10) / 10).toLocaleString('vi-VN');
                 const reqText = TIME_SLOTS.map(slot => viewRequirement[slot] || 0).join('/');
                 const supplyText = patternSupply.map(v => Math.round(v)).join('/');
                 // Mẫu ca tự cấp dư ≥ 1 người ở khung nào đó → dư trong lịch là do MẪU, không phải do bộ xếp lịch.
                 const patternOverSupplies = TIME_SLOTS.some((slot, i) => patternSupply[i] - (viewRequirement[slot] || 0) >= 1);
                 const patternOverPerDay = TIME_SLOTS.reduce((sum, slot, i) => sum + Math.max(0, patternSupply[i] - (viewRequirement[slot] || 0)), 0);
                 // Mẫu đã ở mức dư thấp nhất có thể (vd 31 người, cần ≥1 mục 2345 cho Giao hàng → dư tối thiểu 2 người·khung/ngày).
                 const overIsMinimal = minimalOverPerDay !== null && patternOverPerDay <= minimalOverPerDay + 0.5;
                 const title = coverage.cellsUnder > 0
                   ? `Lịch thiếu người ở ${coverage.cellsUnder} ô (ngày × khung)${coverage.cellsOver > 0 ? `, dư ở ${coverage.cellsOver} ô` : ''} so với Yêu cầu`
                   : `Lịch dư trung bình ${fmt(coverage.overPerDay)} người·khung mỗi ngày so với Yêu cầu`;
                 return (
                   <Banner
                     tone={coverage.cellsUnder > 0 ? 'warning' : 'info'}
                     title={title}
                     className="mt-3"
                     action={{ label: 'Mở Ca Xoay → Gợi ý khớp yêu cầu', onClick: () => setEditPatternModalOpen(true) }}
                     data-testid="phanca-doi-chieu-yeu-cau"
                   >
                     {patternOverSupplies && overIsMinimal && coverage.cellsUnder === 0
                       ? `Đây là mức dư thấp nhất có thể với ${staffCountByDept[departmentFilter] || 0} người và các mã ca của bộ phận (mỗi người làm mỗi ngày, mẫu cần đủ mã ca cho Kho/Thu Ngân/Giao Hàng). Muốn bớt dư nữa: thêm mã ca ngắn vào mẫu, tăng Yêu cầu, hoặc cho bớt người làm ở bộ phận này.`
                       : patternOverSupplies
                       ? `Nguyên nhân chính: mẫu ca xoay của bộ phận cấp sẵn ${supplyText} người mỗi khung khi cả bộ phận đi làm, trong khi Yêu cầu là ${reqText}. Bộ xếp lịch không tự cắt giờ công của nhân viên — dùng Gợi ý ca xoay để tạo mẫu khớp Yêu cầu (xem trước số người và giờ công/người trước khi áp dụng).`
                       : coverage.cellsUnder > 0
                         ? 'Thường do có người nghỉ/bận hôm đó mà mẫu ca không đủ mã ca để bù. Kiểm tra lịch bận, hoặc tạo mẫu có dự phòng người nghỉ trong Gợi ý ca xoay.'
                         : 'Mẫu ca khớp Yêu cầu; phần dư phát sinh khi gán Kho/Thu Ngân/Giao Hàng không đổi chéo được ca. Có thể sửa tay ô dư.'}
                   </Banner>
                 );
               })()}
               {khoIssues.length > 0 && (
                 <Banner
                   tone="warning"
                   title={`Ca Kho thứ 2/thứ 5: ${khoIssues.length} ca chưa đúng cơ cấu “${rules.khoMonThuComposition === '1Nam1Nu' ? '1 Nam + 1 Nữ' : '2 Nam'}”`}
                   className="mt-3"
                   data-testid="phanca-co-cau-kho"
                 >
                   {khoIssues.slice(0, 4).map(issue => {
                     const date = new Date(scheduleConfig.year, scheduleConfig.month - 1, scheduleConfig.startDay + issue.dayIndex - 1);
                     return `${date.getDate()}/${date.getMonth() + 1} ca ${issue.shiftCode}: ${issue.nam} Nam, ${issue.nu} Nữ`;
                   }).join(' · ')}{khoIssues.length > 4 ? ' …' : ''}. Thường do không đủ người đúng giới tính rảnh hôm đó (nghỉ/bận) — đã xếp người khác để ca Kho không trống; có thể sửa tay hoặc đổi cơ cấu trong Quy tắc Kho.
                 </Banner>
               )}
               <SbhGenderBanner
                 status={sbhGenderStatus} boost={sbhGenderBoost} includeTn={includeTnInSbh} rules={rules} spreadVerdict={spreadVerdict}
                 onEditRule={handleEditRule} onRegenerate={handleGenerateClick} onBoostChange={handleSbhGenderBoostChange}
               />
            </div>

            <div>
              {hasStaff && targets && (
                <div className="lg:hidden mb-3">
                  <Tabs
                    variant="segment" size="sm" activeId={cheDoXem}
                    onChange={(id) => setCheDoXem(id as 'bang' | 'nhanVien')}
                    items={[{ id: 'bang', label: 'Bảng' }, { id: 'nhanVien', label: 'Theo NV' }]}
                  />
                </div>
              )}
              {hasStaff && targets && cheDoXem === 'nhanVien' && (
                <div className="lg:hidden">
                  <MobileStaffDayView staffList={listForTable} config={scheduleConfig} />
                </div>
              )}
              {hasStaff && targets ? (
                isIndividualExport ? (
                   <VerticalIndividualSchedule 
                      staff={listForTable[0]} 
                      config={scheduleConfig} 
                      roleTargets={roleDayTargets} 
                      includeTnInSbh={includeTnInSbh} 
                   />
                ) : (
                  <div className={cheDoXem === 'nhanVien' ? 'hidden lg:block' : ''}>
                  <ScheduleTable 
                      staffList={listForTable} 
                      config={scheduleConfig} 
                      targets={targets} 
                      tableRef={tableRef}
                      includeTnInSbh={includeTnInSbh}
                      onDeleteEmployee={handleDeleteEmployee} 
                      onEditShift={handleEditShift}
                      onDayClick={setStatsDay}
                      weekRange={weeklyExportConfig} 
                      highlightId={currentHighlightedId}
                      onSwapShift={handleSwapShifts}
                  />
                  </div>
                )
              ) : hasStaff ? (
                <div className="py-32 flex flex-col items-center justify-center">
                  <div className="spinner !w-10 !h-10"></div>
                  <p className="mt-4 font-semibold text-slate-400 text-sm">Đang khởi tạo mục tiêu...</p>
                </div>
              ) : (
                <EmptyState icon="calendar" title="Chưa có lịch" description="Lịch hiện ở đây sau khi nhập nhân viên và bấm “Tạo lịch”." />
              )}
            </div>
            
            {/* Footer signature for official exports */}
            {!isIndividualExport && isExportingImage && (
                <div className="py-8 flex justify-end">
                    <div className="text-center w-56 border-t-2 border-slate-200 pt-4">
                        <p className="font-bold text-slate-800 uppercase text-[11px] tracking-wider mb-10">Quản Lý Duyệt</p>
                        <p className="font-semibold text-slate-400 text-[11px] italic">(Ký và ghi rõ họ tên)</p>
                    </div>
                </div>
            )}
          </div>
        </SectionCard>
      </main>
      {/* Modals & Inputs */}
      <input type="file" ref={fileInputRef} onChange={handleFileChange} className="hidden" accept=".xlsx, .xls" />
      {isEditRulesModalOpen && <EditRulesModal ruleKey={editingRuleKey!} currentRules={rules} availableShifts={[]} onClose={() => setEditRulesModalOpen(false)} onSave={(r) => { setRules(r); setEditRulesModalOpen(false); generateNewSchedule({rulesOverride: r}); }} />}
      {isEditPatternModalOpen && <EditPatternModal 
        allDepartments={uniqueDepartments} 
        currentPatterns={departmentPatterns} 
        onClose={() => setEditPatternModalOpen(false)} 
        onSave={(p) => {
          setDepartmentPatterns(p);
          setEditPatternModalOpen(false);
          generateNewSchedule({ patternsOverride: p, requirementsOverride: pendingRequirementsRef.current ?? undefined });
          pendingRequirementsRef.current = null;
        }}
        staffCountByDept={staffCountByDept} 
        getRequirement={(dept) => resolveDepartmentRequirement(dept, requirementsByDept, dailyRequirements)}
        onRequirementsUpdate={(byDept) => {
          const merged = { ...requirementsByDept, ...byDept };
          pendingRequirementsRef.current = merged;
          setRequirementsByDept(merged);
        }}
        shiftDefinitions={shiftDefinitions}
        onShiftDefinitionsUpdate={(sd) => {
            setShiftDefinitions(sd);
            idb.saveData(getKey('shiftDefinitions'), sd);
        }}
        nams={nams}
        nus={nus}
        rules={rules}
        duration={duration}
      />}
      {isImportModalOpen && <ImportStaffModal staffList={importedStaff} onClose={() => setImportModalOpen(false)} onConfirm={handleConfirmImport} existingSupermarkets={supermarkets} />}
      {isEditShiftModalOpen && editingCellInfo && <EditShiftModal info={editingCellInfo} onClose={() => setEditShiftModalOpen(false)} onSave={handleSaveShift} onFindSolution={() => null} onConfirmReplacement={() => {}} onConfirmDaySwap={() => {}} onFindSolutionForDemotion={() => null} onConfirmSwapAndChange={() => {}} rules={rules} allStaff={staffList} dailyRequirements={resolveDepartmentRequirement(editingCellInfo.department, requirementsByDept, dailyRequirements) ?? ZERO_REQUIREMENTS} busySchedule={busySchedule} onConfirmCutShift={()=>{}} onConfirmNormalSwap={handleSwapShifts} onConfirmCutAndSwap={()=>{}} onConfirmMultipleChanges={(a) => {
          setStaffList(prev => {
             const newList = [...prev];
             a.forEach(act => {
                const idx = newList.findIndex(s => s.id === act.staff.id);
                if (idx !== -1) {
                    const s = { ...newList[idx], schedule: [...newList[idx].schedule], stats: { ...newList[idx].stats } };
                    s.schedule[editingCellInfo.dayIndex] = { ...act.newShift, isManual: true };
                    s.stats = recalculateStatsForStaff(s);
                    newList[idx] = s;
                }
             });
             return newList;
          });
          setEditShiftModalOpen(false);
      }} />}
      {isHistoryModalOpen && <HistoryModal history={scheduleHistory} onClose={() => setHistoryModalOpen(false)} onRestore={(i) => { setStaffList(scheduleHistory[i].scheduleSnapshot); setHistoryModalOpen(false); }} />}
      {isConflictModalOpen && <ConflictListModal conflicts={unresolvedConflicts} onClose={() => setConflictModalOpen(false)} />}
      <ConfirmDialog
          isOpen={confirmDialog.isOpen}
          onClose={closeConfirm}
          onConfirm={confirmDialog.onConfirm}
          title={confirmDialog.title}
          message={confirmDialog.message}
          variant={confirmDialog.variant}
          confirmText={confirmDialog.confirmText}
      />
    </div>
  );
};
export default App;
