/**
 * Gợi ý MẪU CA XOAY khớp Yêu cầu nhân sự (2026-12-01) — thay "Tạo Nhanh" cũ (tham lam, độ dài cố định ⌈N/2⌉: với kịch bản thật
 * 31 NV · Yêu cầu 8/13/12/12/17/8 nó ra mẫu 256h/NV/tháng, vượt trần 208h, CA5 dự kiến 25 người so với 17).
 *
 * Mô hình: độ dài mẫu L = số NV của bộ phận (N). Bộ xếp lịch xoay NV thứ i (đánh số TRONG bộ phận) qua mục (i + ngày) % L, nên
 * khi L = N mỗi ngày mỗi mục có đúng 1 người → số người mỗi khung = số mục có khung đó, CỐ ĐỊNH mọi ngày (không dao động).
 * Bài toán còn lại: chọn số mục x_c cho từng mã ca c (Σx = L) — số nguyên, ≤ 6 khung, thường ≤ 12 mã → nhánh-cận chính xác có
 * nghiệm khởi đầu tốt (tham lam + tìm kiếm cục bộ) nên không phụ thuộc giới hạn số nút. Rồi xếp thứ tự các mục để mỗi NV đi qua
 * chuỗi ca dễ chịu (không "ca tối hôm trước → ca sáng hôm sau" < 12h nghỉ, xen kẽ sáng/chiều).
 *
 * Hai chế độ (giờ công = thu nhập NV nên để quản lý chọn, không tự cắt):
 *  - 'match': đủ Yêu cầu, ít dư nhất (ít giờ công nhất).
 *  - 'hours': đủ Yêu cầu, dùng giờ công tới gần mức mục tiêu (mặc định = trần), phần dư rải THEO TỈ LỆ Yêu cầu các khung.
 * Hàm thuần — không React, không IndexedDB; test: tests/unit/phan-ca-pattern-optimizer.test.ts.
 */
import type { DailyRequirements, SchedulingRules } from '../types';
import { HOURS_CONFIG, DEFAULT_SHIFT_DEFINITIONS } from '../constants';
import { normalizePatternCode } from './patternValidation';

export const OPT_SLOTS = ['1', '2', '3', '4', '5', '6'] as const;
const SCALE = 100; // giờ × 100 để cộng số nguyên (0,5h → 50)

export type PatternMode = 'match' | 'hours';

export interface PatternSuggestionInput {
  staffCount: number;
  requirements: DailyRequirements;
  allowedCodes: string[];
  maxHoursPerMonth: number;
  mode?: PatternMode;
  /** Chế độ 'hours': giờ công TB/NV/tháng muốn dùng tới (mặc định = trần). */
  targetHoursPerMonth?: number;
  hourConfig?: Record<string, number>;
  /** Số người dự kiến nghỉ mỗi ngày — mẫu cấp dư đúng chừng ấy để ngày có người nghỉ vẫn đủ Yêu cầu. */
  expectedAbsentPerDay?: number;
  /** Số mục tối thiểu của mã ca vai trò (vd {123: 3, 456: 3, 2345: 1}) để gán Kho/TN/GH đổi chéo được, không lệch số người. */
  minCodeCounts?: Record<string, number>;
  /** Số ngày của kỳ lịch (tháng đang xếp). Mặc định 31 — trần giờ tính cho tháng dài nhất. */
  days?: number;
  slotTimes?: Record<string, { startTime: string; endTime: string }>;
}

export interface SlotForecast { slot: string; required: number; min: number; avg: number; max: number }

export interface PatternEvaluation {
  pattern: string[];
  perSlot: SlotForecast[];
  /** Người·khung thiếu / dư cả kỳ (days ngày). */
  personSlotsUnder: number;
  personSlotsOver: number;
  hoursPerPerson: { min: number; avg: number; max: number };
  /** Số lần chuyển "ca kết thúc muộn → hôm sau ca bắt đầu sớm" nghỉ < 12h trong vòng mẫu. */
  shortRestTransitions: number;
  splitEntries: number;
}

