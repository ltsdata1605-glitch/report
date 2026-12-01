import { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { toast } from '../../../components/shared/ui/toast';
import * as idb from '../db/idb';
import { useAuth } from '../../../contexts/AuthContext';
import { syncScheduleToCloud, fetchScheduleFromCloud, subscribeScheduleDoc, quyetDinhNhanTuCloud } from '../services/firestoreSync';
import { fetchSharedStaffList, uploadStaffListIfManager } from '../services/staffShareService';
import {
  StaffMember,
  SchedulingRules,
  DailyRequirements,
  RequirementsByDepartment,
  ScheduleTargets,
  ScheduleHistoryEntry,
  StaffInitialData,
  UnresolvedConflict,
  ShiftDefinitions,
  BusySchedule,
  PhanCaUiState,
  SbhGenderBoost
} from '../types';
import { calculateSpecialHours } from '../utils/scheduleUtils';
import { loadPhanCaScope } from './loadPhanCaScope';
import { DEFAULT_SHIFT_DEFINITIONS, getDefaultMonthYear, DEFAULT_RULES, ZERO_REQUIREMENTS } from '../constants';

// Toàn bộ state dữ liệu (được lưu IndexedDB + đồng bộ Firestore) và chuỗi effect
// load/persist/sync của PhanCaView — tách ra từ PhanCaView.tsx (đợt 3C, phần lõi
// trước đó cố ý chưa tách vì rủi ro cao). Chỉ di chuyển nguyên trạng, không đổi
// logic: cùng state, cùng effect body/deps, cùng thứ tự gọi idb/firestoreSync.
export function usePhanCaData() {
  const { user, db, userRole, departmentId } = useAuth();
  const lastSyncedRef = useRef<{ [key: string]: string }>({});
  const staffListRef = useRef<StaffMember[]>([]);
  const isImportingRef = useRef<boolean>(false);
  // Audit D05: phạm vi (siêu thị|tháng) mà state hiện tại ĐÃ NẠP XONG. Trước đây đổi tháng vẫn giữ
  // isDataLoadedForSupermarket=true → effect lưu ghi lịch THÁNG CŨ vào khoá tháng mới trước khi kịp nạp
  // (mất lịch tháng mới). Chỉ lưu khi phạm vi hiện tại == phạm vi đã nạp; kết quả nạp cũ (đổi tháng
  // nhanh) bị bỏ.
  const hydratedScopeRef = useRef<string>('');
  const requestedScopeRef = useRef<string>('');
  // Bản state của hydratedScopeRef — để listener realtime gắn lại khi nạp xong phạm vi mới (ref không kích hoạt effect).
  const [hydratedScope, setHydratedScope] = useState('');

  const [monthYear, setMonthYear] = useState<string>(getDefaultMonthYear());
  const [startDay, setStartDay] = useState<number>(1);
  const [duration, setDuration] = useState<number>(30);
  const [supermarkets, setSupermarkets] = useState<string[]>([]);
  const [currentSupermarket, setCurrentSupermarket] = useState<string>('');
  const [staffList, setStaffList] = useState<StaffMember[]>([]);
  const [targets, setTargets] = useState<ScheduleTargets | null>(null);
  const [scheduleHistory, setScheduleHistory] = useState<ScheduleHistoryEntry[]>([]);
  const [nams, setNams] = useState<StaffInitialData[]>([]);
  const [nus, setNus] = useState<StaffInitialData[]>([]);
  const [rules, setRules] = useState<SchedulingRules>(DEFAULT_RULES);
  const [departmentPatterns, setDepartmentPatterns] = useState<{ [key: string]: string[] }>({});
  const [dailyRequirements, setDailyRequirements] = useState<DailyRequirements>(ZERO_REQUIREMENTS);
  const [requirementsByDept, setRequirementsByDept] = useState<RequirementsByDepartment>({});
  const [busySchedule, setBusySchedule] = useState<BusySchedule>({});
  const [departmentFilter, setDepartmentFilter] = useState('');
  const [includeTnInSbh, setIncludeTnInSbh] = useState<boolean>(false);
  const [autoAddWeekendShifts, setAutoAddWeekendShifts] = useState<boolean>(false);
  const [autoAddWeekendShift1, setAutoAddWeekendShift1] = useState<boolean>(false);
  const [sbhGenderBoost, setSbhGenderBoost] = useState<SbhGenderBoost>({ gender: null, hours: 5 });
  const [shiftDefinitions, setShiftDefinitions] = useState<ShiftDefinitions>(DEFAULT_SHIFT_DEFINITIONS);
  const [unresolvedConflicts, setUnresolvedConflicts] = useState<UnresolvedConflict[]>([]);
  const [isDbLoaded, setIsDbLoaded] = useState(false);
  const [isDataLoadedForSupermarket, setIsDataLoadedForSupermarket] = useState(false);

  const [year, month] = useMemo(() => {
    if (!monthYear) return [new Date().getFullYear(), new Date().getMonth() + 1];
    return monthYear.split('-').map(Number);
  }, [monthYear]);
  const uniqueDepartments = useMemo(() => {
    return [...new Set([...nams, ...nus].map(s => s.department))];
  }, [nams, nus]);
  const staffCountByDept = useMemo(() => {
    const counts: { [key: string]: number } = {};
    [...nams, ...nus].forEach(s => {
      counts[s.department] = (counts[s.department] || 0) + 1;
    });
    return counts;
  }, [nams, nus]);

  const getKey = useCallback((key: string) => {
    return currentSupermarket ? `${currentSupermarket}::${key}` : key;
  }, [currentSupermarket]);

  const showToast = (message: string, type: 'success' | 'error' | 'info' = 'success') => {
    if (type === 'error') {
      toast.error(message, { duration: 3000 });
    } else if (type === 'info') {
      toast(message, { duration: 3000 });
    } else {
      toast.success(message, { duration: 3000 });
    }
  };

  useEffect(() => {
    staffListRef.current = staffList;
  }, [staffList]);

  const syncAndLoadKey = useCallback(async <T,>(key: string, defaultValue: T): Promise<T> => {
      const localData = await idb.loadData<T>(key);
      const localTime = await idb.loadData<number>(`lastModified_${key}`) || 0;
      if (!user) {
          return localData !== undefined ? localData : defaultValue;
      }
      try {
          const cloudResult = await fetchScheduleFromCloud(db, user, key);
          if (cloudResult) {
              const cloudTime = cloudResult.updatedAt || 0;
              const cloudData = cloudResult.data as T;
              if (cloudTime > localTime || localData === undefined) {
                  console.warn(`[Cloud Sync PhanCa] Cloud is newer for ${key} (${cloudTime} > ${localTime}). Loading cloud...`);
                  await idb.saveData(key, cloudData, cloudTime);
                  return cloudData;
              } else if (localTime > cloudTime && localData !== undefined) {
                  console.warn(`[Cloud Sync PhanCa] Local is newer for ${key} (${localTime} > ${cloudTime}). Syncing to cloud...`);
                  await syncScheduleToCloud(db, user, key, localData);
                  lastSyncedRef.current[key] = JSON.stringify(localData);
              }
          } else if (localData !== undefined) {
              console.warn(`[Cloud Sync PhanCa] Cloud is empty for ${key}. Syncing local to cloud...`);
              await syncScheduleToCloud(db, user, key, localData);
              lastSyncedRef.current[key] = JSON.stringify(localData);
          }
      } catch (e) {
          console.error(`[Cloud Sync PhanCa] Error syncing key ${key}:`, e);
      }
      return localData !== undefined ? localData : defaultValue;
  }, [user, db]);

  useEffect(() => {
    const initApp = async () => {
      await idb.initDB();
      const savedSupermarkets = await syncAndLoadKey<string[]>('meta_supermarkets', []);
      const savedUiState = await syncAndLoadKey<PhanCaUiState | null>('uiState', null);
      lastSyncedRef.current['meta_supermarkets'] = JSON.stringify(savedSupermarkets);
      if (savedUiState) {
          lastSyncedRef.current['uiState'] = JSON.stringify(savedUiState);
      }
      if (savedSupermarkets.length > 0) {
        setSupermarkets(savedSupermarkets);
        const lastSupermarket = savedUiState?.lastSupermarket;
        setCurrentSupermarket(lastSupermarket && savedSupermarkets.includes(lastSupermarket) ? lastSupermarket : savedSupermarkets[0]);
      } else if (departmentId) {
        // Chưa có danh sách siêu thị local → thử kéo danh sách NV dùng chung từ Kho
        fetchSharedStaffList(departmentId).then(async (shared) => {
          if (!shared) { setSupermarkets([]); setCurrentSupermarket(''); return; }
          const keyPrefix = `${shared.supermarketName}::`;
          await idb.saveData(keyPrefix + 'nams', shared.nams);
          await idb.saveData(keyPrefix + 'nus', shared.nus);
          const updated = [shared.supermarketName];
          setSupermarkets(updated);
          await idb.saveData('meta_supermarkets', updated);
          setCurrentSupermarket(shared.supermarketName);
          toast.success(`Đã tải danh sách nhân viên dùng chung (${shared.nams.length + shared.nus.length} người)`, { duration: 3000 });
        }).catch(() => { setSupermarkets([]); setCurrentSupermarket(''); });
      } else {
        setSupermarkets([]);
        setCurrentSupermarket('');
      }
      if (savedUiState) {
        setMonthYear(savedUiState.monthYear || getDefaultMonthYear());
        setStartDay(savedUiState.startDay || 1);
        setDuration(savedUiState.duration || 30);
        setIncludeTnInSbh(savedUiState.includeTnInSbh !== undefined ? savedUiState.includeTnInSbh : false);
        setAutoAddWeekendShifts(savedUiState.autoAddWeekendShifts !== undefined ? savedUiState.autoAddWeekendShifts : false);
        setAutoAddWeekendShift1(savedUiState.autoAddWeekendShift1 !== undefined ? savedUiState.autoAddWeekendShift1 : false);
        setSbhGenderBoost(savedUiState.sbhGenderBoost || { gender: null, hours: 5 });
      }
      setIsDbLoaded(true);
    };
    initApp();
  }, [user, syncAndLoadKey]);

  const handleSupermarketChange = (supermarket: string) => {
    setIsDataLoadedForSupermarket(false);
    setStaffList([]);
    setNams([]);
    setNus([]);
    setTargets(null);
    setDepartmentFilter('');
    setCurrentSupermarket(supermarket);
  };

  useEffect(() => {
    if (!isDbLoaded || !currentSupermarket || isImportingRef.current) {
      if(isDbLoaded && supermarkets.length === 0) setIsDataLoadedForSupermarket(true);
      return;
    }
    const scope = `${currentSupermarket}|${monthYear}`;
    requestedScopeRef.current = scope;
    hydratedScopeRef.current = ''; // chặn mọi lượt lưu tới khi nạp xong đúng phạm vi này
    const loadSupermarketData = async () => {
      const loaded = await loadPhanCaScope(syncAndLoadKey, getKey, monthYear, {
        rules: DEFAULT_RULES, dailyRequirements: ZERO_REQUIREMENTS, shiftDefinitions: DEFAULT_SHIFT_DEFINITIONS,
      });
      const { scheduleKey, historyKey, unresolvedKey, busyScheduleKey } = loaded.keys;
      const savedNams = loaded.nams, savedNus = loaded.nus, savedRules = loaded.rules;
      const savedPatterns = loaded.departmentPatterns, savedReqs = loaded.dailyRequirements;
      const savedShiftDefs = loaded.shiftDefinitions, savedSchedule = loaded.schedule;
      const savedHistory = loaded.history, savedUnresolved = loaded.unresolved, savedBusySchedule = loaded.busySchedule;
      if (requestedScopeRef.current !== scope) return; // người dùng đã đổi tháng/siêu thị — bỏ kết quả cũ
      // Populate lastSyncedRef to prevent immediate write-back of fetched data
      lastSyncedRef.current[getKey('nams')] = JSON.stringify(savedNams);
      lastSyncedRef.current[getKey('nus')] = JSON.stringify(savedNus);
      lastSyncedRef.current[getKey('rules')] = JSON.stringify(savedRules);
      lastSyncedRef.current[getKey('departmentPatterns')] = JSON.stringify(savedPatterns);
      lastSyncedRef.current[getKey('dailyRequirements')] = JSON.stringify(savedReqs);
      lastSyncedRef.current[getKey('requirementsByDepartment')] = JSON.stringify(loaded.requirementsByDepartment);
      lastSyncedRef.current[getKey('shiftDefinitions')] = JSON.stringify(savedShiftDefs);
      lastSyncedRef.current[scheduleKey] = JSON.stringify(savedSchedule);
      lastSyncedRef.current[historyKey] = JSON.stringify(savedHistory);
      lastSyncedRef.current[unresolvedKey] = JSON.stringify(savedUnresolved);
      lastSyncedRef.current[busyScheduleKey] = JSON.stringify(savedBusySchedule);
      setNams(savedNams);
      setNus(savedNus);
      const allDepts = [...new Set([...savedNams, ...savedNus].map(s => s.department))].sort();
      if (allDepts.length > 0) setDepartmentFilter(allDepts[0]);
      else setDepartmentFilter('');
      setDailyRequirements(savedReqs);
      setRequirementsByDept(loaded.requirementsByDepartment);
      setShiftDefinitions(savedShiftDefs);
      setRules(savedRules);
      setDepartmentPatterns(savedPatterns);
      setScheduleHistory(savedHistory);
      setUnresolvedConflicts(savedUnresolved);
      setStaffList(savedSchedule);
      setBusySchedule(savedBusySchedule);
      hydratedScopeRef.current = scope;
      setHydratedScope(scope);
      setIsDataLoadedForSupermarket(true);

      // Tài khoản cùng Kho chưa có danh sách NV local → kéo từ biData/{maKho}/phanCa/staffList
      if (savedNams.length === 0 && savedNus.length === 0 && departmentId) {
        fetchSharedStaffList(departmentId).then(async (shared) => {
          if (!shared || requestedScopeRef.current !== scope) return;
          const keyPrefix = `${shared.supermarketName}::`;
          await idb.saveData(keyPrefix + 'nams', shared.nams);
          await idb.saveData(keyPrefix + 'nus', shared.nus);
          if (!supermarkets.includes(shared.supermarketName)) {
            const updated = [...supermarkets, shared.supermarketName].sort();
            setSupermarkets(updated);
            await idb.saveData('meta_supermarkets', updated);
          }
          setNams(shared.nams);
          setNus(shared.nus);
          setCurrentSupermarket(shared.supermarketName);
          toast.success(`Đã tải danh sách nhân viên dùng chung (${shared.nams.length + shared.nus.length} người)`, { duration: 3000 });
        }).catch(e => console.warn('[Phân Ca] Không tải được danh sách NV dùng chung:', e));
      }
    };
    loadSupermarketData();
  }, [isDbLoaded, currentSupermarket, getKey, monthYear, supermarkets.length, user, syncAndLoadKey, departmentId]);

  useEffect(() => {
     if (isDataLoadedForSupermarket && (nams.length > 0 || nus.length > 0)) {
          const allStaffWithPatterns = [...nams, ...nus].filter(s => departmentPatterns[s.department]?.length > 0);
          const totalStaffForTargets = allStaffWithPatterns.length;
          const totalGhShifts = Object.keys(rules.gh).reduce((acc, key) => acc + rules.gh[key], 0) * duration;
          const totalKhoShifts = Object.keys(rules.kho).reduce((acc, key) => acc + rules.kho[key], 0) * duration;
          const totalTnShifts = Object.keys(rules.tn).reduce((acc, key) => acc + rules.tn[key], 0) * duration;
          const totalNamInTargets = nams.filter(s => departmentPatterns[s.department]?.length > 0).length;
          let sbhDiff = 0;
          if (staffList.length > 0) {
              const allInOneStaff = staffList.filter((s) =>
                  !s.department.toLowerCase().includes('quản lý') &&
                  !s.department.toLowerCase().includes('trưởng ca') &&
                  !s.department.toLowerCase().includes('tiếp đón') &&
                  !s.department.toLowerCase().includes('kế toán')
              );
              if (allInOneStaff.length > 1) {
                  if (sbhGenderBoost?.gender && sbhGenderBoost.hours > 0) {
                      const namsInGroup = allInOneStaff.filter(s => s.gender === 'Nam');
                      const nusInGroup = allInOneStaff.filter(s => s.gender === 'Nu');
                      const namHours = namsInGroup.map(s => calculateSpecialHours(s, includeTnInSbh));
                      const nuHours = nusInGroup.map(s => calculateSpecialHours(s, includeTnInSbh));
                      const namDiff = namHours.length > 1 ? Math.max(...namHours) - Math.min(...namHours) : 0;
                      const nuDiff = nuHours.length > 1 ? Math.max(...nuHours) - Math.min(...nuHours) : 0;
                      sbhDiff = Math.max(namDiff, nuDiff);
                  } else {
                      const hours = allInOneStaff.map(s => calculateSpecialHours(s, includeTnInSbh));
                      sbhDiff = Math.max(...hours) - Math.min(...hours);
                  }
              }
          }
          const newTargets: ScheduleTargets = {
              kho: totalStaffForTargets > 0 ? Math.ceil(totalKhoShifts / totalStaffForTargets) : 1,
              tn: totalStaffForTargets > 0 ? Math.ceil(totalTnShifts / totalStaffForTargets) : 1,
              gh: totalNamInTargets > 0 ? Math.ceil(totalGhShifts / totalNamInTargets) : 1,
              sbhDiff: sbhDiff
          };
          setTargets(newTargets);
     } else if(isDataLoadedForSupermarket) {
          setTargets(null);
     }
  }, [isDataLoadedForSupermarket, nams, nus, rules, duration, departmentPatterns, staffList, includeTnInSbh]);

  useEffect(() => {
    if (!isDbLoaded || !isDataLoadedForSupermarket || !currentSupermarket || isImportingRef.current) return;
    if (hydratedScopeRef.current !== `${currentSupermarket}|${monthYear}`) return;
    idb.saveData(getKey('nams'), nams);
    idb.saveData(getKey('nus'), nus);
    idb.saveData(getKey('rules'), rules);
    idb.saveData(getKey('departmentPatterns'), departmentPatterns);
    idb.saveData(getKey('dailyRequirements'), dailyRequirements);
    idb.saveData(getKey('requirementsByDepartment'), requirementsByDept);
    idb.saveData(getKey('shiftDefinitions'), shiftDefinitions);
    const scheduleKey = getKey(`schedule-${monthYear}`);
    idb.saveData(scheduleKey, staffList);
    const historyKey = getKey(`history-${monthYear}`);
    idb.saveData(historyKey, scheduleHistory);
    const busyScheduleKey = getKey(`busySchedule-${monthYear}`);
    idb.saveData(busyScheduleKey, busySchedule);
    const unresolvedKey = getKey(`unresolved-${monthYear}`);
    idb.saveData(unresolvedKey, unresolvedConflicts);
    const uiState = { monthYear, startDay, duration, includeTnInSbh, autoAddWeekendShifts, autoAddWeekendShift1, sbhGenderBoost, lastSupermarket: currentSupermarket };
    idb.saveData('uiState', uiState);
  }, [nams, nus, rules, departmentPatterns, dailyRequirements, requirementsByDept, staffList, busySchedule, scheduleHistory, monthYear, isDbLoaded, isDataLoadedForSupermarket, startDay, duration, includeTnInSbh, autoAddWeekendShifts, autoAddWeekendShift1, sbhGenderBoost, currentSupermarket, getKey, unresolvedConflicts]);

  // Hiệu ứng tự động đồng bộ đám mây (debounced 3s)
  useEffect(() => {
    if (!user || !isDbLoaded || !isDataLoadedForSupermarket || !currentSupermarket || isImportingRef.current) return;
    if (hydratedScopeRef.current !== `${currentSupermarket}|${monthYear}`) return;
    const timer = setTimeout(async () => {
      const syncIfChanged = async (key: string, data: unknown) => {
        const serialized = JSON.stringify(data);
        if (lastSyncedRef.current[key] === serialized) return;
        try {
          await syncScheduleToCloud(db, user, key, data);
          lastSyncedRef.current[key] = serialized;
        } catch (err) {
          console.error(`Lỗi khi đồng bộ ${key}:`, err);
        }
      };
      await syncIfChanged('meta_supermarkets', supermarkets);
      await syncIfChanged('uiState', { monthYear, startDay, duration, includeTnInSbh, autoAddWeekendShifts, autoAddWeekendShift1, sbhGenderBoost, lastSupermarket: currentSupermarket });
      await syncIfChanged(getKey('nams'), nams);
      await syncIfChanged(getKey('nus'), nus);
      await syncIfChanged(getKey('rules'), rules);
      await syncIfChanged(getKey('departmentPatterns'), departmentPatterns);
      await syncIfChanged(getKey('dailyRequirements'), dailyRequirements);
      await syncIfChanged(getKey('requirementsByDepartment'), requirementsByDept);
      await syncIfChanged(getKey('shiftDefinitions'), shiftDefinitions);
      await syncIfChanged(getKey(`schedule-${monthYear}`), staffList);
      await syncIfChanged(getKey(`history-${monthYear}`), scheduleHistory);
      await syncIfChanged(getKey(`busySchedule-${monthYear}`), busySchedule);
      await syncIfChanged(getKey(`unresolved-${monthYear}`), unresolvedConflicts);
    }, 3000);
    return () => clearTimeout(timer);
  }, [nams, nus, rules, departmentPatterns, dailyRequirements, requirementsByDept, staffList, busySchedule, scheduleHistory, monthYear, isDbLoaded, isDataLoadedForSupermarket, startDay, duration, includeTnInSbh, autoAddWeekendShifts, autoAddWeekendShift1, sbhGenderBoost, currentSupermarket, getKey, unresolvedConflicts, user, db, supermarkets]);

  // Realtime giữa các thiết bị (2026-10-14). Trước đây Phân Ca chỉ lấy Cloud lúc mở tab: 2 máy cùng mở thì máy kia
  // không thấy thay đổi, và lần sửa kế tiếp của máy kia đẩy NGUYÊN khoá (bản cũ) đè mất bản mới. Nay mỗi khoá đang xem
  // được nghe realtime; áp bản Cloud khi máy không có sửa chưa đẩy (quy tắc: services/firestoreSync.ts → quyetDinhNhanTuCloud).
  // `uiState` (tháng/siêu thị đang xem) là trạng thái riêng từng máy — không nghe.
  const realtimeRef = useRef<Record<string, { value: unknown; set: (v: never) => void }>>({});
  useEffect(() => {
    realtimeRef.current = {
      meta_supermarkets: { value: supermarkets, set: setSupermarkets as (v: never) => void },
      [getKey('nams')]: { value: nams, set: setNams as (v: never) => void },
      [getKey('nus')]: { value: nus, set: setNus as (v: never) => void },
      [getKey('rules')]: { value: rules, set: setRules as (v: never) => void },
      [getKey('departmentPatterns')]: { value: departmentPatterns, set: setDepartmentPatterns as (v: never) => void },
      [getKey('dailyRequirements')]: { value: dailyRequirements, set: setDailyRequirements as (v: never) => void },
      [getKey('requirementsByDepartment')]: { value: requirementsByDept, set: setRequirementsByDept as (v: never) => void },
      [getKey('shiftDefinitions')]: { value: shiftDefinitions, set: setShiftDefinitions as (v: never) => void },
      [getKey(`schedule-${monthYear}`)]: { value: staffList, set: setStaffList as (v: never) => void },
      [getKey(`history-${monthYear}`)]: { value: scheduleHistory, set: setScheduleHistory as (v: never) => void },
      [getKey(`busySchedule-${monthYear}`)]: { value: busySchedule, set: setBusySchedule as (v: never) => void },
      [getKey(`unresolved-${monthYear}`)]: { value: unresolvedConflicts, set: setUnresolvedConflicts as (v: never) => void },
    };
  });
  useEffect(() => {
    if (!user || !db || !isDbLoaded || !isDataLoadedForSupermarket || !currentSupermarket) return;
    const scope = `${currentSupermarket}|${monthYear}`;
    if (hydratedScope !== scope) return;
    const keys = [
      'meta_supermarkets', getKey('nams'), getKey('nus'), getKey('rules'), getKey('departmentPatterns'),
      getKey('dailyRequirements'), getKey('requirementsByDepartment'), getKey('shiftDefinitions'), getKey(`schedule-${monthYear}`),
      getKey(`history-${monthYear}`), getKey(`busySchedule-${monthYear}`), getKey(`unresolved-${monthYear}`),
    ];
    const unsubs = keys.map(key => subscribeScheduleDoc(db, user, key, (data, updatedAt) => {
      if (hydratedScopeRef.current !== scope || isImportingRef.current) return;
      const muc = realtimeRef.current[key];
      if (!muc) return;
      const cloud = JSON.stringify(data);
      const trenMay = JSON.stringify(muc.value);
      if (cloud === trenMay) { lastSyncedRef.current[key] = cloud; return; }
      if (quyetDinhNhanTuCloud({ cloud, daDongBo: lastSyncedRef.current[key], trenMay }) !== 'ap') return;
      lastSyncedRef.current[key] = cloud; // để lượt tự đẩy không đẩy ngược bản vừa nhận
      muc.set(data as never);
      idb.saveData(key, data, updatedAt || Date.now()).catch(console.error);
      toast.info('Đã cập nhật Phân ca mới nhất từ thiết bị khác', { id: 'phanca-realtime', duration: 2500 });
    }));
    return () => unsubs.forEach(u => u());
  }, [user, db, isDbLoaded, isDataLoadedForSupermarket, currentSupermarket, monthYear, getKey, hydratedScope]);

  useEffect(() => {
    if (monthYear) {
        const [y, m] = monthYear.split('-').map(Number);
        const daysInMonth = new Date(y, m, 0).getDate();
        setDuration(daysInMonth);
    }
  }, [monthYear]);

  const confirmDeleteStaffList = async () => {
      // Clear state
      setNams([]);
      setNus([]);
      setStaffList([]);
      setTargets(null);
      setDepartmentPatterns({});
      setBusySchedule({});
      setScheduleHistory([]);
      setUnresolvedConflicts([]);
      setDailyRequirements(ZERO_REQUIREMENTS);
      setRequirementsByDept({});
      setDepartmentFilter('');
      setShiftDefinitions(DEFAULT_SHIFT_DEFINITIONS);
      // Clear DB explicitly to be safe
      await idb.saveData(getKey('nams'), []);
      await idb.saveData(getKey('nus'), []);
      await idb.saveData(getKey('departmentPatterns'), {});
      await idb.saveData(getKey('dailyRequirements'), ZERO_REQUIREMENTS);
      await idb.saveData(getKey('requirementsByDepartment'), {});
      await idb.saveData(getKey('shiftDefinitions'), DEFAULT_SHIFT_DEFINITIONS);
      await idb.saveData(getKey(`schedule-${monthYear}`), []);
      await idb.saveData(getKey(`busySchedule-${monthYear}`), {});
      await idb.saveData(getKey(`history-${monthYear}`), []);
      await idb.saveData(getKey(`unresolved-${monthYear}`), []);
      await idb.saveData(getKey(`monthly_stats-${monthYear}`), {});
      // Remove current supermarket from the global list
      const updatedSupermarkets = supermarkets.filter(sm => sm !== currentSupermarket);
      setSupermarkets(updatedSupermarkets);
      await idb.saveData('meta_supermarkets', updatedSupermarkets);
      if (updatedSupermarkets.length > 0) {
          setCurrentSupermarket(updatedSupermarkets[0]);
      } else {
          setCurrentSupermarket('');
      }
      showToast("Đã xóa siêu thị và toàn bộ dữ liệu.", "success");
  };

  const logHistory = useCallback((description: string) => {
    const newEntry: ScheduleHistoryEntry = {
        timestamp: Date.now(),
        description,
        scheduleSnapshot: structuredClone(staffListRef.current)
    };
    setScheduleHistory(prev => [newEntry, ...prev]);
  }, []);

  return {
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
    dailyRequirements, setDailyRequirements,
    requirementsByDept, setRequirementsByDept,
    busySchedule, setBusySchedule,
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
  };
}
