import { Navigate, Outlet, createBrowserRouter, type RouteObject } from "react-router-dom";
import { LiveProvider } from "./api/live";
import { SessionProvider, useAuth } from "./api/session";
import { Shell } from "./components/Shell";
import { EmptyState, ErrorState, SkeletonBlock } from "./components/ui";
import { LoginPage } from "./pages/Login";
import { t } from "./i18n";
import { roleAtLeast } from "./lib/permissions";

function Gate() {
  const { status, error } = useAuth();
  if (status === "loading") return <main className="splash" id="main"><SkeletonBlock rows={4} label={t("common.loading")} /></main>;
  if (status === "error") return <main className="splash" id="main"><ErrorState error={error} onRetry={() => location.reload()} /></main>;
  if (status === "anonymous") return <LoginPage />;
  return (
    <LiveProvider>
      <Shell />
    </LiveProvider>
  );
}

function Root() {
  return (
    <SessionProvider>
      <Gate />
    </SessionProvider>
  );
}

function AdminOnly() {
  const { user } = useAuth();
  if (!roleAtLeast(user?.role, "admin")) return <EmptyState icon="🔒" title={t("perm.adminOnly")} hint={t("perm.adminOnlyHint")} />;
  return <Outlet />;
}

const page = (load: () => Promise<{ default: React.ComponentType }>) => ({ lazy: async () => ({ Component: (await load()).default }) });

export const routes: RouteObject[] = [
  {
    path: "/",
    element: <Root />,
    children: [
      {
        element: <ShellOutlet />,
        children: [
          { index: true, ...page(() => import("./pages/Overview")) },
          { path: "apps", ...page(() => import("./pages/Apps")) },
          { path: "apps/:app", ...page(() => import("./pages/AppDetail")) },
          { path: "deployments", ...page(() => import("./pages/Deployments")) },
          { path: "logs", ...page(() => import("./pages/Logs")) },
          { path: "environments", ...page(() => import("./pages/Environments")) },
          { path: "metrics", ...page(() => import("./pages/Metrics")) },
          { path: "alerts", ...page(() => import("./pages/Alerts")) },
          {
            element: <AdminOnly />,
            children: [
              { path: "audit", ...page(() => import("./pages/Audit")) },
              { path: "server", ...page(() => import("./pages/Server")) },
              { path: "access", ...page(() => import("./pages/Access")) },
            ],
          },
          { path: "*", element: <Navigate to="/" replace /> },
        ],
      },
    ],
  },
];

// El shell se renderiza dentro de Gate; aquí solo se propaga el <Outlet/> de las rutas hijas.
function ShellOutlet() {
  return <Outlet />;
}

export const createRouter = () => createBrowserRouter(routes);
