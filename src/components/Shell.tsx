import { useCallback, useEffect, useRef, useState } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../api/session";
import { useLive } from "../api/live";
import { t } from "../i18n";
import { navItems } from "../nav";
import { roleAtLeast } from "../lib/permissions";
import { useTheme, type ThemePref } from "../lib/theme";
import { CommandPalette } from "./CommandPalette";
import { Modal } from "./Dialog";
import { Icon } from "./Icon";
import { Menu, MenuItem } from "./Menu";
import { Badge, type Tone } from "./ui";
import { LoginForm } from "../pages/Login";

const streamTone: Record<string, Tone> = { live: "ok", connecting: "info", polling: "warn", offline: "bad" };

const shortcutRows: [string, string][] = [
  ["Ctrl + K", "shortcuts.palette"],
  ["?", "shortcuts.help"],
  ...navItems.map(item => [`g ${item.shortcut}`, item.label] as [string, string]),
];

export function Shell() {
  const { user, logout, expired } = useAuth();
  const live = useLive();
  const [theme, setTheme] = useTheme();
  const location = useLocation();
  const navigate = useNavigate();
  const [navOpen, setNavOpen] = useState(false);
  const [palette, setPalette] = useState(false);
  const [shortcuts, setShortcuts] = useState(false);
  const main = useRef<HTMLElement>(null);
  const navRef = useRef<HTMLElement>(null);
  const isAdmin = roleAtLeast(user?.role, "admin");

  // Solo se mueve el foco al cambiar de ruta (no en la carga inicial ni en el doble montaje de StrictMode).
  const lastPath = useRef(location.pathname);
  useEffect(() => {
    setNavOpen(false);
    const skipFocus = lastPath.current === location.pathname;
    lastPath.current = location.pathname;
    const frame = requestAnimationFrame(() => {
      const heading = document.querySelector("main h1")?.textContent;
      document.title = heading ? `${heading} · ${t("app.name")}` : t("app.name");
      if (!skipFocus) main.current?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [location.pathname]);

  useEffect(() => {
    if (navOpen) navRef.current?.querySelector<HTMLElement>("a")?.focus();
  }, [navOpen]);

  const tray = useRef<HTMLElement>(null);
  useEffect(() => {
    const element = tray.current;
    if (!element) return;
    const root = document.documentElement;
    const observer = new ResizeObserver(() => root.style.setProperty("--tray-size", element.offsetHeight ? `${element.offsetHeight}px` : "0px"));
    observer.observe(element);
    return () => { observer.disconnect(); root.style.removeProperty("--tray-size"); };
  }, []);

  const pendingG = useRef(0);
  const onKey = useCallback((event: KeyboardEvent) => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
      event.preventDefault();
      setPalette(open => !open);
      return;
    }
    if (event.key === "Escape") { setNavOpen(false); return; }
    const target = event.target as HTMLElement | null;
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))) return;
    if (document.querySelector("dialog[open]")) return;
    if (event.key === "?") { setShortcuts(true); return; }
    if (event.key === "g") { pendingG.current = Date.now(); return; }
    if (Date.now() - pendingG.current < 1200) {
      const item = navItems.find(entry => entry.shortcut === event.key && (!entry.admin || isAdmin));
      pendingG.current = 0;
      if (item) navigate(item.path, { viewTransition: true });
    }
  }, [navigate, isAdmin]);

  useEffect(() => {
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onKey]);

  const themeLabel: Record<ThemePref, string> = { system: t("theme.system"), light: t("theme.light"), dark: t("theme.dark") };
  const active = live.operations.filter(op => op.status === "queued" || op.status === "running").length;

  return (
    <div className="app" data-nav-open={navOpen || undefined}>
      <a className="skip-link" href="#main" onClick={event => { event.preventDefault(); main.current?.focus(); }}>{t("a11y.skip")}</a>

      <nav ref={navRef} className="sidenav" aria-label={t("nav.label")}>
        <div className="brand">
          <span className="brand-mark" aria-hidden="true" />
          <span className="brand-name">{t("app.name")}</span>
          <button type="button" className="btn icon-only nav-close" aria-label={t("nav.close")} onClick={() => setNavOpen(false)}><Icon name="close" /></button>
        </div>
        <ul>
          {navItems.filter(item => !item.admin || isAdmin).map(item => (
            <li key={item.path}>
              <NavLink to={item.path} end={item.path === "/"} viewTransition>
                <Icon name={item.icon} />
                <span>{t(item.label)}</span>
                <kbd className="nav-key" aria-hidden="true">g {item.shortcut}</kbd>
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>
      <button type="button" className="nav-scrim" tabIndex={-1} aria-label={t("nav.close")} onClick={() => setNavOpen(false)} />

      <div className="app-main">
        <header className="topbar">
          <button type="button" className="btn icon-only nav-toggle" aria-label={t("nav.open")} aria-expanded={navOpen} onClick={() => setNavOpen(true)}><Icon name="menu" /></button>
          <button type="button" className="btn search-button" onClick={() => setPalette(true)} aria-keyshortcuts="Control+K">
            <Icon name="search" />
            <span className="search-text">{t("palette.open")}</span>
            <kbd aria-hidden="true">Ctrl K</kbd>
          </button>
          <div className="topbar-spacer" />
          <Badge tone={streamTone[live.status]}>{t(`stream.${live.status}`)}</Badge>
          <Menu ariaLabel={`${t("theme.label")}: ${themeLabel[theme]}`} label={<><Icon name="theme" /><span className="btn-text">{themeLabel[theme]}</span></>}>
            {close => (["system", "light", "dark"] as ThemePref[]).map(option => (
              <MenuItem key={option} role="menuitemradio" checked={theme === option} onSelect={() => { setTheme(option); close(); }}>{themeLabel[option]}</MenuItem>
            ))}
          </Menu>
          <Menu ariaLabel={`${t("auth.account")}: ${user?.username ?? ""}`} label={<><Icon name="user" /><span className="btn-text">{user?.username}</span></>}>
            {close => (
              <>
                <p className="menu-info" role="presentation">{user?.username} · <b>{user ? t(`role.${user.role}`) : ""}</b></p>
                <MenuItem onSelect={() => { close(); void logout(); }}>{t("auth.logout")}</MenuItem>
              </>
            )}
          </Menu>
        </header>

        <main id="main" ref={main} tabIndex={-1} inert={navOpen ? "" : undefined}>
          <Outlet />
        </main>
      </div>

      <aside ref={tray} className="tray" aria-label={t("ops.title")} data-empty={live.operations.length === 0 || undefined}>
        {live.operations.length > 0 && (
          <>
            <h2>{t("ops.title")} {active > 0 && <Badge tone="info">{active}</Badge>}</h2>
            <ul>
              {live.operations.map(op => (
                <li key={op.id} data-status={op.status}>
                  <span className="tray-label">{op.label}</span>
                  <Badge tone={op.status === "failed" ? "bad" : op.status === "succeeded" ? "ok" : "info"}>{t(`state.${op.status}`)}</Badge>
                  {(op.status === "succeeded" || op.status === "failed") && (
                    <button type="button" className="btn icon-only ghost" aria-label={t("common.dismiss")} onClick={() => live.dismissOperation(op.id)}><Icon name="close" size={14} /></button>
                  )}
                  {op.detail && op.status === "failed" && <p className="tray-detail">{op.detail}</p>}
                </li>
              ))}
            </ul>
          </>
        )}
      </aside>

      <div className="toasts" aria-live="off">
        {live.toasts.map(toast => (
          <div key={toast.id} className="toast" data-tone={toast.tone}>
            <span>{toast.message}</span>
            <button type="button" className="btn icon-only ghost" aria-label={t("common.dismiss")} onClick={() => live.dismissToast(toast.id)}><Icon name="close" size={14} /></button>
          </div>
        ))}
      </div>
      <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">{live.announcement}</div>

      <CommandPalette open={palette} onClose={() => setPalette(false)} onTheme={setTheme} onShortcuts={() => setShortcuts(true)} />
      <Modal open={shortcuts} onClose={() => setShortcuts(false)} title={t("shortcuts.title")} closedBy="any">
        <dl className="shortcuts">
          {shortcutRows.map(([keys, label]) => (<div key={keys}><dt><kbd>{keys}</kbd></dt><dd>{t(label as never)}</dd></div>))}
        </dl>
        <div className="modal-actions"><button type="button" className="btn" autoFocus onClick={() => setShortcuts(false)}>{t("common.close")}</button></div>
      </Modal>
      <Modal open={expired} onClose={() => undefined} title={t("auth.expiredTitle")} closedBy="none">
        <p className="modal-text">{t("auth.expiredHint")}</p>
        <LoginForm compact defaultUsername={user?.username} />
      </Modal>
    </div>
  );
}
