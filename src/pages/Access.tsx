import { useState, type FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { tokens as tokenApi, users as userApi } from "../api/commands";
import { useLive } from "../api/live";
import { keys, useCiTokens, useUsers } from "../api/queries";
import type { CiScope, CiTokenCreated, Role, User } from "../generated/app-hub";
import { t } from "../i18n";
import { CopyButton } from "../components/CopyButton";
import { ConfirmDialog, Modal } from "../components/Dialog";
import { ActionButton, Badge, Card, EmptyState, ErrorState, PageHeader, Skeleton, errorMessage } from "../components/ui";
import { formatDateTime, formatRelative } from "../lib/format";

const ROLES: Role[] = ["viewer", "operator", "deployer", "admin"];

function UserForm({ user, onClose }: { user?: User; onClose: () => void }) {
  const client = useQueryClient();
  const live = useLive();
  const [username, setUsername] = useState(user?.username ?? "");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<Role>(user?.role ?? "viewer");
  const [pre, setPre] = useState<Role>(user?.permissions.pre ?? "viewer");
  const [pro, setPro] = useState<Role>(user?.permissions.pro ?? "viewer");
  const [active, setActive] = useState(user?.active ?? true);

  const mutation = useMutation({
    mutationFn: () => user
      ? userApi.update(user.id, { role, permissions: { pre, pro }, active, password: password || undefined })
      : userApi.create({ username, password, role, permissions: { pre, pro } }),
    onSuccess: () => { void client.invalidateQueries({ queryKey: keys.users }); live.notify("ok", t(user ? "users.updated" : "users.created")); onClose(); },
  });
  const submit = (event: FormEvent) => { event.preventDefault(); mutation.mutate(); };
  const roleSelect = (id: string, label: string, value: Role, set: (role: Role) => void) => (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <select id={id} value={value} onChange={event => set(event.target.value as Role)}>{ROLES.map(item => <option key={item} value={item}>{t(`role.${item}`)}</option>)}</select>
    </div>
  );

  return (
    <form className="stack" onSubmit={submit}>
      {!user && (
        <div className="field">
          <label htmlFor="u-name">{t("users.username")}</label>
          <input id="u-name" required pattern="[a-z0-9._\-]{3,40}" title={t("users.usernameHelp")} value={username} onChange={event => setUsername(event.target.value)} autoComplete="off" autoFocus />
          <small className="help">{t("users.usernameHelp")}</small>
        </div>
      )}
      <div className="field">
        <label htmlFor="u-pass">{user ? t("users.newPassword") : t("users.password")}</label>
        <input id="u-pass" type="password" minLength={12} required={!user} value={password} onChange={event => setPassword(event.target.value)} autoComplete="new-password" />
        <small className="help">{t("users.passwordHelp")}</small>
      </div>
      {roleSelect("u-role", t("users.role"), role, setRole)}
      <div className="field-row">{roleSelect("u-pre", `${t("users.permissions")} PRE`, pre, setPre)}{roleSelect("u-pro", `${t("users.permissions")} PRO`, pro, setPro)}</div>
      {user && <label className="check"><input type="checkbox" checked={active} onChange={event => setActive(event.target.checked)} /> {t("users.active")}</label>}
      {mutation.isError && <p className="form-error" role="alert">{errorMessage(mutation.error)}</p>}
      <div className="modal-actions">
        <button type="button" className="btn" onClick={onClose}>{t("common.cancel")}</button>
        <ActionButton type="submit" variant="primary" busy={mutation.isPending}>{t("common.save")}</ActionButton>
      </div>
    </form>
  );
}

function UsersPanel() {
  const users = useUsers();
  const [editing, setEditing] = useState<User | "new" | undefined>();
  const items = users.data?.pages.flatMap(page => page.items) ?? [];
  return (
    <Card title={t("users.title")} actions={<ActionButton variant="primary" onClick={() => setEditing("new")}>{t("users.add")}</ActionButton>}>
      {users.isPending && <Skeleton height="5rem" />}
      {users.isError && <ErrorState error={users.error} onRetry={() => void users.refetch()} />}
      {users.isSuccess && items.length === 0 && <EmptyState title={t("users.empty")} />}
      {items.length > 0 && (
        <div className="table-scroll">
          <table className="data responsive">
            <caption className="sr-only">{t("users.title")}</caption>
            <thead><tr><th scope="col">{t("users.username")}</th><th scope="col">{t("users.role")}</th><th scope="col">PRE / PRO</th><th scope="col">{t("users.lastLogin")}</th><th scope="col"><span className="sr-only">{t("apps.actions")}</span></th></tr></thead>
            <tbody>
              {items.map(user => (
                <tr key={user.id}>
                  <th scope="row" data-label={t("users.username")}>{user.username}{!user.active && <Badge tone="warn" dot={false}>{t("users.inactive")}</Badge>}</th>
                  <td data-label={t("users.role")}>{t(`role.${user.role}`)}</td>
                  <td data-label="PRE / PRO">{t(`role.${user.permissions.pre}`)} / {t(`role.${user.permissions.pro}`)}</td>
                  <td data-label={t("users.lastLogin")}>{user.lastLoginAt ? formatRelative(user.lastLoginAt) : "—"}</td>
                  <td className="row-actions"><button type="button" className="btn small" onClick={() => setEditing(user)}>{t("common.edit")}</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Modal open={editing !== undefined} onClose={() => setEditing(undefined)} title={editing === "new" ? t("users.add") : t("users.edit")}>
        {editing !== undefined && <UserForm user={editing === "new" ? undefined : editing} onClose={() => setEditing(undefined)} />}
      </Modal>
    </Card>
  );
}

const toLocalInput = (date: Date) => new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);

function TokenForm({ onCreated, onClose }: { onCreated: (token: CiTokenCreated) => void; onClose: () => void }) {
  const client = useQueryClient();
  const [name, setName] = useState("");
  const [scopes, setScopes] = useState<CiScope[]>(["release:pre"]);
  const [expires, setExpires] = useState(() => toLocalInput(new Date(Date.now() + 90 * 86_400_000)));
  const [deployments, setDeployments] = useState("");
  const max = toLocalInput(new Date(Date.now() + 365 * 86_400_000));
  const mutation = useMutation({
    mutationFn: () => tokenApi.create({
      name, scopes, expiresAt: new Date(expires).toISOString(),
      deploymentIds: deployments.split(/[\s,]+/).filter(Boolean).length ? deployments.split(/[\s,]+/).filter(Boolean) : undefined,
    }),
    onSuccess: token => { void client.invalidateQueries({ queryKey: keys.tokens }); onCreated(token); },
  });
  const toggle = (scope: CiScope) => setScopes(current => (current.includes(scope) ? current.filter(item => item !== scope) : [...current, scope]));
  const submit = (event: FormEvent) => { event.preventDefault(); if (scopes.length) mutation.mutate(); };
  return (
    <form className="stack" onSubmit={submit}>
      <div className="field"><label htmlFor="t-name">{t("tokens.name")}</label><input id="t-name" required maxLength={80} value={name} onChange={event => setName(event.target.value)} autoFocus /></div>
      <fieldset className="field">
        <legend>{t("tokens.scopes")}</legend>
        {(["release:pre", "release:pro"] as CiScope[]).map(scope => (
          <label key={scope} className="check"><input type="checkbox" checked={scopes.includes(scope)} onChange={() => toggle(scope)} /> <span className="mono">{scope}</span></label>
        ))}
        {scopes.length === 0 && <small className="form-error">{t("tokens.scopeRequired")}</small>}
      </fieldset>
      <div className="field"><label htmlFor="t-exp">{t("tokens.expires")}</label><input id="t-exp" type="datetime-local" required value={expires} max={max} min={toLocalInput(new Date())} onChange={event => setExpires(event.target.value)} /><small className="help">{t("tokens.expiresHelp")}</small></div>
      <div className="field"><label htmlFor="t-dep">{t("tokens.deployments")}</label><textarea id="t-dep" className="autosize" value={deployments} placeholder="libreria:pre, app-b:pro" onChange={event => setDeployments(event.target.value)} /><small className="help">{t("tokens.deploymentsHelp")}</small></div>
      {mutation.isError && <p className="form-error" role="alert">{errorMessage(mutation.error)}</p>}
      <div className="modal-actions">
        <button type="button" className="btn" onClick={onClose}>{t("common.cancel")}</button>
        <ActionButton type="submit" variant="primary" busy={mutation.isPending}>{t("tokens.create")}</ActionButton>
      </div>
    </form>
  );
}

function TokensPanel() {
  const tokens = useCiTokens();
  const client = useQueryClient();
  const live = useLive();
  const [creating, setCreating] = useState(false);
  const [created, setCreated] = useState<CiTokenCreated | undefined>();
  const [revoking, setRevoking] = useState<{ id: string; name: string } | undefined>();
  const revoke = useMutation({
    mutationFn: (id: string) => tokenApi.revoke(id),
    onSuccess: () => { setRevoking(undefined); void client.invalidateQueries({ queryKey: keys.tokens }); live.notify("ok", t("tokens.revoked")); },
  });
  return (
    <Card title={t("tokens.title")} actions={<ActionButton variant="primary" onClick={() => setCreating(true)}>{t("tokens.add")}</ActionButton>}>
      {tokens.isPending && <Skeleton height="5rem" />}
      {tokens.isError && <ErrorState error={tokens.error} onRetry={() => void tokens.refetch()} />}
      {tokens.isSuccess && tokens.data.length === 0 && <EmptyState title={t("tokens.empty")} hint={t("tokens.emptyHint")} />}
      {tokens.isSuccess && tokens.data.length > 0 && (
        <div className="table-scroll">
          <table className="data responsive">
            <caption className="sr-only">{t("tokens.title")}</caption>
            <thead><tr><th scope="col">{t("tokens.name")}</th><th scope="col">{t("tokens.scopes")}</th><th scope="col">{t("tokens.expires")}</th><th scope="col">{t("tokens.lastUsed")}</th><th scope="col"><span className="sr-only">{t("apps.actions")}</span></th></tr></thead>
            <tbody>
              {tokens.data.map(token => (
                <tr key={token.id}>
                  <th scope="row" data-label={t("tokens.name")}>{token.name}{token.prefix && <span className="muted mono block">{token.prefix}…</span>}{token.revoked && <Badge tone="bad" dot={false}>{t("tokens.revokedBadge")}</Badge>}</th>
                  <td data-label={t("tokens.scopes")} className="mono">{token.scopes.join(", ")}{token.deploymentIds?.length ? <span className="muted block">{token.deploymentIds.join(", ")}</span> : null}</td>
                  <td data-label={t("tokens.expires")}>{token.expiresAt ? formatDateTime(token.expiresAt) : "—"}</td>
                  <td data-label={t("tokens.lastUsed")}>{token.lastUsedAt ? formatRelative(token.lastUsedAt) : t("tokens.never")}</td>
                  <td className="row-actions">{!token.revoked && <button type="button" className="btn small" data-variant="danger" onClick={() => setRevoking({ id: token.id, name: token.name })}>{t("tokens.revoke")}</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Modal open={creating} onClose={() => setCreating(false)} title={t("tokens.add")}>
        <TokenForm onClose={() => setCreating(false)} onCreated={token => { setCreating(false); setCreated(token); }} />
      </Modal>
      <Modal open={!!created} onClose={() => setCreated(undefined)} title={t("tokens.secretTitle")} closedBy="none">
        <p className="callout" data-tone="warn" role="note">{t("tokens.secretWarning")}</p>
        <div className="secret">
          <output className="mono" aria-label={t("tokens.secret")}>{created?.secret}</output>
          {created && <CopyButton value={created.secret} />}
        </div>
        <div className="modal-actions"><button type="button" className="btn" data-variant="primary" autoFocus onClick={() => setCreated(undefined)}>{t("tokens.secretDone")}</button></div>
      </Modal>
      <ConfirmDialog open={!!revoking} title={t("tokens.revokeTitle", { name: revoking?.name ?? "" })} description={t("tokens.revokeBody")} confirmLabel={t("tokens.revoke")} tone="danger" busy={revoke.isPending} error={revoke.isError ? errorMessage(revoke.error) : ""}
        onCancel={() => { setRevoking(undefined); revoke.reset(); }} onConfirm={() => revoking && revoke.mutate(revoking.id)} />
    </Card>
  );
}

export default function Access() {
  return (
    <>
      <PageHeader title={t("nav.access")} subtitle={t("access.subtitle")} />
      <UsersPanel />
      <TokensPanel />
    </>
  );
}
