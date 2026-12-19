"use client";
import { CSSProperties, ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";

/** Pill whose highlight glides to the tapped option. */
export function Segmented<T extends string | number>({
  options,
  value,
  onChange,
  label,
}: {
  options: { value: T; label: ReactNode }[];
  value: T;
  onChange: (v: T) => void;
  label: string;
}) {
  const i = Math.max(0, options.findIndex((o) => o.value === value));
  return (
    <div className="seg" role="radiogroup" aria-label={label} style={{ "--n": options.length, "--i": i } as CSSProperties}>
      <span className="seg-thumb" aria-hidden />
      {options.map((o) => (
        <button key={String(o.value)} type="button" role="radio" aria-checked={o.value === value} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** Switch whose knob squashes while pressed and stretches as it travels. */
export function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button type="button" role="switch" aria-checked={checked} className="tg" onClick={() => onChange(!checked)}>
      <span className="tg-label">{label}</span>
      <span className="tg-track">
        <span className="tg-knob" />
      </span>
    </button>
  );
}

export interface MenuItem {
  label: string;
  onSelect: () => void;
  danger?: boolean;
  disabled?: boolean;
}

/** Popover that opens from the element that was tapped and scales out from it. */
export function Menu({ anchor, items, onClose }: { anchor: DOMRect; items: MenuItem[]; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number; ox: number; oy: number } | null>(null);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const mw = el.offsetWidth;
    const mh = el.offsetHeight;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const cx = anchor.left + anchor.width / 2;
    const left = Math.min(Math.max(8, cx - mw / 2), vw - mw - 8);
    const below = anchor.bottom + 6 + mh <= vh - 8;
    const top = below ? anchor.bottom + 6 : Math.max(8, anchor.top - 6 - mh);
    setPos({ left, top, ox: cx - left, oy: below ? 0 : mh });
  }, [anchor]);

  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", esc);
    window.addEventListener("resize", onClose);
    return () => {
      window.removeEventListener("keydown", esc);
      window.removeEventListener("resize", onClose);
    };
  }, [onClose]);

  return (
    <>
      <div className="menu-scrim" onClick={onClose} />
      <div
        ref={ref}
        role="menu"
        className="menu"
        data-ready={!!pos}
        style={{ left: pos?.left ?? 0, top: pos?.top ?? 0, transformOrigin: pos ? `${pos.ox}px ${pos.oy}px` : "0 0" }}
      >
        {items.map((it) => (
          <button
            key={it.label}
            role="menuitem"
            type="button"
            disabled={it.disabled}
            data-danger={it.danger}
            onClick={() => {
              onClose();
              it.onSelect();
            }}
          >
            {it.label}
          </button>
        ))}
      </div>
    </>
  );
}