export interface PatternSuggestion {
  pattern: string[];
  counts: Record<string, number>;
  /** true = đủ Yêu cầu mọi khung mà không vượt trần giờ. */
  feasible: boolean;
  warnings: string[];
  evaluation: PatternEvaluation | null;
  /** Khi không thể vừa đủ Yêu cầu vừa trong trần: phương án đủ Yêu cầu (vượt trần) để quản lý cân nhắc. */
  overCapAlternative?: { pattern: string[]; evaluation: PatternEvaluation };
}

interface CodeInfo { code: string; slots: number[]; hours: number; split: boolean; start: number; end: number }

const toHour = (hhmm: string | undefined, fallback: number) => {
  if (!hhmm) return fallback;
  const [h, m] = hhmm.split(':').map(Number);
  return Number.isFinite(h) ? h + (Number.isFinite(m) ? m / 60 : 0) : fallback;
};

const buildCodeInfos = (codes: string[], hc: Record<string, number>, times: Record<string, { startTime: string; endTime: string }>): CodeInfo[] => {
  const seen = new Set<string>();
  const out: CodeInfo[] = [];
  for (const raw of codes) {
    const code = normalizePatternCode(raw);
    if (!code || seen.has(code)) continue;
    seen.add(code);
    const slots = code.split('').map(Number);
    const split = slots.some((s, i) => i > 0 && s !== slots[i - 1] + 1);
    const first = String(slots[0]), last = String(slots[slots.length - 1]);
    out.push({
      code, slots, split,
      hours: Math.round(slots.reduce((sum, s) => sum + (hc[String(s)] || 0), 0) * SCALE),
      start: toHour(times[first]?.startTime, 8),
      end: toHour(times[last]?.endTime, 21.5),
    });
  }
  return out;
};

/** Mã ca vai trò cần có trong mẫu: tổng số người theo quy tắc Kho/TN/GH của từng mã (mã chuẩn hoá). */
export const roleCodeMinimums = (rules: Pick<SchedulingRules, 'kho' | 'tn' | 'gh'>): Record<string, number> => {
  const out: Record<string, number> = {};
  for (const group of [rules.kho, rules.tn, rules.gh]) {
    for (const [raw, count] of Object.entries(group || {})) {
      const code = normalizePatternCode(raw);
      if (code && count > 0) out[code] = (out[code] || 0) + count;
    }
  }
  return out;
};

// ---------------------------------------------------------------------------------------------------------------------
// Chọn số mục mỗi mã: thứ tự ưu tiên (từ điển) của mục tiêu
//   requireFull: [thiếu=0 bắt buộc] → ít người·khung dư nhất (= ít ô khung nhất, vì đã đủ mọi khung) → ít giờ → ít ca gãy → ít mã
//   !requireFull (không thể đủ):      ít giờ·người thiếu nhất → ít giờ nhất → ít người·khung dư → …
// ---------------------------------------------------------------------------------------------------------------------
interface MixProblem {
  L: number; req: number[]; codes: CodeInfo[]; slotH: number[]; capTotal: number; minCount: number[]; requireFull: boolean; nodeLimit: number;
}
interface MixResult { x: number[]; key: number[]; hours: number; cov: number[] }

const coverageOf = (x: number[], codes: CodeInfo[]) => {
  const cov = [0, 0, 0, 0, 0, 0];
  x.forEach((n, i) => { if (n) for (const s of codes[i].slots) cov[s - 1] += n; });
  return cov;
};

const keyOf = (x: number[], p: MixProblem): number[] | null => {
  const cov = coverageOf(x, p.codes);
  let defH = 0, over = 0, hours = 0, splits = 0, distinct = 0;
  for (let k = 0; k < 6; k++) { const d = p.req[k] - cov[k]; if (d > 0) defH += d * p.slotH[k]; else over += -d; }
  x.forEach((n, i) => { hours += n * p.codes[i].hours; if (n > 0) { distinct++; if (p.codes[i].split) splits += n; } });
  if (hours > p.capTotal) return null;
  if (p.requireFull) return defH > 0 ? null : [over, hours, splits, distinct];
  return [defH, hours, over, splits, distinct];
};

const lessKey = (a: number[], b: number[]) => { for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] < b[i]; return false; };

