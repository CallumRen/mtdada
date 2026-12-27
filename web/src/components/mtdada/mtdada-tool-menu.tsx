import type { ReactNode } from "react";
import { Check } from "lucide-react";

import "./mtdada-tool-menu.css";

export function MtdadaToolMenuOption({ icon, label, featured, checked, endIcon }: { icon: ReactNode; label: string; featured?: boolean; checked?: boolean; endIcon?: ReactNode }) {
    return (
        <span className="mtdada-tool-menu-option">
            <span aria-hidden className={`mtdada-tool-menu-icon${featured ? " is-featured" : ""}`}>
                {icon}
            </span>
            <span>{label}</span>
            {checked ? <Check aria-hidden className="mtdada-tool-menu-check" /> : endIcon}
        </span>
    );
}

export function MtdadaToolMenuSurface({ children, columns = 3, spreadGroup, className = "", description, detailEnd }: { children: ReactNode; columns?: number; spreadGroup?: boolean; className?: string; description: string; detailEnd?: ReactNode }) {
    return (
        <div className={`mtdada-tool-menu ${className}`} data-columns={columns} data-spread-group={spreadGroup || undefined}>
            {children}
            <div className="mtdada-tool-menu-detail" aria-hidden="true">
                <span>{description}</span>
                {detailEnd}
            </div>
        </div>
    );
}
