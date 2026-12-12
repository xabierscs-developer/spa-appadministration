import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './api.js';

const states = { running: 'En marcha', stopped: 'Detenido', degraded: 'Servicio parcial', unknown: 'Sin conexión',
  starting: 'Arrancando', unhealthy: 'Con errores', queued: 'En cola', succeeded: 'Completada', failed: 'Fallida' };
const actions = { start: 'Arrancar', stop: 'Parar', restart: 'Reiniciar', shutdown: 'Apagar' };
const descriptions = { start: 'Se arrancarán la aplicación y MySQL.', stop: 'Se detendrá la aplicación y MySQL seguirá activo.',
  restart: 'Se reiniciará la aplicación.', shutdown: 'Se detendrán la aplicación y MySQL. Los datos se conservarán.' };
const active = operation => operation && ['queued', 'running'].includes(operation.status);

function readPending() {
  try {
    const saved = JSON.parse(sessionStorage.getItem('pending') || '{}');
    return Object.fromEntries(Object.entries(saved).map(([key, attempt]) => [key, { ...attempt, uncertain: true }]));
  }
  catch { return {}; }
}

function ApplicationCard({ app, environment, operation, attempt, onAction, onRetry }) {
  const deployment = app.deployments.find(item => item.environment === environment);
  if (!deployment) return null;
  const busy = Boolean(attempt || active(operation) || deployment.activeOperationId);
  const appState = deployment.services.find(service => service.name === 'app')?.state;
  const mysqlState = deployment.services.find(service => service.name === 'mysql')?.state;
  const canRestart = ['running', 'unhealthy', 'starting'].includes(appState) && mysqlState === 'running';
  return <article className="app-card">
    <div className="card-heading"><h2>{app.name}</h2><span className={`badge ${deployment.state}`}>{states[deployment.state]}</span></div>
    <div className="services">
      {deployment.services.map(service => <span className="service" key={service.name}>
        <strong>{service.name === 'app' ? 'Aplicación' : service.name}</strong>{states[service.state]}
      </span>)}
      {!deployment.services.length && <span className="service">No se pudo consultar el estado de los servicios.</span>}
    </div>
    <div className="actions">
      {Object.entries(actions).map(([action, label]) => <button key={action}
        className={action === 'start' ? 'primary' : action === 'shutdown' ? 'danger' : ''}
        title={descriptions[action]}
        disabled={busy || deployment.state === 'unknown' || action === 'restart' && !canRestart}
        onClick={() => onAction(app, environment, action)}>{label}</button>)}
    </div>
    {operation && <div className={`operation ${operation.status}`} role="status">
      <strong>{actions[operation.action]} · {active(operation) ? 'En curso' : states[operation.status]}</strong>
      {operation.error && <p>{operation.error.detail}</p>}
    </div>}
    {attempt?.uncertain && <div className="operation failed" role="alert">
      <p>No se recibió la respuesta. Puedes reintentar la misma solicitud.</p>
      <button onClick={() => onRetry(app.id, environment, attempt)}>Reintentar solicitud</button>
    </div>}
  </article>;
}

