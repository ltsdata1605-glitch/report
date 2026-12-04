import type { SchedulingRules } from '../types';
import { HOURS_CONFIG } from '../constants';
import { roleGenderRule, type SpecialRoleTag } from './rules';

/**
 * "Chênh SBH trong giới ≤ 3h" có đạt được cùng mức "Ưu tiên SBH" đang chọn không — CHỨNG MINH theo số ca (2026-12-04).
 *
 * Giờ SBH là NGUYÊN CA (Kho 6,5–7h, GH 9h…), nên muốn mọi người cùng giới lệch nhau ≤ S giờ thì số ca mỗi người bị ép vào vài tổ hợp,
 * kéo theo chênh trung bình Nữ − Nam chỉ còn vài mức. Đo trên lịch T12/2026 của chủ dự án (15 Nam / 16 Nữ, TN không tính): ≤ 3h CHỈ khi
 * Nam cao hơn Nữ 3,8–5,5h → "Nữ cao hơn 5h" + "≤ 3h" là không thể, dù xếp kiểu gì.
 *
 * Cách tính: quy hoạch động theo SỐ CA của từng người. Mã ca gom theo số giờ (cùng số giờ thì như nhau với SBH); mỗi giới một bảng trạng
 * thái "tổng số ca mỗi nhóm giờ" sau khi chia cho k người, mỗi người có tổng giờ trong cửa sổ [L, L + S]; chiều cuối là bitset. Hai giới
 * nối nhau bằng tổng ca từng nhóm (cơ cấu Kho T2/T5 thành cận). NỚI LỎNG: bỏ qua mẫu ca xoay, khoảng cách giữa các ca, ngày nghỉ/bận —
 * lịch thật chỉ có thể KHÓ hơn, nên kết luận "không thể" là chắc chắn; còn "có thể" chỉ là chưa loại được.
 */

export interface SpreadBoundInput {
  rules: SchedulingRules;
  /** Số Nam / Nữ được cân SBH (cùng tiêu chí với ô "Chênh SBH": isSbhBalancedStaff + hasWorkingDay). */
  nam: number;
  nu: number;
  includeTn: boolean;
  year: number;
  month: number;
  startDay: number;
  duration: number;
}

interface HourGroup {
  /** Số giờ một ca, tính bằng NỬA GIỜ (số nguyên: 6,5h → 13). */
  h2: number;
  total: number;
  namMin: number;
  namMax: number;
}

const halfHours = (code: string) => Math.round(code.split('').reduce((sum, ch) => sum + (HOURS_CONFIG[ch] || 0), 0) * 2);

/** Gom ca vai trò theo số giờ; mỗi nhóm có tổng ca cả kỳ và cận số ca của Nam (Nữ = tổng − Nam). */
const buildGroups = (input: SpreadBoundInput): HourGroup[] => {
  const { rules, includeTn, year, month, startDay, duration } = input;
  let monThu = 0;
  for (let d = 1; d <= duration; d++) {
    const dow = new Date(year, month - 1, startDay + d - 1).getDay();
    if (dow === 1 || dow === 4) monThu++;
  }
  const composition = rules.khoMonThuComposition ?? '2Nam';
  const roles: [SpecialRoleTag, Record<string, number> | undefined][] = [['GH', rules.gh], ['Kho', rules.kho], ...(includeTn ? [['TN', rules.tn] as [SpecialRoleTag, Record<string, number>]] : [])];
  const byHours = new Map<number, HourGroup>();
  for (const [tag, table] of roles) {
    const gender = roleGenderRule(rules, tag);
    for (const [code, count] of Object.entries(table || {})) {
      if (!(count > 0)) continue;
      const h2 = halfHours(code);
      if (h2 <= 0) continue;
      const total = count * duration;
      let namMin = 0;
      let namMax = total;
      if (gender === 'Nam') namMin = total;
      else if (gender === 'Nu') namMax = 0;
      else if (tag === 'Kho' && count === 2) {
        // Cơ cấu Kho thứ 2/thứ 5 (scheduleService / findKhoCompositionIssues): mã Kho 2 người.
        if (composition === '1Nam1Nu') { namMin = monThu; namMax = total - monThu; }
        else namMin = 2 * monThu;
      }
      const group = byHours.get(h2) ?? { h2, total: 0, namMin: 0, namMax: 0 };
      group.total += total;
      group.namMin += namMin;
      group.namMax += namMax;
      byHours.set(h2, group);
    }
  }
  return [...byHours.values()].sort((a, b) => b.h2 - a.h2);
};

