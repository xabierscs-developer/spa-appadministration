import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { User } from "../generated/app-hub";
import { api, getCsrfToken, isApiError, onUnauthorized, setCsrfToken } from "./http";
import { keys, useMe, useSession } from "./queries";

type SessionState = {
  status: "loading" | "anonymous" | "authenticated" | "error";
  user?: User;
  csrfToken: string;
  expired: boolean;
  error?: Error;
  login: (username: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
};

const SessionContext = createContext<SessionState | undefined>(undefined);

export const useAuth = () => {
  const value = useContext(SessionContext);
  if (!value) throw new Error("SessionProvider ausente");
  return value;
};

export function SessionProvider({ children }: { children: ReactNode }) {
  const client = useQueryClient();
  const session = useSession();
  const me = useMe(session.isSuccess);
  const [expired, setExpired] = useState(false);

  if (session.data) setCsrfToken(session.data.csrfToken);

  useEffect(() => onUnauthorized(() => setExpired(true)), []);

  const login = useCallback(async (username: string, password: string) => {
    const result = await api.loginAdministrator({ loginAdministratorRequest: { username: username.trim() || undefined, password } });
    setCsrfToken(result.csrfToken);
    client.setQueryData(keys.session, result);
    setExpired(false);
    await client.invalidateQueries();
  }, [client]);

  const logout = useCallback(async () => {
    try { await api.logoutAdministrator({ xCSRFToken: getCsrfToken() }); } catch { /* la sesión puede haber caducado ya */ }
    setCsrfToken("");
    client.removeQueries({ predicate: query => query.queryKey[0] !== keys.session[0] });
    setExpired(false);
    await client.resetQueries({ queryKey: keys.session });
  }, [client]);

  const value = useMemo<SessionState>(() => {
    let status: SessionState["status"] = "loading";
    if (session.isSuccess) status = "authenticated";
    else if (session.isError) status = isApiError(session.error) && session.error.status === 401 ? "anonymous" : "error";
    const fallback: User | undefined = session.data && me.isError
      ? { id: "", username: session.data.user, role: "viewer", permissions: { pre: "viewer", pro: "viewer" }, active: true }
      : undefined;
    return {
      status: status === "authenticated" && !me.data && !fallback ? "loading" : status,
      user: me.data ?? fallback,
      csrfToken: session.data?.csrfToken ?? "",
      expired: expired && status === "authenticated",
      error: session.error ?? undefined,
      login,
      logout,
    };
  }, [session.isSuccess, session.isError, session.error, session.data, me.data, me.isError, expired, login, logout]);

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}
