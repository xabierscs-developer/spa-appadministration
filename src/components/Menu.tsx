import { useEffect, useId, useRef, type KeyboardEvent, type ReactNode } from "react";

type MenuProps = {
  label: ReactNode;
  ariaLabel?: string;
  align?: "start" | "end";
  children: (close: () => void) => ReactNode;
  className?: string;
};

/** Menú con Popover API (light dismiss, Esc, top layer) y anchor positioning en CSS. */
export function Menu({ label, ariaLabel, align = "end", children, className }: MenuProps) {
  const id = useId();
  const popoverId = `menu-${id}`;
  const anchor = `--anchor-${id.replace(/[^a-zA-Z0-9]/g, "")}`;
  const popover = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const element = popover.current;
    if (!element) return;
    const onToggle = (event: Event) => {
      const open = (event as ToggleEvent).newState === "open";
      trigger.current?.setAttribute("aria-expanded", String(open));
      if (open) element.querySelector<HTMLElement>("[role^=menuitem]:not([aria-disabled=true])")?.focus();
    };
    element.addEventListener("toggle", onToggle);
    return () => element.removeEventListener("toggle", onToggle);
  }, []);

  const close = () => { try { popover.current?.hidePopover(); } catch { /* ya cerrado */ } };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const items = [...event.currentTarget.querySelectorAll<HTMLElement>("[role^=menuitem]:not([aria-disabled=true])")];
    const index = items.indexOf(document.activeElement as HTMLElement);
    const move = (next: number) => { event.preventDefault(); items[(next + items.length) % items.length]?.focus(); };
    if (event.key === "ArrowDown") move(index + 1);
    else if (event.key === "ArrowUp") move(index - 1);
    else if (event.key === "Home") move(0);
    else if (event.key === "End") move(items.length - 1);
    else if (event.key === "Tab") close();
  };

  return (
    <>
      <button
        ref={trigger}
        type="button"
        className={`btn menu-trigger ${className ?? ""}`}
        popovertarget={popoverId}
        aria-haspopup="menu"
        aria-expanded="false"
        aria-label={ariaLabel}
        style={{ "--anchor": anchor } as React.CSSProperties}
      >
        {label}
      </button>
      <div
        ref={popover}
        id={popoverId}
        popover="auto"
        role="menu"
        className="menu"
        data-align={align}
        aria-label={ariaLabel}
        style={{ "--anchor": anchor } as React.CSSProperties}
        onKeyDown={onKeyDown}
      >
        {children(close)}
      </div>
    </>
  );
}

export function MenuItem({ children, onSelect, checked, role = "menuitem", disabled }: {
  children: ReactNode; onSelect: () => void; checked?: boolean; role?: "menuitem" | "menuitemradio"; disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role={role}
      aria-checked={role === "menuitemradio" ? !!checked : undefined}
      aria-disabled={disabled || undefined}
      className="menu-item"
      onClick={() => { if (!disabled) onSelect(); }}
    >
      {children}
      {checked && <span aria-hidden="true" className="menu-check">✓</span>}
    </button>
  );
}
