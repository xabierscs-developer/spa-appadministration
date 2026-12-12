import { useDeferredValue, useState } from "react";
import { Link } from "react-router-dom";
import { useCatalog } from "../api/queries";
import type { CatalogApplication, CatalogDeployment, Environment } from "../generated/app-hub";
import { t } from "../i18n";
import { Badge, EmptyState, ErrorState, PageHeader, Skeleton, StateBadge, toneOf } from "../components/ui";
import { formatRelative, shortDigest } from "../lib/format";

export function DeploymentCell({ deployment }: { deployment?: CatalogDeployment }) {
  if (!deployment) return <span className="muted">{t("apps.notDeployed")}</span>;
  return (
    <div className="dep-cell">
      <div className="dep-cell-row">
        <StateBadge state={deployment.state} />
        <Badge tone={toneOf(deployment.health)} title={t("apps.health")}>{t(`health.${deployment.health}`)}</Badge>
        {deployment.activeOperationId && <Badge tone="info">{t("apps.operating")}</Badge>}
      </div>
      <span className="muted mono">{deployment.version ?? shortDigest(deployment.imageDigest)}</span>
      {deployment.deployedAt && <time className="muted" dateTime={deployment.deployedAt}>{formatRelative(deployment.deployedAt)}</time>}
    </div>
  );
}

const find = (app: CatalogApplication, environment: Environment) => app.deployments.find(deployment => deployment.environment === environment);

export default function Apps() {
  const [text, setText] = useState("");
  const [environment, setEnvironment] = useState<Environment | "">("");
  const q = useDeferredValue(text.trim());
  const catalog = useCatalog(q, environment);
  const apps = catalog.data?.pages.flatMap(page => page.items) ?? [];

  return (
    <>
      <PageHeader title={t("nav.apps")} subtitle={t("apps.subtitle")} />
      <form className="toolbar" role="search" onSubmit={event => event.preventDefault()}>
        <div className="field inline">
          <label htmlFor="apps-q">{t("apps.search")}</label>
          <input id="apps-q" type="search" value={text} onChange={event => setText(event.target.value)} placeholder={t("apps.searchPlaceholder")} maxLength={100} />
        </div>
        <div className="field inline">
          <label htmlFor="apps-env">{t("apps.environment")}</label>
          <select id="apps-env" value={environment} onChange={event => setEnvironment(event.target.value as Environment | "")}>
            <option value="">{t("common.all")}</option>
            <option value="pro">PRO</option>
            <option value="pre">PRE</option>
          </select>
        </div>
      </form>

      {catalog.isPending && <div className="card stack"><Skeleton height="2.4rem" /><Skeleton height="2.4rem" /><Skeleton height="2.4rem" /></div>}
      {catalog.isError && <ErrorState error={catalog.error} onRetry={() => void catalog.refetch()} />}
      {catalog.isSuccess && apps.length === 0 && <EmptyState title={q || environment ? t("apps.noMatches") : t("apps.empty")} hint={q || environment ? t("apps.noMatchesHint") : undefined} />}
      {apps.length > 0 && (
        <div className="card table-card">
          <table className="data responsive">
            <caption className="sr-only">{t("nav.apps")}</caption>
            <thead>
              <tr><th scope="col">{t("apps.app")}</th><th scope="col">PRO</th><th scope="col">PRE</th><th scope="col">{t("apps.dependsOn")}</th></tr>
            </thead>
            <tbody>
              {apps.map(app => (
                <tr key={app.id}>
                  <th scope="row" data-label={t("apps.app")}>
                    <Link to={`/apps/${app.id}`} viewTransition><strong>{app.name}</strong></Link>
                    <span className="muted mono block">{app.id}</span>
                  </th>
                  <td data-label="PRO"><DeploymentCell deployment={find(app, "pro")} /></td>
                  <td data-label="PRE"><DeploymentCell deployment={find(app, "pre")} /></td>
                  <td data-label={t("apps.dependsOn")}>{app.dependsOn.length ? app.dependsOn.map(dep => `${dep.app}:${dep.environment.toUpperCase()}`).join(", ") : <span className="muted">—</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {catalog.hasNextPage && (
            <div className="table-foot"><button type="button" className="btn" onClick={() => void catalog.fetchNextPage()} disabled={catalog.isFetchingNextPage}>{catalog.isFetchingNextPage ? t("common.loading") : t("common.loadMore")}</button></div>
          )}
        </div>
      )}
    </>
  );
}
