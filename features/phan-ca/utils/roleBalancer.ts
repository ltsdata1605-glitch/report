import type { BusySchedule, ScheduleInfo, SchedulingRules, StaffMember } from '../types';
import { HOURS_CONFIG, GH_MIN_GAP_DAYS, KHO_TN_MIN_GAP_DAYS } from '../constants';
import { genderAllowedForRole, type SpecialRoleTag } from './rules';

/**
 * CÂN BẰNG VAI TRÒ GH / KHO / TN (2026-12-01) — một hàm mục tiêu duy nhất thay chuỗi bước tham lam cũ (cân số ca → cân giờ SBH →
 * đánh bóng → chấm điểm) vốn triệt tiêu nhau: đo trên kịch bản chủ dự án, bước cân cá nhân kéo chênh Nữ − Nam từ +0,1h về −4,3h,
 * trong từng giới còn chênh 6–7h, số ngày Kho của Nam lệch 2–3 ngày.
 *
 * So từng BẬC (bậc trên quyết định trước, bậc dưới chỉ dùng khi bậc trên hoà):
 *  1a. Ràng buộc TUYỆT ĐỐI (bản cũ ghi "Ràng buộc tuyệt đối") — không bao giờ làm thêm: vai trò ngay sau ngày Giao hàng, Nam có GH
 *      cuối tuần lại làm Kho cuối tuần, cơ cấu Kho T2/T5 ("2 Nam" / "1 Nam + 1 Nữ" người dùng chọn).
 *  1b. Khoảng cách — không làm thêm: 2 ngày vai trò liền nhau, Kho/TN cùng loại cách < 3 ngày, GH cách < 7 ngày, > 1 Kho/GH trong
 *      khối T6-T7-CN. (Rà soát 02/12: gộp 1a với 1b thì bộ cân đổi cơ cấu Kho T2/T5 lấy bớt vi phạm khoảng cách — 6 Nam/25 Nữ
 *      "2 Nam" ra 3 ngày Kho 1 Nam + 1 Nữ, bản cũ không bao giờ.)
 *  2. Số ngày GH / Kho / TN đều trong TỪNG giới (Nam với Nam, Nữ với Nữ — chỉ người được làm vai trò đó theo Quy tắc): mọi người
 *     chênh nhau tối đa 1 ngày.
 *  3. Giờ SBH: Σ (SBH người − mức của giới mình)² + phạt chênh trung bình Nữ − Nam khác mục tiêu (Nam = Nữ, hoặc "Ưu tiên SBH").
 *  4. Phụ (trọng số nhỏ): tổng giờ công đều, số ca vai trò cuối tuần đều, ca Kho sáng/chiều đều.
 *
 * Nước đi duy nhất: ĐỔI NGUYÊN Ô của 2 người cùng ngày (ít nhất 1 ô có vai trò) — "chuyển" vai trò sang người đang làm ca thường
 * (người kia nhận mã ca thường), hoặc đổi chéo 2 vai trò. Mã ca chỉ đổi chỗ trong ngày → số người mỗi khung KHÔNG đổi. Chỉ đổi khi:
 * cùng bộ phận (hoặc cùng mã ca), người nhận đúng giới tính Quy tắc của vai trò, mã ca nhận về hợp lịch bận của cả hai.
 * Giờ SBH là số nguyên ca (Kho 6,5–7h, GH 9–12h, TN 6,5h) nên có lúc KHÔNG THỂ vừa Nam = Nữ vừa chênh ≤ 3h — bậc 3 chọn phương án
 * tổng bình phương nhỏ nhất; giao diện (utils/sbhGender.ts) giải thích phần còn lệch.
 */

const NONE = 0;
const GH = 1;
const KHO = 2;
const TN = 3;
type RoleId = typeof NONE | typeof GH | typeof KHO | typeof TN;
const ROLE_IDS = [GH, KHO, TN] as const;
const TAG: Record<1 | 2 | 3, SpecialRoleTag> = { 1: 'GH', 2: 'Kho', 3: 'TN' };
const ROLE_RE = /\((GH|Kho|TN)\)\s*$/;
const MORNING = /[123]/;
const AFTERNOON = /[456]/;

