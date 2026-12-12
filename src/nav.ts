import type { Key } from "./i18n";

export type NavItem = { path: string; label: Key; icon: string; admin?: boolean; shortcut: string };

export const navItems: NavItem[] = [
  { path: "/", label: "nav.overview", icon: "overview", shortcut: "o" },
  { path: "/apps", label: "nav.apps", icon: "apps", shortcut: "a" },
  { path: "/deployments", label: "nav.deployments", icon: "deploy", shortcut: "d" },
  { path: "/logs", label: "nav.logs", icon: "logs", shortcut: "l" },
  { path: "/environments", label: "nav.environments", icon: "env", shortcut: "e" },
  { path: "/metrics", label: "nav.metrics", icon: "metrics", shortcut: "m" },
  { path: "/alerts", label: "nav.alerts", icon: "alerts", shortcut: "n" },
  { path: "/audit", label: "nav.audit", icon: "audit", admin: true, shortcut: "u" },
  { path: "/server", label: "nav.server", icon: "server", admin: true, shortcut: "s" },
  { path: "/access", label: "nav.access", icon: "users", admin: true, shortcut: "x" },
];