/** Nghiệm khởi đầu: tham lam theo "giờ thiếu được bù / giờ của mã", rồi tìm kiếm cục bộ (chuyển 1 mục từ mã a sang mã b). */
const seedSolution = (p: MixProblem): MixResult | null => {
  const m = p.codes.length;
  const x = [...p.minCount];
  let r = p.L - x.reduce((a, b) => a + b, 0);
  if (r < 0) return null;
  while (r > 0) {
    const cov = coverageOf(x, p.codes);
    let best = -1, bestScore = -Infinity;
    for (let i = 0; i < m; i++) {
      const c = p.codes[i];
      const gain = c.slots.reduce((g, s) => g + (p.req[s - 1] > cov[s - 1] ? p.slotH[s - 1] : 0), 0);
      // còn thiếu: chọn mã bù được nhiều giờ thiếu nhất trên mỗi giờ công; hết thiếu: mã ít giờ nhất
      const score = gain > 0 ? (gain * 1000) / Math.max(1, c.hours) : -c.hours - (c.split ? 1 : 0);
      if (score > bestScore) { bestScore = score; best = i; }
    }
    x[best]++; r--;
  }
  // Hàm phạt liên tục để tìm kiếm cục bộ đi qua được vùng chưa khả thi.
  const penalty = (v: number[]) => {
    const cov = coverageOf(v, p.codes);
    let defH = 0, over = 0, hours = 0, splits = 0;
    for (let k = 0; k < 6; k++) { const d = p.req[k] - cov[k]; if (d > 0) defH += d * p.slotH[k]; else over += -d; }
    v.forEach((n, i) => { hours += n * p.codes[i].hours; if (p.codes[i].split) splits += n; });
    const capExcess = Math.max(0, hours - p.capTotal);
    return defH * 1e6 + capExcess * 1e4 + over * 1e3 + hours + splits * 0.1;
  };
  let cur = penalty(x);
  for (let guard = 0; guard < 10_000; guard++) {
    let bestMove: [number, number] | null = null, bestVal = cur;
    for (let a = 0; a < m; a++) {
      if (x[a] <= p.minCount[a]) continue;
      for (let b = 0; b < m; b++) {
        if (a === b) continue;
        x[a]--; x[b]++;
        const v = penalty(x);
        if (v < bestVal - 1e-9) { bestVal = v; bestMove = [a, b]; }
        x[a]++; x[b]--;
      }
    }
    if (!bestMove) break;
    x[bestMove[0]]--; x[bestMove[1]]++; cur = bestVal;
  }
  const key = keyOf(x, p);
  if (!key) return null;
  const cov = coverageOf(x, p.codes);
  return { x, key, hours: x.reduce((h, n, i) => h + n * p.codes[i].hours, 0), cov };
};

