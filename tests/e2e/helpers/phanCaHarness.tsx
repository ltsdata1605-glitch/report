/**
 * Harness cho các spec Phân Ca — dựng PhanCaView THẬT trên dev server mà không cần đăng nhập.
 *
 * Vì sao: chủ dự án xoá hẳn lối vào kiểm thử không đăng nhập (`__ycxVaoLoiKiemThu`, 2026-11-18 — "bảo mật tuyệt đối"), nên các
 * spec cũ gọi vaoLoiKiemThu() không vào được app nữa. Harness không mở cửa hậu nào trong app: nó chỉ import component như mọi
 * harness khác trong thư mục này. Ngoài AuthProvider, useAuth() trả trạng thái "chưa đăng nhập" → Phân Ca chạy bằng dữ liệu
 * IndexedDB của trình duyệt test (ScheduleAppDB), KHÔNG đọc/ghi cloud.
 *
 * `seed` (tuỳ chọn) gieo sẵn 1 siêu thị: nhân viên, mẫu ca, quy tắc, Yêu cầu — để đi thẳng vào màn có lịch.
 * Ẩn #root (màn đăng nhập) và gắn vào <body> để Modal (portal ra body) nổi đúng lớp như trong app. Bọc LayoutProvider với
 * `?tab=tools-phanca` và dựng sẵn 2 khe như khung app thật: `#global-header-actions` (thanh công cụ laptop của Phân Ca — Ca Xoay,
 * Xuất Sheet… portal vào đó) và `#mobile-topbar-actions` (khe nút thanh trên iPhone).
 */
import React from 'react';
import { createRoot } from 'react-dom/client';
import PhanCaView from '../../../features/phan-ca/PhanCaView';
import { LayoutProvider } from '../../../contexts/LayoutContext';
import * as idb from '../../../features/phan-ca/db/idb';
import { DEFAULT_RULES } from '../../../features/phan-ca/constants';
import type { DailyRequirements, SbhGenderBoost, SchedulingRules, StaffInitialData } from '../../../features/phan-ca/types';

export interface PhanCaSeed {
    supermarket: string;
    monthYear: string;
    duration?: number;
    nams: StaffInitialData[];
    nus: StaffInitialData[];
    patterns: Record<string, string[]>;
    dailyRequirements?: DailyRequirements;
    rules?: SchedulingRules;
    /** Cài đặt trên thanh Mục tiêu (lưu trong uiState như app thật). */
    settings?: { includeTnInSbh?: boolean; autoAddWeekendShifts?: boolean; sbhGenderBoost?: SbhGenderBoost };
}

export async function mountHarness(seed?: PhanCaSeed): Promise<void> {
    await idb.initDB();
    await idb.saveData('hasSeenPatternHelp', true);
    if (seed) {
        const sm = seed.supermarket;
        await idb.saveData('meta_supermarkets', [sm]);
        await idb.saveData('uiState', { monthYear: seed.monthYear, startDay: 1, duration: seed.duration ?? 31, lastSupermarket: sm, ...(seed.settings ?? {}) });
        await idb.saveData(`${sm}::nams`, seed.nams);
        await idb.saveData(`${sm}::nus`, seed.nus);
        await idb.saveData(`${sm}::departmentPatterns`, seed.patterns);
        await idb.saveData(`${sm}::rules`, seed.rules ?? DEFAULT_RULES);
        if (seed.dailyRequirements) await idb.saveData(`${sm}::dailyRequirements`, seed.dailyRequirements);
    }
    const root = document.getElementById('root');
    if (root) root.style.display = 'none';
    window.history.replaceState(null, '', `${window.location.pathname}?tab=tools-phanca`);
    const host = document.createElement('div');
    host.id = 'phanca-harness';
    document.body.appendChild(host);
    createRoot(host).render(
        <LayoutProvider>
            {/* Hai khe của khung app (App.tsx): thanh laptop + khe nút trên thanh iPhone. */}
            <div id="global-header-actions" className="hidden lg:flex justify-end p-2" />
            <div id="mobile-topbar-actions" className="lg:hidden flex justify-end p-2" />
            <PhanCaView />
        </LayoutProvider>,
    );
}
