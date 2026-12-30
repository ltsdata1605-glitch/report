/**
 * Harness cho tests/e2e/gd8-cong-tac-chung.spec.ts — `Switch` THẬT (components/shared/ui) gắn đúng hai kiểu markup mà app dùng:
 * trong <label> (EmployeeAnalysis cũ) và chỉ-để-nhìn trong một hàng bấm được (SummaryTableHeader cũ). Cả hai popover đó nằm ở màn Phân tích
 * đã xoá (eb1fa51, 2026-11-14) nên kiểm thẳng component dùng chung.
 */
import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Switch } from '../../../components/shared/ui/Switch';

function Harness() {
    const [tab, setTab] = useState(true);
    const [cot, setCot] = useState(true);
    const [lanTab, setLanTab] = useState(0);
    const [lanCot, setLanCot] = useState(0);
    const bamHang = () => { setCot(v => !v); setLanCot(n => n + 1); };
    return (
        <div id="cong-tac-harness" style={{ position: 'fixed', inset: 0, zIndex: 9999, background: '#fff', padding: 24, width: 360 }}>
            <label htmlFor="vis-toggle-x" className="flex items-center justify-between p-2 cursor-pointer" data-testid="nhan">
                <span>Thi đua</span>
                <Switch size="sm" id="vis-toggle-x" checked={tab} onChange={() => { setTab(v => !v); setLanTab(n => n + 1); }} label="Thi đua" />
            </label>
            <div role="button" tabIndex={0} className="flex items-center justify-between p-2 cursor-pointer" data-testid="hang" onClick={bamHang}>
                <span>TrB SL</span>
                <span aria-hidden="true" className="pointer-events-none inline-flex">
                    <Switch size="sm" checked={cot} onChange={() => {}} tabIndex={-1} />
                </span>
            </div>
            <output data-testid="so-lan">{lanTab}/{lanCot}</output>
        </div>
    );
}

export function mountCongTacHarness() {
    const el = document.createElement('div');
    document.body.appendChild(el);
    createRoot(el).render(<Harness />);
}