/** Trọng số chênh Nữ − Nam (× số người × giờ²). 0 = chỉ tối thiểu Σ bình phương lệch; lớn = ép trung bình đúng mục tiêu trước. */
export const DEFAULT_GAP_WEIGHT = 4;
/** Ủ nhiệt: mỗi vi phạm ràng buộc "đắt" tới mức không bao giờ được nhận; mỗi đơn vị lệch số ngày ≈ lệch SBH ~5,5h của 1 người. */
const W_VIOLATION = 1e6;
const W_COUNT = 30;
const W_TOTAL_HOURS = 0.25;
const W_WEEKEND_ROLES = 2;
const W_KHO_TIME = 0.5;
const EPS = 1e-9;

const codeHours = (code: string | undefined): number => {
  let h = 0;
  for (const ch of code || '') h += HOURS_CONFIG[ch] || 0;
  return h;
};
const works = (info: ScheduleInfo | null | undefined): info is ScheduleInfo => !!info && !!info.shift && info.role !== 'OFF';
const roleOfCell = (info: ScheduleInfo | null | undefined): RoleId => {
  if (!works(info)) return NONE;
  const tag = info.role.match(ROLE_RE)?.[1];
  return tag === 'GH' ? GH : tag === 'Kho' ? KHO : tag === 'TN' ? TN : NONE;
};

export interface RoleBalanceOptions {
  year: number;
  month: number;
  startDay: number;
  duration: number;
  /** "Tính TN vào SBH". */
  includeTn: boolean;
  /** Mục tiêu chênh SBH trung bình Nữ − Nam (giờ): 0 = Nam bằng Nữ; +5 = Nữ cao hơn 5h; −5 = Nam cao hơn 5h. */
  targetGap: number;
  gapWeight?: number;
  rules?: Partial<SchedulingRules>;
  busySchedule?: BusySchedule;
  /**
   * Lưới an toàn thời gian (ms). Độ dài tìm kiếm do SỐ LẦN LẶP quyết định (cố định theo cỡ lịch) nên cùng dữ liệu ra cùng lịch trên
   * máy nhanh lẫn chậm; trần này chỉ cắt khi máy quá chậm (khi đó `timedOut` = true).
   */
  timeBudgetMs?: number;
}

export interface RoleBalanceScore {
  /** Bậc 1a: vi phạm ràng buộc tuyệt đối (vai trò ngay sau GH, Nam GH cuối tuần + Kho cuối tuần, cơ cấu Kho T2/T5). */
  hardViolations: number;
  /** Bậc 1b: vi phạm khoảng cách giữa các ca vai trò. */
  violations: number;
  /** Bậc 2: Σ mọi cặp cùng giới max(0, chênh số ngày vai trò − 1) — 0 khi mọi người chênh ≤ 1 ngày. */
  countExcess: number;
  /** Bậc 3 + 4. */
  cost: number;
}

export interface RoleBalanceResult {
  moves: number;
  sweeps: number;
  timedOut: boolean;
  before: RoleBalanceScore;
  after: RoleBalanceScore;
}

/**
 * Cân bằng vai trò ngay trên `staffList` (sửa tại chỗ các ô `schedule`). Danh sách nên là nhóm nhân viên được cân SBH (đã loại bộ
 * phận Quản lý/Tiếp đón…). Trả về số nước đi + điểm trước/sau để đo.
 */
