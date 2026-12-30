/**
 * Harness cho spec In Sticker — dựng StickerPrinterView THẬT trên dev server mà không cần đăng nhập (cùng cách với phanCaHarness.tsx:
 * lối vào kiểm thử `__ycxVaoLoiKiemThu` đã bị chủ dự án xoá hẳn 2026-11-18). Chỉ import component, không mở cửa hậu nào trong app.
 * Ngoài AuthProvider, useAuth() trả "chưa đăng nhập" → chạy bằng IndexedDB của trình duyệt test, KHÔNG đọc/ghi cloud.
 */
import React from 'react';
import { createRoot } from 'react-dom/client';
import StickerPrinterView from '../../../features/sticker-event/StickerPrinterView';
import { LayoutProvider } from '../../../contexts/LayoutContext';
import { MenuConfigProvider } from '../../../contexts/MenuConfigContext';
import ErrorBoundary from '../../../components/shared/ui/ErrorBoundary';

export function mountHarness(): void {
    const root = document.getElementById('root');
    if (root) root.style.display = 'none';
    const host = document.createElement('div');
    host.id = 'sticker-harness';
    document.body.appendChild(host);
    createRoot(host).render(
        <LayoutProvider>
            <MenuConfigProvider>
                {/* Hai khe của khung app (App.tsx): thanh laptop (dải chọn loại tem portal vào đây) + khe nút trên thanh iPhone. */}
                <div id="global-header-actions" className="hidden lg:flex justify-end p-2" />
                <div id="mobile-topbar-actions" className="lg:hidden flex justify-end p-2" />
                {/* Như App.tsx: màn lỗi thì hiện khung báo lỗi thay vì trang trắng. */}
                <ErrorBoundary name="In Sticker"><StickerPrinterView /></ErrorBoundary>
            </MenuConfigProvider>
        </LayoutProvider>,
    );
}