/** Trần trạng thái của một giới (ô × từ) — vượt thì không kết luận (trả null) thay vì làm treo màn hình. */
const STATE_CAP = 400_000;

interface GenderDp {
  /** Chỉ số nhóm (trong mảng nhóm chung) mà giới này làm được. */
  groupIdx: number[];
  max: number[];
  /** Các chiều trừ chiều cuối: bước nhảy + kích thước. */
  strides: number[];
  prefixCount: number;
  words: number;
}

const prepareGender = (groups: HourGroup[], maxFor: (g: HourGroup) => number): GenderDp | null => {
  const groupIdx: number[] = [];
  const max: number[] = [];
  groups.forEach((g, i) => { const m = maxFor(g); if (m > 0) { groupIdx.push(i); max.push(m); } });
  if (groupIdx.length === 0) return { groupIdx, max, strides: [], prefixCount: 1, words: 1 };
  const last = max.length - 1;
  const strides: number[] = [];
  let prefixCount = 1;
  for (let i = last - 1; i >= 0; i--) { strides[i] = prefixCount; prefixCount *= max[i] + 1; }
  const words = Math.ceil((max[last] + 1) / 32);
  if (prefixCount * words > STATE_CAP) return null;
  return { groupIdx, max, strides, prefixCount, words };
};

/**
 * Tập tổng ca (theo nhóm giờ của giới) đạt được khi chia cho `persons` người, mỗi người có tổng giờ (nửa giờ) trong [lo2, hi2].
 * Kết quả: mảng prefixCount × words (bit thứ c của ô p = chiều cuối bằng c).
 */
const reachable = (dp: GenderDp, groups: HourGroup[], persons: number, lo2: number, hi2: number): Uint32Array => {
  const { groupIdx, max, strides, prefixCount, words } = dp;
  const k = groupIdx.length;
  const out = new Uint32Array(prefixCount * words);
  if (k === 0) { if (lo2 <= 0 && 0 <= hi2) out[0] = 1; return out; }
  const h = groupIdx.map(i => groups[i].h2);
  // Liệt kê kiểu người: vector số ca mỗi nhóm có tổng giờ trong cửa sổ.
  const types: number[][] = [];
  const cur = new Array<number>(k).fill(0);
  const walk = (i: number, sum: number) => {
    if (i === k) { if (sum >= lo2) types.push([...cur]); return; }
    for (let c = 0; c <= max[i] && sum + c * h[i] <= hi2; c++) { cur[i] = c; walk(i + 1, sum + c * h[i]); }
    cur[i] = 0;
  };
  walk(0, 0);
  if (types.length === 0) return out;
  const last = k - 1;
  // Giải mã chỉ số tiền tố → số ca từng chiều (trừ chiều cuối), tính 1 lần.
  const decode: Int32Array[] = Array.from({ length: Math.max(0, last) }, () => new Int32Array(prefixCount));
  for (let p = 0; p < prefixCount; p++) { let rem = p; for (let i = 0; i < last; i++) { decode[i][p] = Math.floor(rem / strides[i]); rem %= strides[i]; } }
  const lastMax = max[last];
  let a = new Uint32Array(prefixCount * words);
  a[0] = 1; // 0 người: tổng 0
  let b = new Uint32Array(prefixCount * words);
  for (let person = 0; person < persons; person++) {
    b.fill(0);
    let any = false;
    for (let p = 0; p < prefixCount; p++) {
      const base = p * words;
      let nonzero = false;
      for (let w = 0; w < words; w++) if (a[base + w]) { nonzero = true; break; }
      if (!nonzero) continue;
      for (const t of types) {
        let q = p;
        let ok = true;
        for (let i = 0; i < last; i++) { const v = decode[i][p] + t[i]; if (v > max[i]) { ok = false; break; } q += t[i] * strides[i]; }
        if (!ok) continue;
        const shift = t[last];
        if (shift > lastMax) continue;
        const ws = shift >>> 5, bs = shift & 31, dst = q * words;
        for (let w = words - 1; w >= ws; w--) {
          const hiPart = a[base + w - ws] << bs;
          const loPart = bs && w - ws - 1 >= 0 ? a[base + w - ws - 1] >>> (32 - bs) : 0;
          const v = (hiPart | loPart) >>> 0;
          if (v) { b[dst + w] |= v; any = true; }
        }
      }
    }
    // Cắt bit vượt lastMax ở từ cuối.
    const extra = words * 32 - (lastMax + 1);
    if (extra > 0) { const mask = 0xffffffff >>> extra; for (let p = 0; p < prefixCount; p++) b[p * words + words - 1] &= mask; }
    [a, b] = [b, a];
    if (!any) { a.fill(0); break; }
  }
  out.set(a);
  return out;
};