export default function App() {
  const [session, setSession] = useState(undefined);
  const [environment, setEnvironment] = useState('pre');
  const [applications, setApplications] = useState([]);
  const [operations, setOperations] = useState({});
  const [pending, setPending] = useState(readPending);
  const [password, setPassword] = useState('');
  const [loginError, setLoginError] = useState('');
  const [loggingIn, setLoggingIn] = useState(false);
  const [notice, setNotice] = useState('');
  const [updated, setUpdated] = useState('');
  const [confirmation, setConfirmation] = useState(null);
  const [revision, setRevision] = useState(0);
  const dialog = useRef(null);
  const inFlight = useRef(new Set());

  useEffect(() => {
    const controller = new AbortController();
    api('/session', { signal: controller.signal }).then(setSession).catch(error => {
      if (error.name !== 'AbortError') setSession(null);
    });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const saved = Object.fromEntries(Object.entries(pending).map(([key, attempt]) => [key, { ...attempt, uncertain: true }]));
    sessionStorage.setItem('pending', JSON.stringify(saved));
  }, [pending]);

  useEffect(() => {
    if (!session) return;
    const controller = new AbortController();
    let timer;
    async function refresh() {
      try {
        const apps = await api('/apps', { signal: controller.signal });
        const results = {};
        for (const app of apps) {
          for (const deployment of app.deployments) {
            const key = `${app.id}/${deployment.environment}`;
            const id = deployment.activeOperationId || sessionStorage.getItem(`operation/${key}`);
            if (id) {
              try {
                results[key] = await api(`/apps/${key.replace('/', '/environments/')}/operations/${id}`, { signal: controller.signal });
              } catch (error) {
                if (error.status === 404) sessionStorage.removeItem(`operation/${key}`);
                else throw error;
              }
            }
          }
        }
        if (controller.signal.aborted) return;
        setApplications(apps);
        setOperations(previous => ({ ...previous, ...results }));
        setUpdated(new Date().toLocaleTimeString('es-ES'));
      } catch (error) {
        if (error.name === 'AbortError') return;
        if (error.status === 401) setSession(null);
        else setNotice(error.message);
      } finally {
        if (!controller.signal.aborted) timer = setTimeout(refresh, 3000);
      }
    }
    refresh();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [session, revision]);

  useEffect(() => {
    if (confirmation) {
      dialog.current.returnValue = '';
      dialog.current.showModal();
    }
  }, [confirmation]);

  function removeAttempt(key) {
    setPending(previous => { const next = { ...previous }; delete next[key]; return next; });
  }

  const sendAction = useCallback(async (appId, targetEnvironment, attempt) => {
    const key = `${appId}/${targetEnvironment}`;
    if (inFlight.current.has(key)) return;
    inFlight.current.add(key);
    setPending(previous => ({ ...previous, [key]: { ...attempt, uncertain: false } }));
    // Guardar antes de enviar permite recuperar una respuesta perdida tras recargar.
    const saved = readPending();
    sessionStorage.setItem('pending', JSON.stringify({ ...saved, [key]: { ...attempt, uncertain: true } }));
    try {
      const operation = await api(`/apps/${appId}/environments/${targetEnvironment}/operations`, {
        method: 'POST', csrfToken: session.csrfToken, headers: { 'Idempotency-Key': attempt.key },
        body: JSON.stringify({ action: attempt.action }),
      });
      sessionStorage.setItem(`operation/${key}`, operation.id);
      setOperations(previous => ({ ...previous, [key]: operation }));
      removeAttempt(key);
      setNotice('');
    } catch (error) {
      if (error.status) {
        removeAttempt(key);
        if (error.status === 401) setSession(null);
        else setNotice(error.message);
      } else {
        setPending(previous => ({ ...previous, [key]: { ...attempt, uncertain: true } }));
      }
    } finally {
      inFlight.current.delete(key);
      setRevision(value => value + 1);
    }
  }, [session]);

  function requestAction(app, targetEnvironment, action) {
    if (targetEnvironment === 'pro' && action !== 'start') {
      setConfirmation({ app, environment: targetEnvironment, action });
      return;
    }
    sendAction(app.id, targetEnvironment, { key: crypto.randomUUID(), action });
  }

  async function login(event) {
    event.preventDefault();
    setLoggingIn(true);
    setLoginError('');
    try {
      const next = await api('/session', { method: 'POST', body: JSON.stringify({ password }) });
      setPassword('');
      setSession(next);
      setPending(previous => Object.fromEntries(Object.entries(previous).map(([key, attempt]) => [key, { ...attempt, uncertain: true }])));
    } catch (error) { setLoginError(error.message); }
    finally { setLoggingIn(false); }
  }

  async function logout() {
    try {
      await api('/session', { method: 'DELETE', csrfToken: session.csrfToken });
      setSession(null);
      setApplications([]);
      setOperations({});
      setNotice('');
    } catch (error) {
      if (error.status === 401) setSession(null);
      else setNotice(error.message);
    }
  }

  return <>
    <header><a className="brand" href="/">app-hub <span>Administración</span></a>
      {session && <button className="quiet" onClick={logout}>Cerrar sesión</button>}</header>
    <main>
      {session === undefined && <p role="status">Conectando…</p>}
      {session === null && <section className="login" aria-labelledby="login-title">
        <p className="eyebrow">Acceso al servidor</p>
        <h1 id="login-title">Tus aplicaciones,<br />en un solo lugar.</h1>
        <p className="intro">Administra los servicios de preproducción y producción.</p>
        <form onSubmit={login}>
          <label htmlFor="password">Contraseña de administración</label>
          <input id="password" type="password" autoComplete="current-password" required value={password} onChange={event => setPassword(event.target.value)} />
          <button type="submit" className="primary" disabled={loggingIn}>{loggingIn ? 'Entrando…' : 'Entrar'}</button>
          {loginError && <p className="error" role="alert">{loginError}</p>}
        </form>
      </section>}
      {session && <section aria-labelledby="title">
        <div className="page-heading"><div><p className="eyebrow">Servidor de aplicaciones</p><h1 id="title">Aplicaciones</h1></div>
          <button className="quiet" onClick={() => { setNotice(''); setRevision(value => value + 1); }}>Actualizar</button></div>
        <nav className="environments" aria-label="Entorno">
          {['pre', 'pro'].map(value => <button key={value} className={`environment ${environment === value ? 'selected' : ''}`}
            aria-pressed={environment === value} onClick={() => setEnvironment(value)}>
            {value.toUpperCase()} <span>{value === 'pre' ? 'Preproducción' : 'Producción'}</span>
          </button>)}
        </nav>
        <p className="notice" role="status">{notice}</p>
        {!applications.length && !notice && <p role="status">Consultando aplicaciones…</p>}
        {applications.map(app => <ApplicationCard key={app.id} app={app} environment={environment}
          operation={operations[`${app.id}/${environment}`]} attempt={pending[`${app.id}/${environment}`]}
          onAction={requestAction} onRetry={sendAction} />)}
        {updated && <p className="updated">Última actualización {updated}</p>}
      </section>}
    </main>
    <dialog ref={dialog} aria-labelledby="confirm-title" onClose={() => {
      const confirmed = dialog.current.returnValue === 'confirm';
      const action = confirmation;
      setConfirmation(null);
      if (confirmed && action) sendAction(action.app.id, action.environment, { key: crypto.randomUUID(), action: action.action });
    }}>
      {confirmation && <form method="dialog">
        <p className="eyebrow">Producción</p><h2 id="confirm-title">{actions[confirmation.action]} {confirmation.app.name}</h2>
        <p>{descriptions[confirmation.action]} Esta acción afecta a PRO.</p>
        <div className="dialog-actions"><button value="cancel" className="quiet">Cancelar</button><button value="confirm" className="danger">Confirmar</button></div>
      </form>}
    </dialog>
  </>;
}