export function balanceRoleAssignments(staffList: StaffMember[], opts: RoleBalanceOptions): RoleBalanceResult {
  const D = opts.duration;
  const people = staffList.filter(s => {
    for (let d = 1; d <= D; d++) if (works(s.schedule[d])) return true;
    return false;
  });
  const P = people.length;
  const zero: RoleBalanceScore = { hardViolations: 0, violations: 0, countExcess: 0, cost: 0 };
  if (P < 2) return { moves: 0, sweeps: 0, timedOut: false, before: zero, after: zero };

  const rules = opts.rules ?? {};
  const busy = opts.busySchedule ?? {};
  const includeTn = opts.includeTn;
  const gapWeight = opts.gapWeight ?? DEFAULT_GAP_WEIGHT;
  const deadline = (typeof performance !== 'undefined' ? performance.now() : Date.now()) + (opts.timeBudgetMs ?? 8000);
  const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

  // ---- Lịch tháng ----
  const dow: number[] = [];
  const blockKey: number[] = []; // T6, T7, CN của cùng một cuối tuần chung khoá = chỉ số ngày thứ 6
  for (let d = 1; d <= D; d++) {
    const w = new Date(opts.year, opts.month - 1, opts.startDay + d - 1).getDay();
    dow[d] = w;
    blockKey[d] = w === 5 ? d : w === 6 ? d - 1 : w === 0 ? d - 2 : Number.NaN;
  }
  const isWeekend = (d: number) => dow[d] === 0 || dow[d] === 6;

  // Cơ cấu Kho thứ 2/thứ 5 (scheduleService): mã Kho đúng 2 người, Kho "Không yêu cầu" giới tính.
  const composition = rules.khoMonThuComposition ?? '2Nam';
  const pairCodes = rules.khoGender === 'All' || rules.khoGender === undefined
    ? Object.entries(rules.kho || {}).filter(([, n]) => n === 2).map(([code]) => code)
    : [];
  // Không có Quy tắc Kho (nơi gọi cũ) → không biết cơ cấu đã chọn → GIỮ NGUYÊN giới của người làm Kho T2/T5 như các bước cũ.
  const keepMonThuKhoGender = !rules.kho;

  // ---- Trạng thái ----
  const male = people.map(s => s.gender === 'Nam');
  const dept = people.map(s => s.department);
  const roleOf: RoleId[][] = people.map(s => Array.from({ length: D + 2 }, (_, d) => (d >= 1 && d <= D ? roleOfCell(s.schedule[d]) : NONE)));
  const codeOf: string[][] = people.map(s => Array.from({ length: D + 2 }, (_, d) => {
    const info = d >= 1 && d <= D ? s.schedule[d] : null;
    return works(info) ? info.shift : '';
  }));
  const busyAllows = (p: number, d: number, code: string): boolean => {
    const b = busy[people[p].id]?.[d];
    if (!b) return true;
    if (b === 'off') return false;
    if (b === 'morning' && MORNING.test(code)) return false;
    if (b === 'afternoon' && AFTERNOON.test(code)) return false;
    return true;
  };
  const counted = (r: RoleId) => r === GH || r === KHO || (r === TN && includeTn);
  const sbhOfCell = (p: number, d: number) => {
    const r = roleOf[p][d];
    if (!counted(r)) return 0;
    return codeHours(codeOf[p][d]) - codeHours(people[p].schedule[d]?.addedWeekendShifts);
  };

  // Vai trò đang dùng (có trong Quy tắc hoặc đang có người làm) + nhóm cân số ngày theo giới.
  const active: Record<number, boolean> = {};
  for (const r of ROLE_IDS) {
    const table = r === GH ? rules.gh : r === KHO ? rules.kho : rules.tn;
    active[r] = Object.values(table || {}).some(n => (n || 0) > 0) || roleOf.some(row => row.includes(r));
  }
  const eligible = (r: RoleId, p: number) => r === NONE || genderAllowedForRole(rules, TAG[r as 1 | 2 | 3], male[p] ? 'Nam' : 'Nu');
  const groups: { role: RoleId; members: number[] }[] = [];
  for (const r of ROLE_IDS) {
    if (!active[r]) continue;
    for (const isMale of [true, false]) {
      const members = people.map((_, p) => p).filter(p => male[p] === isMale && eligible(r, p));
      if (members.length > 0) groups.push({ role: r, members });
    }
  }
  const groupsOfRole: Record<number, number[]> = { [GH]: [], [KHO]: [], [TN]: [] };
  groups.forEach((g, i) => groupsOfRole[g.role].push(i));

  // ---- Tổng hợp theo người ----
  const count: number[][] = people.map(() => [0, 0, 0, 0]);
  const sbh = new Array<number>(P).fill(0);
  const hours = new Array<number>(P).fill(0);
  const weekendRoles = new Array<number>(P).fill(0);
  const khoTime = new Array<number>(P).fill(0); // số Kho sáng − số Kho chiều
  const hard = new Array<number>(P).fill(0); // vi phạm tuyệt đối của từng người
  const soft = new Array<number>(P).fill(0); // vi phạm khoảng cách của từng người

  const recomputePerson = (p: number) => {
    const r = roleOf[p];
    const c = count[p];
    c[1] = c[2] = c[3] = 0;
    let s = 0, h = 0, wk = 0, kt = 0, vh = 0, vs = 0, weekendGh = false;
    const block = new Map<number, number>();
    for (let d = 1; d <= D; d++) {
      const code = codeOf[p][d];
      if (code) h += codeHours(code);
      const x = r[d];
      if (x === NONE) continue;
      c[x]++;
      s += sbhOfCell(p, d);
      if (isWeekend(d)) { wk++; if (x === GH) weekendGh = true; }
      if (x === KHO) kt += MORNING.test(code) && !AFTERNOON.test(code) ? 1 : AFTERNOON.test(code) && !MORNING.test(code) ? -1 : 0;
      // Ràng buộc (giống isSafeForSpecial / isSafeForKho / preventWeekendDoubleShift của scheduleUtils)
      if (d > 1 && r[d - 1] === GH) vh++; // TUYỆT ĐỐI: vai trò ngay sau ngày Giao hàng
      if (d < D && r[d + 1] !== NONE) vs++; // 2 ngày vai trò liền nhau
      const gap = x === GH ? GH_MIN_GAP_DAYS : KHO_TN_MIN_GAP_DAYS;
      for (let k = 2; k <= gap && d + k <= D; k++) if (r[d + k] === x) vs++;
      if ((x === GH || x === KHO) && !Number.isNaN(blockKey[d])) block.set(blockKey[d], (block.get(blockKey[d]) || 0) + 1);
    }
    for (const n of block.values()) if (n > 1) vs += n - 1;
    // TUYỆT ĐỐI: Nam có Giao hàng cuối tuần thì không làm Kho cuối tuần (isSafeForKho).
    if (male[p] && weekendGh) for (let d = 1; d <= D; d++) if (r[d] === KHO && isWeekend(d)) vh++;
    sbh[p] = s;
    hours[p] = h;
    weekendRoles[p] = wk;
    khoTime[p] = kt;
    hard[p] = vh;
    soft[p] = vs;
  };
  for (let p = 0; p < P; p++) recomputePerson(p);

  /**
   * Cơ cấu Kho T2/T5 của ngày d — đếm GIỐNG findKhoCompositionIssues (mỗi cặp ngày × mã sai cơ cấu = 1 lỗi hiện trên giao diện),
   * ×10 để luôn nặng hơn phần "sai ít hay sai nhiều" cộng thêm (số Nữ trong cặp "2 Nam" / độ lệch khỏi 1 Nam).
   */
  const monThuViolations = (d: number): number => {
    if (pairCodes.length === 0 || (dow[d] !== 1 && dow[d] !== 4)) return 0;
    let v = 0;
    for (const code of pairCodes) {
      let nam = 0, total = 0;
      for (let p = 0; p < P; p++) {
        if (roleOf[p][d] !== KHO || codeOf[p][d] !== code) continue;
        total++;
        if (male[p]) nam++;
      }
      const nu = total - nam;
      const ok = composition === '1Nam1Nu' ? nam >= 1 && nu >= 1 : nam >= 2;
      v += (ok ? 0 : 10) + (composition === '1Nam1Nu' ? (total >= 2 ? Math.abs(nam - 1) : 0) : nu);
    }
    return v;
  };
  const mt = new Array<number>(D + 2).fill(0);
  for (let d = 1; d <= D; d++) mt[d] = monThuViolations(d);

  /**
   * Độ lệch số ngày trong nhóm = Σ mọi cặp max(0, |chênh| − 1). Bằng 0 ⇔ mọi người chênh nhau ≤ 1 ngày; không phụ thuộc mức trung
   * bình nên chuyển dần vai trò giữa 2 giới (mỗi lần lấy từ người nhiều nhất, trao người ít nhất) không bị coi là "lệch thêm".
   * (Bản đo theo khoảng quanh trung bình chặn đúng việc đó: trung bình dịch theo, người đang đúng chỗ bỗng thành "dưới khoảng".)
   */
  const groupPenalty = (gi: number): number => {
    const { role, members } = groups[gi];
    let pen = 0;
    for (let i = 0; i < members.length; i++) {
      const ci = count[members[i]][role];
      for (let j = i + 1; j < members.length; j++) {
        const diff = Math.abs(ci - count[members[j]][role]);
        if (diff > 1) pen += diff - 1;
      }
    }
    return pen;
  };
  const gp = groups.map((_, gi) => groupPenalty(gi));

  // ---- Mục tiêu giờ SBH theo giới ----
  const nNam = male.filter(Boolean).length;
  const nNu = P - nNam;
  const totalSbh = sbh.reduce((a, b) => a + b, 0);
  const delta = nNam > 0 && nNu > 0 ? opts.targetGap : 0;
  const targetNam = (totalSbh - nNu * delta) / P;
  const targetNu = targetNam + delta;
  const target = (p: number) => (male[p] ? targetNam : targetNu);
  let sumNam = 0, sumNu = 0;
  for (let p = 0; p < P; p++) { if (male[p]) sumNam += sbh[p]; else sumNu += sbh[p]; }
  const gapTerm = () => (nNam > 0 && nNu > 0 ? gapWeight * P * (sumNu / nNu - sumNam / nNam - delta) ** 2 : 0);
  const meanHours = hours.reduce((a, b) => a + b, 0) / P;
  const meanWeekend = weekendRoles.reduce((a, b) => a + b, 0) / P;
  const personCost = (p: number) =>
    (sbh[p] - target(p)) ** 2
    + W_TOTAL_HOURS * (hours[p] - meanHours) ** 2
    + W_WEEKEND_ROLES * (weekendRoles[p] - meanWeekend) ** 2
    + W_KHO_TIME * khoTime[p] ** 2;

  const score = (): RoleBalanceScore => {
    let hardViolations = 0, violations = 0, countExcess = 0, cost = gapTerm();
    for (let p = 0; p < P; p++) { hardViolations += hard[p]; violations += soft[p]; cost += personCost(p); }
    for (let d = 1; d <= D; d++) hardViolations += mt[d];
    for (const g of gp) countExcess += g;
    return { hardViolations, violations, countExcess, cost };
  };

  // ---- Nước đi: đổi nguyên ô (a, d) ↔ (b, d) ----
  /** Chênh 4 bậc của một nước đi: [ràng buộc tuyệt đối, khoảng cách, số ngày lệch, giờ SBH + phụ]. Âm = tốt hơn. */
  type Delta = [number, number, number, number];
  const canSwap = (a: number, b: number, d: number): boolean => {
    const ra = roleOf[a][d], rb = roleOf[b][d];
    if (ra === NONE && rb === NONE) return false;
    const ca = codeOf[a][d], cb = codeOf[b][d];
    if (!ca || !cb) return false; // một trong hai nghỉ / không có ca
    if (ra === rb && ca === cb) return false; // không đổi gì
    if (dept[a] !== dept[b] && ca !== cb) return false; // khác bộ phận mà khác mã ca → lệch số người của bộ phận
    if (!eligible(ra, b) || !eligible(rb, a)) return false;
    if (keepMonThuKhoGender && male[a] !== male[b] && (dow[d] === 1 || dow[d] === 4) && (ra === KHO || rb === KHO)) return false;
    return busyAllows(b, d, ca) && busyAllows(a, d, cb);
  };
  const swapRaw = (a: number, b: number, d: number) => {
    const sa = people[a].schedule, sb = people[b].schedule;
    const cell = sa[d];
    sa[d] = sb[d];
    sb[d] = cell;
    const r = roleOf[a][d]; roleOf[a][d] = roleOf[b][d]; roleOf[b][d] = r;
    const c = codeOf[a][d]; codeOf[a][d] = codeOf[b][d]; codeOf[b][d] = c;
  };

  /** Áp đổi, tính chênh 4 bậc [tuyệt đối, khoảng cách, số ngày, giờ]; `keep` = false thì trả lại như cũ. */
  const trySwap = (a: number, b: number, d: number, keep: boolean): Delta => {
    const ra = roleOf[a][d], rb = roleOf[b][d];
    const affected = new Set<number>([...(ra ? groupsOfRole[ra] : []), ...(rb ? groupsOfRole[rb] : [])]);
    const oldHard = hard[a] + hard[b] + mt[d];
    const oldSoft = soft[a] + soft[b];
    let oldGp = 0;
    for (const gi of affected) oldGp += gp[gi];
    const oldCost = personCost(a) + personCost(b) + gapTerm();
    const saved = [a, b].map(p => ({ c: [...count[p]], s: sbh[p], h: hours[p], w: weekendRoles[p], k: khoTime[p], vh: hard[p], vs: soft[p] }));
    const savedMt = mt[d];
    const savedGp = [...affected].map(gi => gp[gi]);
    const savedSums = [sumNam, sumNu];

    swapRaw(a, b, d);
    for (const p of [a, b]) {
      const before = sbh[p];
      recomputePerson(p);
      if (male[p]) sumNam += sbh[p] - before; else sumNu += sbh[p] - before;
    }
    mt[d] = monThuViolations(d);
    let newGp = 0;
    for (const gi of affected) { gp[gi] = groupPenalty(gi); newGp += gp[gi]; }
    const result: Delta = [
      hard[a] + hard[b] + mt[d] - oldHard,
      soft[a] + soft[b] - oldSoft,
      newGp - oldGp,
      personCost(a) + personCost(b) + gapTerm() - oldCost,
    ];
    if (!keep) {
      swapRaw(a, b, d);
      [a, b].forEach((p, i) => {
        count[p] = saved[i].c; sbh[p] = saved[i].s; hours[p] = saved[i].h;
        weekendRoles[p] = saved[i].w; khoTime[p] = saved[i].k; hard[p] = saved[i].vh; soft[p] = saved[i].vs;
      });
      mt[d] = savedMt;
      [...affected].forEach((gi, i) => { gp[gi] = savedGp[i]; });
      [sumNam, sumNu] = savedSums;
    }
    return result;
  };
  const NO_CHANGE: Delta = [0, 0, 0, 0];
  /** Pha 1 (cùng giới): so đủ 4 bậc — tuyệt đối → khoảng cách → số ngày đều → giờ. */
  const betterWithinGender = (x: Delta, y: Delta) =>
    x[0] < y[0] || (x[0] === y[0] && (x[1] < y[1] || (x[1] === y[1] && (x[2] < y[2] || (x[2] === y[2] && x[3] < y[3] - EPS)))));
  /**
   * Pha 2 (khác giới): số ngày đều chỉ là ĐIỀU KIỆN (không được lệch thêm), không phải lý do để đổi. Nếu cho "đều hơn" làm lý do
   * thì chuyển Kho từ Nữ sang Nam luôn trông có lợi (mức trung bình của mỗi giới dịch theo) → trượt dần, đo được Nữ − Nam −17h.
   */
  const crossAllowed = (x: Delta) => x[0] < 0 || (x[0] === 0 && (x[1] < 0 || (x[1] === 0 && x[2] <= 0)));
  const betterCross = (x: Delta, y: Delta) => x[0] < y[0] || (x[0] === y[0] && (x[1] < y[1] || (x[1] === y[1] && x[3] < y[3] - EPS)));
  const betterScore = (x: RoleBalanceScore, y: RoleBalanceScore) =>
    x.hardViolations < y.hardViolations || (x.hardViolations === y.hardViolations && (x.violations < y.violations
      || (x.violations === y.violations && (x.countExcess < y.countExcess || (x.countExcess === y.countExcess && x.cost < y.cost - EPS)))));

  let moves = 0, sweeps = 0, timedOut = false;

  /** Đánh bóng tham lam: mỗi ô vai trò chọn người đổi tốt nhất. Cùng giới (số ca mỗi giới cố định → không trượt) ⇄ khác giới. */
  const polish = (until: number) => {
    const sweepPhase = (crossGender: boolean): boolean => {
      let improvedAny = false;
      for (let sweep = 0; sweep < 40; sweep++, sweeps++) {
        let improved = false;
        for (let d = 1; d <= D; d++) {
          for (let a = 0; a < P; a++) {
            if (roleOf[a][d] === NONE) continue;
            let bestB = -1;
            let best = NO_CHANGE;
            for (let b = 0; b < P; b++) {
              if (b === a || (male[a] === male[b]) === crossGender || !canSwap(a, b, d)) continue;
              const delta3 = trySwap(a, b, d, false);
              if (crossGender ? crossAllowed(delta3) && betterCross(delta3, best) : betterWithinGender(delta3, best)) {
                best = delta3;
                bestB = b;
              }
            }
            if (bestB >= 0) {
              trySwap(a, bestB, d, true);
              moves++;
              improved = true;
            }
          }
          if (now() > until) { timedOut = true; return improvedAny || improved; }
        }
        if (!improved) break;
        improvedAny = true;
      }
      return improvedAny;
    };
    for (let round = 0; round < 4 && now() <= until; round++) {
      const a = sweepPhase(false);
      const b = sweepPhase(true);
      if (!a && !b) break;
    }
  };

  /**
   * Ủ nhiệt (simulated annealing) trên MỘT điểm số = 1e6·vi phạm + 30·lệch số ngày + giờ SBH + phụ. Tìm kiếm tham lam thuần kẹt ở
   * cực tiểu cục bộ (đo: 1 cặp Nam 5 Kho / Nữ 3 Kho không đổi trực tiếp được vì khoảng cách ngày → cả nhóm không chuyển được Kho
   * sang Nữ, Nữ − Nam kẹt ở −17h). Lúc "nóng" chấp nhận tạm lệch số ngày để đi vòng, nguội dần về chỉ nhận nước tốt hơn.
   */
  const anneal = (seed0: number, until: number) => {
    let seed = seed0 >>> 0;
    const rand = () => {
      seed = (seed + 0x6D2B79F5) >>> 0;
      let t = seed;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const roleCells: [number, number][] = [];
    for (let d = 1; d <= D; d++) for (let p = 0; p < P; p++) if (roleOf[p][d] !== NONE) roleCells.push([p, d]);
    if (roleCells.length === 0) return;
    const scalar = (x: Delta) => W_VIOLATION * (1000 * x[0] + x[1]) + W_COUNT * x[2] + x[3];
    const iterations = Math.min(60000, 1500 * Math.max(1, roleCells.length / 10));
    const T0 = 40, T1 = 0.05;
    for (let it = 0; it < iterations; it++) {
      if ((it & 1023) === 0 && now() > until) { timedOut = true; return; }
      const k = Math.floor(rand() * roleCells.length);
      const [a, d] = roleCells[k];
      const b = Math.floor(rand() * P);
      if (b === a || !canSwap(a, b, d)) continue;
      const delta3 = trySwap(a, b, d, false);
      const cost = scalar(delta3);
      const temp = T0 * Math.pow(T1 / T0, it / iterations);
      // Không bao giờ nhận nước làm thêm vi phạm (tuyệt đối hay khoảng cách); còn lại theo nhiệt độ.
      if (delta3[0] <= 0 && delta3[1] <= 0 && (cost < -EPS || rand() < Math.exp(-cost / temp))) {
        trySwap(a, b, d, true);
        moves++;
        // Chuyển vai trò sang người đang làm ca thường → ô vai trò ngày d giờ thuộc b. Đổi chéo 2 vai trò thì cả hai vẫn có vai trò.
        if ((roleOf[a][d] as RoleId) === NONE) roleCells[k] = [b, d];
      }
    }
  };

  /** Nạp lại một phương án (các ô chỉ đổi chỗ, không bị sửa) và tính lại mọi tổng hợp. */
  const loadCells = (cells: (ScheduleInfo | null)[][]) => {
    for (let p = 0; p < P; p++) {
      for (let d = 1; d <= D; d++) {
        const info = cells[p][d] ?? null;
        people[p].schedule[d] = info;
        roleOf[p][d] = roleOfCell(info);
        codeOf[p][d] = works(info) ? info.shift : '';
      }
    }
    sumNam = 0;
    sumNu = 0;
    for (let p = 0; p < P; p++) {
      recomputePerson(p);
      if (male[p]) sumNam += sbh[p]; else sumNu += sbh[p];
    }
    for (let d = 1; d <= D; d++) mt[d] = monThuViolations(d);
    groups.forEach((_, gi) => { gp[gi] = groupPenalty(gi); });
  };
  const snapshot = () => people.map(s => s.schedule.slice());

  // Nhiều lần thử với hạt khác nhau từ CÙNG điểm xuất phát, giữ phương án tốt nhất (đo: 1 lần thử kẹt ~4% số lần ở "Đều từng
  // người" — chênh trong giới 8,5h thay vì 2,5h). Độ dài mỗi lần thử = số vòng lặp cố định theo cỡ lịch (KHÔNG theo đồng hồ) → cùng
  // dữ liệu ra cùng lịch trên máy nhanh lẫn chậm (rà soát 02/12); lịch rất đông người thử ít lần hơn cho nhanh.
  const before = score();
  const ATTEMPTS = P <= 45 ? 3 : P <= 70 ? 2 : 1;
  const initial = snapshot();
  let bestCells = initial;
  let bestScore = before;
  for (let attempt = 0; attempt < ATTEMPTS && !timedOut; attempt++) {
    if (attempt > 0) loadCells(initial);
    anneal(((opts.year * 12 + opts.month) * 97 + P * 31 + D + attempt * 7919) >>> 0, deadline);
    polish(deadline);
    const result = score();
    // Chỉ nhận phương án tốt hơn (kể cả so với lúc vào) — không bao giờ trả lịch kém hơn lịch nhận vào.
    if (betterScore(result, bestScore)) {
      bestScore = result;
      bestCells = snapshot();
    }
  }
  loadCells(bestCells);
  return { moves, sweeps, timedOut, before, after: score() };
}