const hasBit = (arr: Uint32Array, dp: GenderDp, counts: number[]): boolean => {
  const k = dp.groupIdx.length;
  if (k === 0) return arr[0] === 1;
  const last = k - 1;
  let p = 0;
  for (let i = 0; i < last; i++) { if (counts[i] < 0 || counts[i] > dp.max[i]) return false; p += counts[i] * dp.strides[i]; }
  const c = counts[last];
  if (c < 0 || c > dp.max[last]) return false;
  return ((arr[p * dp.words + (c >>> 5)] >>> (c & 31)) & 1) === 1;
};

/**
 * Các mức chênh Nữ − Nam (giờ, làm tròn 0,01) đạt được khi trong MỖI giới người cao nhất − thấp nhất ≤ `maxSpread` giờ.
 * `gapBand` (nếu có) chỉ xét các mức trong khoảng đó — nhanh hơn nhiều (ít cửa sổ). null = không tính được (dữ liệu lạ / quá lớn).
 */
export const feasibleSbhGaps = (input: SpreadBoundInput, maxSpread = 3, gapBand?: [number, number]): number[] | null => {
  const { nam, nu } = input;
  if (nam <= 0 || nu <= 0 || input.duration <= 0) return null;
  const groups = buildGroups(input);
  if (groups.length === 0) return null;
  if (groups.some(g => g.namMin > g.namMax)) return null;
  const S2 = Math.round(maxSpread * 2);
  const namDp = prepareGender(groups, g => g.namMax);
  const nuDp = prepareGender(groups, g => g.total - g.namMin);
  if (!namDp || !nuDp) return null;

  const H2 = groups.reduce((s, g) => s + g.total * g.h2, 0);
  // Tổng giờ (nửa giờ) Nữ có thể nhận: từ cận nhóm.
  const nuMin2 = groups.reduce((s, g) => s + (g.total - g.namMax) * g.h2, 0);
  const nuMax2 = groups.reduce((s, g) => s + (g.total - g.namMin) * g.h2, 0);
  // Nữ − Nam = Hf/(2·nu) − (H − Hf)/(2·nam)  ⇔  Hf = (2·gap + H/nam) / (1/nu + 1/nam)
  const hfForGap = (gap: number) => (2 * gap + H2 / nam) / (1 / nu + 1 / nam);
  let hfLo = nuMin2, hfHi = nuMax2;
  if (gapBand) { hfLo = Math.max(hfLo, Math.floor(hfForGap(gapBand[0]))); hfHi = Math.min(hfHi, Math.ceil(hfForGap(gapBand[1]))); }
  if (hfLo > hfHi) return [];
  // Cửa sổ của mỗi giới phải chứa trung bình của giới đó: lo2 ∈ [tb − S, tb].
  const unionOver = (dp: GenderDp, persons: number, windows: Iterable<number>) => {
    const u = new Uint32Array(dp.prefixCount * dp.words);
    for (const lo2 of windows) {
      const r = reachable(dp, groups, persons, lo2, lo2 + S2);
      for (let i = 0; i < u.length; i++) u[i] |= r[i];
    }
    return u;
  };
  const windowsAround = (avgLo: number, avgHi: number) => {
    const out: number[] = [];
    for (let lo2 = Math.max(0, Math.ceil(avgLo) - S2); lo2 <= Math.floor(avgHi); lo2++) out.push(lo2);
    return out;
  };
  // Phía Nữ (rẻ) trước; phía Nam (đắt nhất — 3 nhóm giờ) chỉ tính ở các cửa sổ ứng với tổng giờ Nữ đạt được.
  const uNu = unionOver(nuDp, nu, windowsAround(hfLo / nu, hfHi / nu));

  const full = new Array<number>(groups.length).fill(0);
  const candidates: { hf: number; namCounts: number[] }[] = [];
  // Một vector số ca của Nữ (theo nhóm của Nữ) đạt được → Nam = tổng − Nữ từng nhóm, phải nằm trong cận của Nam.
  const consider = (nuCounts: number[]) => {
    full.fill(0);
    nuDp.groupIdx.forEach((g, j) => { full[g] = nuCounts[j]; });
    let hf = 0;
    for (let g = 0; g < groups.length; g++) {
      const namCount = groups[g].total - full[g];
      if (namCount < groups[g].namMin || namCount > groups[g].namMax) return;
      hf += full[g] * groups[g].h2;
    }
    if (hf < hfLo || hf > hfHi) return;
    candidates.push({ hf, namCounts: namDp.groupIdx.map(g => groups[g].total - full[g]) });
  };
  const kf = nuDp.groupIdx.length;
  if (kf === 0) {
    if (uNu[0] & 1) consider([]);
  } else {
    // Chỉ duyệt các bit đang bật của tập Nữ đạt được.
    const lastF = kf - 1;
    const counts = new Array<number>(kf).fill(0);
    for (let p = 0; p < nuDp.prefixCount; p++) {
      let rem = p;
      for (let i = 0; i < lastF; i++) { counts[i] = Math.floor(rem / nuDp.strides[i]); rem %= nuDp.strides[i]; }
      for (let w = 0; w < nuDp.words; w++) {
        let word = uNu[p * nuDp.words + w];
        while (word) {
          const bit = 31 - Math.clz32(word & -word);
          word &= word - 1;
          counts[lastF] = w * 32 + bit;
          consider(counts);
        }
      }
    }
  }
  if (candidates.length === 0) return [];
  const namWindows = new Set<number>();
  for (const hf of new Set(candidates.map(c => c.hf))) {
    const avg = (H2 - hf) / nam;
    for (const lo2 of windowsAround(avg, avg)) namWindows.add(lo2);
  }
  const uNam = unionOver(namDp, nam, [...namWindows].sort((a, b) => a - b));
  const gaps = new Set<number>();
  for (const { hf, namCounts } of candidates) {
    if (!hasBit(uNam, namDp, namCounts)) continue;
    const gap = hf / (2 * nu) - (H2 - hf) / (2 * nam);
    // Cận Hf của dải đã làm tròn ra ngoài → lọc lại đúng dải.
    if (gapBand && (gap < gapBand[0] - 1e-9 || gap > gapBand[1] + 1e-9)) continue;
    gaps.add(Math.round(gap * 100) / 100);
  }
  return [...gaps].sort((x, y) => x - y);
};

