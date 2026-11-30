import type { StaffMember, MonThuKhoComposition } from '../types';

export const selectKhoMonThuCandidates = (
  candidates: StaffMember[],
  composition: MonThuKhoComposition = '2Nam',
): StaffMember[] => {
  const nam = candidates.filter(staff => staff.gender === 'Nam');
  const nu = candidates.filter(staff => staff.gender === 'Nu');
  if (composition === '1Nam1Nu') {
    return nam.length > 0 && nu.length > 0 ? [nam[0], nu[0]] : [];
  }
  return nam.slice(0, 2);
};