/** Nhánh-cận chính xác trên số mục mỗi mã, cắt bằng cận dưới giờ công / giờ thiếu không thể bù; có nghiệm khởi đầu. */
const solveMix = (p: MixProblem): MixResult | null => {
  const { L, req, codes, slotH, capTotal, minCount, requireFull } = p;
  const m = codes.length;
  if (m === 0) return null;
  let best = seedSolution(p);
  const sufMinH: number[] = Array(m + 1).fill(Infinity);
  const sufMinLen: number[] = Array(m + 1).fill(Infinity);
  const sufCover: boolean[][] = Array.from({ length: m + 1 }, () => Array(6).fill(false));
  const sufReserve: number[] = Array(m + 1).fill(0);
  for (let i = m - 1; i >= 0; i--) {
    sufMinH[i] = Math.min(sufMinH[i + 1], codes[i].hours);
    sufMinLen[i] = Math.min(sufMinLen[i + 1], codes[i].slots.length);
    for (let k = 0; k < 6; k++) sufCover[i][k] = sufCover[i + 1][k] || codes[i].slots.includes(k + 1);
    sufReserve[i] = sufReserve[i + 1] + minCount[i];
  }
  const x: number[] = Array(m).fill(0);
  const cov: number[] = Array(6).fill(0);
  let nodes = 0;
  const leaf = () => {
    const key = keyOf(x, p);
    if (key && (!best || lessKey(key, best.key))) {
      best = { x: [...x], key, hours: key[1], cov: [...cov] };
    }
  };
  const dfs = (i: number, r: number, hours: number) => {
    if (++nodes > p.nodeLimit) return;
    if (r < sufReserve[i]) return;
    let defH = 0, unreachableDefH = 0;
    for (let k = 0; k < 6; k++) {
      const d = req[k] - cov[k];
      if (d > 0) {
        defH += d * slotH[k];
        const reducible = sufCover[i][k] ? Math.min(d, r) : 0;
        unreachableDefH += (d - reducible) * slotH[k];
      }
    }
    if (requireFull && unreachableDefH > 0) return;
    const hoursLB = hours + Math.max(r * (i < m ? sufMinH[i] : 0), requireFull ? defH : 0);
    if (hoursLB > capTotal) return;
    if (best) {
      if (requireFull) {
        // Đã đủ mọi khung thì người·khung dư = tổng ô khung − tổng Yêu cầu → cận dưới tuyến tính theo số mục còn lại.
        let slotsNow = 0, reqTotal = 0;
        for (let k = 0; k < 6; k++) { slotsNow += cov[k]; reqTotal += req[k]; }
        const overLB = slotsNow + r * (i < m ? sufMinLen[i] : 0) - reqTotal;
        if (overLB > best.key[0] || (overLB === best.key[0] && hoursLB > best.key[1])) return;
      } else if (unreachableDefH > best.key[0]) return;
    }
    if (i === m - 1) {
      if (r < minCount[i]) return;
      x[i] = r; for (const s of codes[i].slots) cov[s - 1] += r;
      leaf();
      for (const s of codes[i].slots) cov[s - 1] -= r; x[i] = 0;
      return;
    }
    const maxX = r - sufReserve[i + 1];
    // Thử trước quanh số mục của nghiệm tốt nhất hiện có (tìm nhanh nghiệm tốt hơn → cắt mạnh hơn).
    const hint = best ? Math.min(maxX, Math.max(minCount[i], best.x[i])) : maxX;
    const order: number[] = [hint];
    for (let delta = 1; hint - delta >= minCount[i] || hint + delta <= maxX; delta++) {
      if (hint + delta <= maxX) order.push(hint + delta);
      if (hint - delta >= minCount[i]) order.push(hint - delta);
    }
    for (const v of order) {
      x[i] = v; for (const s of codes[i].slots) cov[s - 1] += v;
      dfs(i + 1, r - v, hours + v * codes[i].hours);
      for (const s of codes[i].slots) cov[s - 1] -= v; x[i] = 0;
      if (nodes > p.nodeLimit) return;
    }
  };
  dfs(0, L, 0);
  return best;
};

// ---------------------------------------------------------------------------------------------------------------------
// Thứ tự các mục: mỗi NV đi qua mẫu theo thứ tự ngày → tránh nghỉ < 12h giữa 2 ngày, tránh 2 ca dài liền nhau, tránh đơn điệu.
// ---------------------------------------------------------------------------------------------------------------------
const restHours = (a: CodeInfo, b: CodeInfo) => 24 - a.end + b.start;
const transitionPenalty = (a: CodeInfo, b: CodeInfo) => {
  let pen = 0;
  const rest = restHours(a, b);
  if (rest < 12) pen += 100 + (12 - rest) * 10;
  if (a.hours >= 10 * SCALE && b.hours >= 10 * SCALE) pen += 3;
  return pen;
};
/**
 * Chênh lệch giờ công giữa các NV trong một kỳ `days` ngày: NV thứ i làm các mục i+1..i+days của vòng mẫu, nên nếu mẫu dồn ca
 * dài vào một đoạn thì người rơi vào đoạn đó nhiều giờ hơn hẳn (đo: 60 NV → 153–243h). Trả về (max − min) giờ của các cửa sổ.
 */
