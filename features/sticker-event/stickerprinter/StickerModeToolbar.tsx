import React, { useState, useEffect } from 'react';
import { AppIcon } from '../../../components/shared/ui/icon/AppIcon';
import { useActiveTab } from '../../../contexts/LayoutContext';
import { useMenuConfig } from '../../../contexts/MenuConfigContext';
import { Button } from '../../../components/shared/ui/Button';
import { TopBarActions } from '../../../components/shared/ui/TopBarActions';
import { Tabs } from '../../../components/shared/ui/Tabs';

interface StickerModeToolbarProps {
    stickerMode: 'sticker';
    stickerType: 'gia_soc' | 'gio_vang' | 'draw';
    onSelectGiaSoc: () => void;
    onSelectGioVang: () => void;
    onSelectDraw: () => void;
    getActiveFieldLabel: () => string;
    getDrawActiveFieldLabel: () => string;
    getActiveFontSize: () => number;
    getDrawActiveFontSize: () => number;
    onDecreaseFontSize: () => void;
    onIncreaseFontSize: () => void;
}

export const StickerModeToolbar: React.FC<StickerModeToolbarProps> = ({
    stickerMode, stickerType, onSelectGiaSoc, onSelectGioVang, onSelectDraw,
    getActiveFieldLabel, getDrawActiveFieldLabel, getActiveFontSize, getDrawActiveFontSize,
    onDecreaseFontSize, onIncreaseFontSize,
}) => {
    const { activeTab } = useActiveTab();
    const { isFeatureEnabled } = useMenuConfig();
    const [mounted, setMounted] = useState(false);
    const [isMobile, setIsMobile] = useState(false);

    useEffect(() => {
        setMounted(true);
    }, []);

    useEffect(() => {
        const checkMobile = () => setIsMobile(window.innerWidth < 1024);
        checkMobile();
        window.addEventListener('resize', checkMobile);
        return () => window.removeEventListener('resize', checkMobile);
    }, []);

    if (!mounted || activeTab !== 'tools-print-sticker') return null;

    const allStickerTabs = [
        { id: 'gia_soc', featureKey: 'tools-print-sticker:gia_soc', label: 'Giá Sốc', shortLabel: 'Giá sốc', icon: 'quick' as const, color: 'sky', onClick: onSelectGiaSoc, isActive: stickerMode === 'sticker' && stickerType === 'gia_soc' },
        { id: 'gio_vang', featureKey: 'tools-print-sticker:gio_vang', label: 'Giờ Vàng', shortLabel: 'Giờ vàng', icon: 'clock' as const, color: 'amber', onClick: onSelectGioVang, isActive: stickerMode === 'sticker' && stickerType === 'gio_vang' },
        { id: 'draw', featureKey: 'tools-print-sticker:draw', label: 'Phiếu', shortLabel: 'Phiếu', icon: 'coupon' as const, color: 'rose', onClick: onSelectDraw, isActive: stickerMode === 'sticker' && stickerType === 'draw' },
    ];

    // Lọc theo cấu hình bật/tắt từ Quản trị hệ thống
    const stickerTabs = allStickerTabs.filter(tab => isFeatureEnabled(tab.featureKey));

    // iPhone / iPad (GĐ7, KE_HOACH_GIAO_DIEN_APPLE.md): KHÔNG nhét dải chế độ vào thanh trên nữa (trước: thanh 470px nhét vào
    // khe ~250px, phải vuốt ngang mới thấy "Sticker" và ô cỡ chữ — apple-tuong-thich đỏ ở mọi khung cảm ứng). Nay là HÀNG
    // THỨ HAI ngay dưới thanh trên: segmented 3 loại tem chia đều + hàng cỡ chữ (chỉ ở chế độ tem) với nút −/+ 44px.
    if (isMobile) {
        const activeId = stickerType;
        const chon: Record<string, () => void> = { gia_soc: onSelectGiaSoc, gio_vang: onSelectGioVang, draw: onSelectDraw };
        const oDangChon = (stickerType === 'draw' ? getDrawActiveFieldLabel() : getActiveFieldLabel()).replace(/^Cỡ chữ\s*/, '');
        return (
            <div data-testid="sticker-mode-bar" className="no-print shrink-0 bg-slate-50/95 border-b border-slate-200 px-3 sm:px-4 pt-2 pb-2">
                <div className="space-y-1.5 sm:max-w-lg sm:mx-auto">
                    <Tabs
                        variant="segment"
                        size="sm"
                        fullWidth
                        activeId={activeId}
                        onChange={id => chon[id]?.()}
                        items={stickerTabs.map(t => ({ id: t.id, label: t.shortLabel }))}
                    />
                    {stickerMode === 'sticker' && (
                        <div className="flex items-center justify-between gap-3 pl-1">
                            {/* Ô đang chọn trên bản xem trước. Nhãn Phiếu đã có sẵn "Cỡ chữ …", nhãn tem thì không → bỏ tiền tố rồi
                            ghép một lần, tránh "Cỡ chữ Cỡ chữ Thông tin trái". */}
                            <span className="type-footnote text-slate-500 truncate min-w-0">
                                Cỡ chữ{oDangChon && <> <span className="font-semibold text-slate-800">{oDangChon}</span></>}
                            </span>
                            <div className="flex items-center shrink-0 rounded-control bg-white border border-slate-200">
                                <Button variant="ghost" size="none" onMouseDown={e => e.preventDefault()} onClick={onDecreaseFontSize}
                                    className="ycx-hit h-9 w-11 flex text-slate-700 active:bg-slate-100 rounded-l-control"
                                    title="Giảm size" aria-label="Giảm cỡ chữ">
                                    <AppIcon name="minus" size="md" />
                                </Button>
                                <span className="min-w-10 text-center type-subhead font-semibold tabular-nums text-slate-900 border-x border-slate-200 leading-9">
                                    {stickerType === 'draw' ? getDrawActiveFontSize().toFixed(1) : getActiveFontSize()}
                                </span>
                                <Button variant="ghost" size="none" onMouseDown={e => e.preventDefault()} onClick={onIncreaseFontSize}
                                    className="ycx-hit h-9 w-11 flex text-slate-700 active:bg-slate-100 rounded-r-control"
                                    title="Tăng size" aria-label="Tăng cỡ chữ">
                                    <AppIcon name="add" size="md" />
                                </Button>
                            </div>
                        </div>
                    )}
                </div>
            </div>
        );
    }

    const getModeColorClasses = (color: string, isActive: boolean) => {
        if (!isActive) return 'text-slate-500 hover:text-slate-700 hover:bg-slate-50 dark:text-slate-400 dark:hover:text-slate-200 dark:hover:bg-slate-800/50';
        switch (color) {
            case 'emerald': return 'bg-emerald-50/80 hover:bg-emerald-100 dark:bg-emerald-900/30 dark:hover:bg-emerald-900/50 text-emerald-700 dark:text-emerald-400 font-semibold';
            case 'amber': return 'bg-amber-50/80 hover:bg-amber-100 dark:bg-amber-900/30 dark:hover:bg-amber-900/50 text-amber-700 dark:text-amber-400 font-semibold';
            case 'rose': return 'bg-rose-50/80 hover:bg-rose-100 dark:bg-rose-900/30 dark:hover:bg-rose-900/50 text-rose-700 dark:text-rose-400 font-semibold';
            case 'sky': return 'bg-sky-50/80 hover:bg-sky-100 dark:bg-sky-900/30 dark:hover:bg-sky-900/50 text-sky-700 dark:text-sky-400 font-semibold';
            default: return 'bg-sky-50/80 hover:bg-sky-100 dark:bg-sky-900/30 dark:hover:bg-sky-900/50 text-sky-700 dark:text-sky-400 font-semibold';
        }
    };

    return (
        <TopBarActions enabled={activeTab === 'tools-print-sticker'}>
            {/* Nhóm chọn chế độ in — Chuẩn 100% theo Hình 1 / Report BI */}
            <TopBarActions.Group>
                {stickerTabs.map((tab, idx) => (
                    <Button
                        variant="tab"
                        size="none"
                        key={tab.id}
                        onClick={tab.onClick}
                        className={`flex items-center justify-center gap-2 px-4 py-2 text-base font-medium shrink-0 focus:outline-none ${idx > 0 ? 'border-l border-slate-100 dark:border-slate-700' : ''} ${getModeColorClasses(tab.color, tab.isActive)}`}
                        title={tab.label}
                    >
                        <AppIcon name={tab.icon} size="md" />
                        <span>{tab.label}</span>
                    </Button>
                ))}
            </TopBarActions.Group>

            {/* Nhóm điều chỉnh cỡ chữ (khi ở chế độ tem/phiếu) — Nền trắng đồng bộ */}
            {stickerMode === 'sticker' && (
                <div className="flex items-center gap-2 px-4 py-2 rounded-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shadow-sm shrink-0">
                    <span className="text-sm font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap">
                        {stickerType === 'draw' ? `${getDrawActiveFieldLabel()}:` : `${getActiveFieldLabel()}:`}
                    </span>
                    <div className="flex items-center bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-full h-7">
                        <Button
                            variant="ghost"
                            size="none"
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={onDecreaseFontSize}
                            className="h-full w-7 flex hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-400 font-black rounded-l-full text-sm"
                            title="Giảm size"
                        >
                            -
                        </Button>
                        <span className="px-1.5 text-sm font-bold text-slate-700 dark:text-slate-300 min-w-7 text-center tabular-nums">
                            {stickerType === 'draw' ? getDrawActiveFontSize().toFixed(1) : getActiveFontSize()}
                        </span>
                        <Button
                            variant="ghost"
                            size="none"
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={onIncreaseFontSize}
                            className="h-full w-7 flex hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-400 font-black rounded-r-full text-sm"
                            title="Tăng size"
                        >
                            +
                        </Button>
                    </div>
                </div>
            )}
        </TopBarActions>
    );
};
