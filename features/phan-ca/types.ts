export interface ScheduleInfo {
  shift: string;
  role: string;
  isManual?: boolean;
  warning?: string; // Thêm để cảnh báo khi cho nghỉ mà không có người thay
  needsManualIntervention?: boolean; // MỚI: Dành cho hiệu ứng nhấp nháy cảnh báo
  manualChangeInfo?: {
    type: 'direct-edit' | 'swap-initiator' | 'swap-partner' | 'off-request' | 'demotion';
    originalShiftRole: string;
    partnerId?: string;
  };
  addedWeekendShifts?: string;
}

export interface StaffStats {
  gh: number;
  kho: number;
  tn: number;
  offDays: number;
  swapCount: number;
}

export interface StaffInitialData {
  name: string;
  department: string;
  importIndex?: number;
}

export interface ChangeHistoryEntry {
    dayIndex: number;
    date: string; // e.g., "5/12"
    from: string; // original role
    to: string;   // new role
    description?: string;
}

export interface StaffMember {
  id: string;
  name: string;
  gender: 'Nam' | 'Nu';
  department: string;
  stats: StaffStats;
  schedule: (ScheduleInfo | null)[];
  changeHistory: ChangeHistoryEntry[];
  importIndex?: number;
}

export interface ImportedStaff {
  id: string;
  name: string;
  department: string;
  importIndex?: number;
}

export interface StaffWithGender extends ImportedStaff {
  gender: 'Nam' | 'Nu';
}

export interface ShiftDefinition {
  startTime: string;
  endTime: string;
}

export interface ShiftDefinitions {
  [key: string]: ShiftDefinition; // '1', '2', '3', '4', '5', '6'
}

export interface SbhGenderBoost {
  /** Giới được ưu tiên SBH cao hơn `hours` giờ; null = không ưu tiên giới nào (mặc định: Nam = Nữ). */
  gender: 'Nu' | 'Nam' | null;
  hours: number;
  /**
   * Chỉ khi `gender` = null: true = "Đều từng người" — mỗi người gần mức SBH chung nhất (chênh trong cùng giới nhỏ), chấp nhận trung
   * bình Nam/Nữ lệch nhau; false/thiếu = "Nam = Nữ" — trung bình hai giới bằng nhau, chấp nhận chênh trong giới lớn hơn. Hai mục tiêu
   * không đạt cùng lúc được khi giờ SBH là nguyên ca (Kho 6,5–7h, Giao hàng 9h…) — đo 2026-12-01, xem utils/roleBalancer.ts.
   * Trường mới (2026-12-01): bản app cũ bỏ qua → hiểu như "Nam = Nữ".
   */
  individual?: boolean;
}

export interface ScheduleConfig {
    year: number;
    month: number;
    startDay: number;
    duration: number;
    includeTn?: boolean;
    shiftDefinitions?: ShiftDefinitions;
    autoAddWeekendShifts?: boolean;
    autoAddWeekendShift1?: boolean;
    sbhGenderBoost?: SbhGenderBoost;
}

export interface ScheduleCoverageIssue {
  dayIndex: number;
  slot: string;
  required: number;
  assigned: number;
  shortfall: number;
}

export interface ScheduleTargets {
    kho: number;
    tn: number;
    gh: number;
    sbhDiff?: number;
    targetSpecialHours?: number;
}

export type MonThuKhoComposition = '2Nam' | '1Nam1Nu';

export interface SchedulingRules {
  gh: { [shiftCode: string]: number };
  kho: { [shiftCode: string]: number };
  tn: { [shiftCode: string]: number };
  ghGender: 'Nam' | 'Nu' | 'All';
  khoGender: 'Nam' | 'Nu' | 'All';
  tnGender: 'Nam' | 'Nu' | 'All';
  /** Gender composition for two-person Kho shifts on Monday and Thursday. */
  khoMonThuComposition?: MonThuKhoComposition;
}

export interface DailyRequirements {
  [key: string]: number; // e.g., '1', '2', '3', '4', '5', '6'
}

/** Yêu cầu nhân sự theo từng bộ phận (khoá `requirementsByDepartment`, theo siêu thị, đồng bộ cloud). */
export interface RequirementsByDepartment {
  [department: string]: DailyRequirements;
}

export interface EditShiftModalInfo {
  employeeId: string;
  dayIndex: number;
  employeeName: string;
  department: string;
  gender: 'Nam' | 'Nu';
  date: string;
  currentShift: ScheduleInfo;
  isSpecialShift: boolean;
  employeeStats: StaffStats;
  changeHistory: ChangeHistoryEntry[];
}

export interface SolutionAction {
  staff: StaffMember;
  newShift: ScheduleInfo;
  originalShift: ScheduleInfo;
}

// Cập nhật Solution để bao gồm cả đề xuất bổ sung ca và tách ca
export interface Solution {
  type: 'swap' | 'direct' | 'add' | 'split' | 'reassign';
  actions: SolutionAction[];
  description: string;
  isRecommended?: boolean;
  score?: number; // Điểm đánh giá độ tối ưu của giải pháp (càng cao càng tốt)
  changesRequired?: number; // Số ca cần thay đổi
  affectedStaffCount?: number; // Số nhân viên bị ảnh hưởng
}

export type BusyStatus = 'morning' | 'afternoon' | 'off';

export type BusySchedule = {
  [employeeId: string]: {
    [dayIndex: number]: BusyStatus;
  }
};

export interface ScheduleHistoryEntry {
  timestamp: number;
  description: string;
  scheduleSnapshot: StaffMember[];
}

export interface UnresolvedConflict {
  employeeId: string;
  employeeName: string;
  dayIndex: number;
  date: string;
  originalShift: ScheduleInfo;
}

export interface EmployeeBusyReport {
  staffId: string;
  staffName: string;
  requests: {
    morning: number;
    afternoon: number;
    off: number;
  };
  resolved: {
    morning: number;
    afternoon: number;
    off: number;
  };
  unresolvedCount: number;
}

// MỚI: Interface cho thống kê tháng trước
export interface MonthlyEmployeeStats {
  gh: number;
  kho: number;
  tn: number;
  totalSpecialHours: number;
}

export interface MonthlyStats {
  [staffId: string]: MonthlyEmployeeStats;
}

// MỚI: Interface cho thông báo cân bằng
export interface BalancingFeedback {
  reduced: string[];   // Danh sách tên nhân viên được giảm ca
  increased: string[]; // Danh sách tên nhân viên được tăng ca
  message: string;
}

export interface ScheduleSuggestion {
  type: 'kho' | 'tn';
  dateString: string;
  highCountStaff: StaffMember;
  lowCountStaff: StaffMember;
}

// Trạng thái UI được lưu IndexedDB/Firestore (key 'uiState' trong PhanCaView.tsx) — để
// optional vì dữ liệu cũ có thể thiếu field mới thêm sau này.
export interface PhanCaUiState {
  monthYear?: string;
  startDay?: number;
  duration?: number;
  includeTnInSbh?: boolean;
  autoAddWeekendShifts?: boolean;
  autoAddWeekendShift1?: boolean;
  sbhGenderBoost?: SbhGenderBoost;
  lastSupermarket?: string;
}