const windowSpread = (seq: CodeInfo[], days: number) => {
  const L = seq.length;
  const rem = days % L;
  if (rem === 0) return 0;
  let w = 0;
  for (let k = 1; k <= rem; k++) w += seq[k % L].hours;
  let mn = w, mx = w;
  for (let i = 1; i < L; i++) {
    w += seq[(i + rem) % L].hours - seq[i % L].hours;
    if (w < mn) mn = w;
    if (w > mx) mx = w;
  }
  return (mx - mn) / SCALE;
};

const cycleCost = (seq: CodeInfo[], days: number) => {
  const L = seq.length;
  let cost = 0;
  for (let i = 0; i < L; i++) cost += transitionPenalty(seq[i], seq[(i + 1) % L]);
  let run = 1;
  for (let i = 1; i < L + 3; i++) {
    if (seq[i % L].code === seq[(i - 1) % L].code) { run++; if (run > 2) cost += 2; } else run = 1;
  }
  return cost + windowSpread(seq, days) * 2;
};

const orderForComfort = (codes: CodeInfo[], x: number[], days: number): CodeInfo[] => {
  const remaining = [...x];
  const L = x.reduce((a, b) => a + b, 0);
  if (L === 0) return [];
  const seq: CodeInfo[] = [];
  let cur = remaining.indexOf(Math.max(...remaining));
  for (let n = 0; n < L; n++) {
    if (n > 0) {
      let bestI = -1, bestScore = Infinity;
      for (let i = 0; i < codes.length; i++) {
        if (remaining[i] === 0) continue;
        const score = transitionPenalty(seq[n - 1], codes[i]) * 100 - remaining[i] * 10 + (codes[i].code === seq[n - 1].code ? 20 : 0);
        if (score < bestScore) { bestScore = score; bestI = i; }
      }
      cur = bestI;
    }
    seq.push(codes[cur]);
    remaining[cur]--;
  }
  let cost = cycleCost(seq, days);
  for (let pass = 0; pass < 30 && cost > 0; pass++) {
    let improved = false;
    for (let i = 0; i < L; i++) for (let j = i + 1; j < L; j++) {
      if (seq[i].code === seq[j].code) continue;
      [seq[i], seq[j]] = [seq[j], seq[i]];
      const c = cycleCost(seq, days);
      if (c < cost - 1e-9) { cost = c; improved = true; } else [seq[i], seq[j]] = [seq[j], seq[i]];
    }
    if (!improved) break;
  }
  return seq;
};

// ---------------------------------------------------------------------------------------------------------------------
// Dự báo: xoay đúng như bộ xếp lịch (NV thứ i trong bộ phận, ngày d → mục (i + d) % L), không tính ngày nghỉ.
// ---------------------------------------------------------------------------------------------------------------------
export const evaluateRotationPattern = (
  pattern: string[],
  staffCount: number,
  requirements: DailyRequirements,
  hourConfig: Record<string, number> = HOURS_CONFIG,
  days = 31,
  slotTimes: Record<string, { startTime: string; endTime: string }> = DEFAULT_SHIFT_DEFINITIONS,
): PatternEvaluation | null => {
  const codes = pattern.map(c => normalizePatternCode(c)).filter((c): c is string => !!c);
  const L = codes.length;
  if (L === 0 || staffCount <= 0) return null;
  const perSlot = OPT_SLOTS.map(slot => {
    const row: number[] = [];
    for (let d = 1; d <= days; d++) {
      let n = 0;
      for (let i = 0; i < staffCount; i++) if (codes[(i + d) % L].includes(slot)) n++;
      row.push(n);
    }
    return { slot, required: requirements[slot] || 0, row };
  });
  let under = 0, over = 0;
  for (const r of perSlot) for (const v of r.row) { if (v < r.required) under += r.required - v; else over += v - r.required; }
  const hourOf = (code: string) => code.split('').reduce((s, ch) => s + (hourConfig[ch] || 0), 0);
  const hours = Array.from({ length: staffCount }, (_, i) => {
    let h = 0; for (let d = 1; d <= days; d++) h += hourOf(codes[(i + d) % L]); return h;
  });
  const infos = new Map(buildCodeInfos(codes, hourConfig, slotTimes).map(c => [c.code, c]));
  let shortRest = 0, splits = 0;
  for (let i = 0; i < L; i++) {
    const a = infos.get(codes[i])!, b = infos.get(codes[(i + 1) % L])!;
    if (restHours(a, b) < 12) shortRest++;
    if (a.split) splits++;
  }
  const round1 = (v: number) => Math.round(v * 10) / 10;
  return {
    pattern: codes,
    perSlot: perSlot.map(r => ({ slot: r.slot, required: r.required, min: Math.min(...r.row), avg: round1(r.row.reduce((a, b) => a + b, 0) / r.row.length), max: Math.max(...r.row) })),
    personSlotsUnder: under,
    personSlotsOver: over,
    hoursPerPerson: { min: round1(Math.min(...hours)), avg: round1(hours.reduce((a, b) => a + b, 0) / hours.length), max: round1(Math.max(...hours)) },
    shortRestTransitions: shortRest,
    splitEntries: splits,
  };
};