export interface GapInterval { lo: number; hi: number }

/** Gộp các mức chênh rời thành khoảng (2 mức cách nhau ≤ `within` giờ → cùng khoảng). */
export const toGapIntervals = (gaps: number[], within = 1): GapInterval[] => {
  const out: GapInterval[] = [];
  for (const g of gaps) {
    const last = out[out.length - 1];
    if (last && g - last.hi <= within) last.hi = g;
    else out.push({ lo: g, hi: g });
  }
  return out;
};

/**
 * Khoảng đạt được GẦN mục tiêu nhất ở mỗi phía (dưới / trên) — để nói "≤ 3h chỉ có thể khi …" mà không liệt kê các mức cực đoan
 * vẫn hợp lệ về toán (vd dồn hết Kho cho một giới → "Nam hơn Nữ 46h").
 */
export const nearestGapIntervals = (gaps: number[], target: number): { below?: GapInterval; above?: GapInterval } => {
  // Chỉ gọi khi mục tiêu KHÔNG đạt được (dải ±1,5h rỗng): khi đó không khoảng gộp nào (bước ≤ 1h) chứa được mục tiêu.
  const intervals = toGapIntervals(gaps);
  return { below: [...intervals].reverse().find(iv => iv.hi < target), above: intervals.find(iv => iv.lo > target) };
};
