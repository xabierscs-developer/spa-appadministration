import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useCatalog } from "../api/queries";
import { t } from "../i18n";
import { navItems } from "../nav";
import { roleAtLeast } from "../lib/permissions";
import { useAuth } from "../api/session";
import { Modal } from "./Dialog";
import { Icon } from "./Icon";
import type { ThemePref } from "../lib/theme";

type Command = { id: string; label: string; hint?: string; icon: string; run: () => void };

type Props = { open: boolean; onClose: () => void; onTheme: (pref: ThemePref) => void; onShortcuts: () => void };

export function CommandPalette({ open, onClose, onTheme, onShortcuts }: Props) {
  return (
    <Modal open={open} onClose={onClose} title={t("palette.title")} closedBy="any">
      <PaletteBody onClose={onClose} onTheme={onTheme} onShortcuts={onShortcuts} />
    </Modal>
  );
}

function PaletteBody({ onClose, onTheme, onShortcuts }: Omit<Props, "open">) {
  const navigate = useNavigate();
  const { user, logout } = useAuth();
  const catalog = useCatalog();
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const listId = useId();
  const list = useRef<HTMLUListElement>(null);

  const commands = useMemo<Command[]>(() => {
    const go = (path: string) => () => navigate(path, { viewTransition: true });
    const base: Command[] = navItems
      .filter(item => !item.admin || roleAtLeast(user?.role, "admin"))
      .map(item => ({ id: item.path, label: t(item.label), hint: t("palette.goto"), icon: item.icon, run: go(item.path) }));
    const apps: Command[] = (catalog.data?.pages.flatMap(page => page.items) ?? []).map(app => ({
      id: `app:${app.id}`, label: app.name, hint: `${t("palette.app")} · ${app.id}`, icon: "apps", run: go(`/apps/${app.id}`),
    }));
    const actions: Command[] = [
      { id: "theme:system", label: t("theme.system"), hint: t("palette.theme"), icon: "theme", run: () => onTheme("system") },
      { id: "theme:light", label: t("theme.light"), hint: t("palette.theme"), icon: "theme", run: () => onTheme("light") },
      { id: "theme:dark", label: t("theme.dark"), hint: t("palette.theme"), icon: "theme", run: () => onTheme("dark") },
      { id: "shortcuts", label: t("shortcuts.title"), icon: "menu", run: onShortcuts },
      { id: "logout", label: t("auth.logout"), icon: "user", run: () => void logout() },
    ];
    return [...base, ...apps, ...actions];
  }, [navigate, user?.role, catalog.data, onTheme, onShortcuts, logout]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return needle ? commands.filter(command => `${command.label} ${command.hint ?? ""}`.toLowerCase().includes(needle)) : commands;
  }, [commands, query]);

  useEffect(() => setActive(0), [query]);
  useEffect(() => { list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" }); }, [active]);

  const run = (command: Command | undefined) => { if (!command) return; onClose(); setTimeout(command.run, 0); };

  return (
    <div className="palette">
      <div className="palette-input">
        <Icon name="search" />
        <input
          type="search"
          role="combobox"
          aria-expanded="true"
          aria-controls={listId}
          aria-activedescendant={filtered[active] ? `${listId}-${active}` : undefined}
          aria-label={t("palette.placeholder")}
          placeholder={t("palette.placeholder")}
          autoFocus
          autoComplete="off"
          value={query}
          onChange={event => setQuery(event.target.value)}
          onKeyDown={event => {
            if (event.key === "ArrowDown") { event.preventDefault(); setActive(index => Math.min(filtered.length - 1, index + 1)); }
            else if (event.key === "ArrowUp") { event.preventDefault(); setActive(index => Math.max(0, index - 1)); }
            else if (event.key === "Enter") { event.preventDefault(); run(filtered[active]); }
          }}
        />
      </div>
      <ul id={listId} ref={list} role="listbox" aria-label={t("palette.results")} className="palette-list">
        {filtered.map((command, index) => (
          <li key={command.id} id={`${listId}-${index}`} role="option" aria-selected={index === active} onPointerMove={() => setActive(index)} onClick={() => run(command)}>
            <Icon name={command.icon} />
            <span>{command.label}</span>
            {command.hint && <small>{command.hint}</small>}
          </li>
        ))}
        {filtered.length === 0 && <li className="palette-empty" role="presentation">{t("palette.none")}</li>}
      </ul>
      <p className="palette-foot"><kbd>↑</kbd><kbd>↓</kbd> {t("palette.navigate")} · <kbd>Enter</kbd> {t("palette.select")} · <kbd>Esc</kbd> {t("palette.close")}</p>
    </div>
  );
}