export const suggestRotationPattern = (input: PatternSuggestionInput): PatternSuggestion => {
  const hc = input.hourConfig ?? HOURS_CONFIG;
  const times = input.slotTimes ?? DEFAULT_SHIFT_DEFINITIONS;
  const N = Math.floor(input.staffCount);
  const days = input.days ?? 31;
  const absent = Math.max(0, Math.min(N - 1, Math.round(input.expectedAbsentPerDay ?? 0)));
  const L = N;
  const warnings: string[] = [];
  const minCounts = input.minCodeCounts ?? {};
  // Mã vai trò luôn được phép dùng (Kho/TN/GH sẽ dùng chúng dù không có trong danh sách).
  const codes = buildCodeInfos([...input.allowedCodes, ...Object.keys(minCounts)], hc, times);
  const empty: PatternSuggestion = { pattern: [], counts: {}, feasible: false, warnings, evaluation: null };
  if (N <= 0) { warnings.push('Chưa có nhân viên trong bộ phận.'); return empty; }
  if (codes.length === 0) { warnings.push('Chưa có mã ca hợp lệ (chỉ dùng số 1–6, không lặp số).'); return empty; }
  const present = N - absent;
  const reqOcc = OPT_SLOTS.map(k => {
    const r = Math.max(0, Math.floor(input.requirements[k] || 0));
    return r === 0 ? 0 : Math.ceil((r * L) / present - 1e-9);
  });
  OPT_SLOTS.forEach((k, i) => {
    const r = input.requirements[k] || 0;
    if (r > 0 && !codes.some(c => c.slots.includes(i + 1))) warnings.push(`Không mã ca nào có khung ${k} — không thể đủ Yêu cầu khung ${k}.`);
    if (r > present) warnings.push(`Khung ${k} cần ${r} người nhưng mỗi ngày chỉ có ~${present} người đi làm.`);
  });
  if (reqOcc.every(v => v === 0)) warnings.push('Chưa nhập Yêu cầu — mẫu dùng các ca ngắn nhất.');
  let minCount = codes.map(c => Math.max(0, Math.floor(minCounts[c.code] ?? 0)));
  if (minCount.reduce((a, b) => a + b, 0) > L) {
    warnings.push('Bộ phận ít người hơn số người Kho/TN/GH cần mỗi ngày — bỏ ràng buộc mã vai trò.');
    minCount = codes.map(() => 0);
  }
  const slotH = OPT_SLOTS.map(k => Math.round((hc[k] || 0) * SCALE));
  const workDays = (days * present) / N;
  const capFor = (hoursPerMonth: number) => Math.round((hoursPerMonth * L * SCALE) / workDays);
  const base = { L, codes, slotH, minCount, nodeLimit: 250_000 };

  /** Giải với trần giờ (tính theo người) `capHours`; trả mẫu đã xếp thứ tự + đánh giá. */
  const solveWithCap = (capHours: number) => {
    const capTotal = capFor(capHours);
    let mix = solveMix({ ...base, req: reqOcc, capTotal, requireFull: true });
    const feasibleHere = !!mix;
    let alt: PatternSuggestion['overCapAlternative'];
    const notes: string[] = [];
    if (!mix) {
      const noCap = solveMix({ ...base, req: reqOcc, capTotal: Number.MAX_SAFE_INTEGER, requireFull: true });
      if (noCap) {
        const altSeq = orderForComfort(codes, noCap.x, days).map(c => c.code);
        const altEval = evaluateRotationPattern(altSeq, N, input.requirements, hc, days, times);
        if (altEval) {
          alt = { pattern: altSeq, evaluation: altEval };
          notes.push(`Muốn đủ Yêu cầu thì giờ công TB ≈ ${Math.round(altEval.hoursPerPerson.avg)}h/người/tháng — vượt trần ${input.maxHoursPerMonth}h. Mẫu dưới đây giữ trần và thiếu ít nhất có thể.`);
        }
      } else {
        notes.push(`Với ${N} người và các mã ca đang chọn, không thể đủ Yêu cầu mọi khung (kể cả vượt trần giờ).`);
      }
      mix = solveMix({ ...base, req: reqOcc, capTotal, requireFull: false }) ?? noCap;
    } else if (input.mode === 'hours') {
      // Chừa khoảng cho ca vai trò dài nhất (vd Giao hàng 2345 = 12h): gán Kho/TN/GH đổi chéo mã ca nên tổng giờ không đổi
      // nhưng người nhận ca dài tăng giờ (đo: chế độ này không chừa → có người 229h/tháng 31 ngày).
      const roleHeadroom = Math.max(0, ...codes.filter((c, i) => minCount[i] > 0).map(c => c.hours / SCALE));
      const target = Math.min(capTotal, capFor((input.targetHoursPerMonth ?? capHours) - roleHeadroom));
      if (mix.hours < target) {
        // Hệ số α lớn nhất để đủ "α × Yêu cầu" (phần dư rải theo tỉ lệ các khung) mà tổng giờ ≤ mục tiêu.
        let lo = 1, hi = 3;
        for (let it = 0; it < 12; it++) {
          const mid = (lo + hi) / 2;
          const req2 = reqOcc.map(v => Math.min(L, Math.ceil(v * mid - 1e-9)));
          const r = solveMix({ ...base, req: req2, capTotal: target, requireFull: true, nodeLimit: 120_000 });
          if (r) { lo = mid; mix = r; } else hi = mid;
        }
      }
    }
    if (!mix) return { seq: [] as string[], mix: null, feasibleHere, alt, notes, evaluation: null as PatternEvaluation | null };
    const seq = orderForComfort(codes, mix.x, days).map(c => c.code);
    return { seq, mix, feasibleHere, alt, notes, evaluation: evaluateRotationPattern(seq, N, input.requirements, hc, days, times) };
  };

  // Trần là theo TỪNG người: L = N, kỳ 30 ngày → mỗi người làm 30/31 mục nên giờ từng người lệch nhau một chút quanh trung bình.
  // Nếu người nhiều nhất vượt trần thì hạ trần trung bình đúng phần vượt rồi giải lại (tối đa 3 lần).
  let capHours = input.maxHoursPerMonth;
  let result = solveWithCap(capHours);
  for (let attempt = 0; attempt < 3 && absent === 0 && result.evaluation && result.evaluation.hoursPerPerson.max > input.maxHoursPerMonth; attempt++) {
    capHours -= result.evaluation.hoursPerPerson.max - input.maxHoursPerMonth;
    const next = solveWithCap(capHours);
    if (!next.mix) break;
    result = next;
  }
  const { seq, mix, feasibleHere: feasible, alt: overCapAlternative, notes, evaluation } = result;
  warnings.push(...notes);
  if (!mix) return { ...empty, overCapAlternative };
  const counts: Record<string, number> = {};
  codes.forEach((c, i) => { if (mix.x[i] > 0) counts[c.code] = mix.x[i]; });
  if (evaluation && evaluation.hoursPerPerson.max > input.maxHoursPerMonth && absent === 0) {
    warnings.push(`Có người ${evaluation.hoursPerPerson.max}h/tháng > trần ${input.maxHoursPerMonth}h.`);
  }
  return { pattern: seq, counts, feasible, warnings, evaluation, overCapAlternative };
};
