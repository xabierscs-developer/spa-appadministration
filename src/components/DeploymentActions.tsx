import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { CatalogDeployment, Operation } from "../generated/app-hub";
import { useLive } from "../api/live";
import { runDeploymentAction } from "../api/commands";
import { useAuth } from "../api/session";
import { useDependencies } from "../api/queries";
import { t } from "../i18n";
import { gate, requiredRoleForAction, type DeploymentAction } from "../lib/permissions";
import { splitDeploymentId } from "../lib/format";
import { ConfirmDialog } from "./Dialog";
import { ActionButton, errorMessage } from "./ui";

const ACTIONS: DeploymentAction[] = ["start", "stop", "restart", "pause", "unpause", "shutdown"];
const DESTRUCTIVE = new Set<DeploymentAction>(["stop", "shutdown", "pause"]);

function reasonFor(action: DeploymentAction, deployment: CatalogDeployment, role: ReturnType<typeof gate>): string | undefined {
  if (!role.allowed) return t("perm.required", { role: t(`role.${role.required}`), env: deployment.environment.toUpperCase(), actual: role.actual ? t(`role.${role.actual}`) : "—" });
  if (deployment.activeOperationId) return t("action.busy");
  const caps = deployment.capabilities;
  if (action === "pause" || action === "unpause") {
    if (caps && !caps.pause) return t("action.noPause");
    if (action === "pause" && deployment.state === "stopped") return t("action.notRunning");
    return undefined;
  }
  if (action === "shutdown") return caps && !caps.stop ? t("action.noCapability", { action: t("action.shutdown") }) : undefined;
  if (caps && !caps[action as "start" | "stop" | "restart"]) return t("action.noCapability", { action: t(`action.${action}`) });
  if (action === "restart" && deployment.state === "stopped") return t("action.notRunning");
  if (action === "start" && deployment.state === "running") return t("action.alreadyRunning");
  return undefined;
}

export function DeploymentActions({ appName, deployment }: { appName: string; deployment: CatalogDeployment }) {
  const { user } = useAuth();
  const live = useLive();
  const client = useQueryClient();
  const { app, environment } = splitDeploymentId(deployment.id);
  const [pending, setPending] = useState<DeploymentAction | undefined>();
  const [error, setError] = useState("");
  const dependencies = useDependencies(app, environment);

  const mutation = useMutation({
    mutationFn: (action: DeploymentAction) => runDeploymentAction(app, environment, action),
    onSuccess: (operation: Operation, action) => {
      live.track({ id: operation.id, kind: "deployment", appId: operation.appId, environment: operation.environment, status: operation.status, label: `${t(`action.${action}`)} · ${appName} ${environment.toUpperCase()}` });
      void client.invalidateQueries({ queryKey: ["catalog"] });
      setPending(undefined);
      setError("");
    },
    onError: failure => { setError(errorMessage(failure)); },
  });

  const run = (action: DeploymentAction) => {
    setError("");
    if (environment === "pro") setPending(action);
    else mutation.mutate(action);
  };

  const dependents = (dependencies.data?.dependents ?? []).map(ref => `${ref.app}:${ref.environment.toUpperCase()}`);
  const warnDependents = pending && (pending === "stop" || pending === "shutdown") && dependents.length > 0;

  return (
    <div className="actions" role="group" aria-label={t("action.group", { env: environment.toUpperCase() })}>
      {ACTIONS.filter(action => !(action === "pause" && deployment.state === "paused") && !(action === "unpause" && deployment.state !== "paused")).map(action => {
        const required = requiredRoleForAction(action, environment);
        return (
          <ActionButton
            key={action}
            variant={DESTRUCTIVE.has(action) ? "danger" : "default"}
            disabledReason={reasonFor(action, deployment, gate(user, required, environment))}
            busy={mutation.isPending && mutation.variables === action && !pending}
            onClick={() => run(action)}
          >
            {t(`action.${action}`)}
          </ActionButton>
        );
      })}
      {error && !pending && <p className="form-error" role="alert">{error}</p>}
      <ConfirmDialog
        open={!!pending}
        title={pending ? t("action.confirmTitle", { action: t(`action.${pending}`), app: appName, env: environment.toUpperCase() }) : ""}
        description={pending ? t(`action.${pending}Help`) : undefined}
        confirmLabel={t("action.confirm")}
        tone={pending && DESTRUCTIVE.has(pending) ? "danger" : "default"}
        busy={mutation.isPending}
        error={pending ? error : ""}
        onCancel={() => { setPending(undefined); setError(""); }}
        onConfirm={() => pending && mutation.mutate(pending)}
      >
        {warnDependents && <p className="callout" data-tone="warn" role="note">{t("action.dependentsWarning", { list: dependents.join(", ") })}</p>}
      </ConfirmDialog>
    </div>
  );
}
