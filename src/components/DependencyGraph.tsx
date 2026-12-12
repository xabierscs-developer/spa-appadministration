import { Link } from "react-router-dom";
import type { DependencyGraph as Graph } from "../generated/app-hub";
import { t } from "../i18n";

const COL_WIDTH = 168;
const NODE_W = 140;
const NODE_H = 30;
const ROW_H = 44;

type Node = { id: string; x: number; y: number; kind: "dep" | "self" | "dependent" };

function split(id: string) { const i = id.lastIndexOf(":"); return { app: id.slice(0, i), env: id.slice(i + 1) }; }

/** Gráfico simple en SVG: dependencias por niveles de arranque → aplicación → dependientes. */
export function DependencyGraph({ graph, directDeps }: { graph: Graph; directDeps: string[] }) {
  const self = `${graph.app}:${graph.environment}`;
  const levels = graph.startOrder.map(level => level.filter(id => id !== self)).filter(level => level.length > 0);
  const dependents = graph.dependents.map(ref => `${ref.app}:${ref.environment}`);
  const columns = [...levels, [self], ...(dependents.length ? [dependents] : [])];
  const rows = Math.max(...columns.map(column => column.length));
  const height = rows * ROW_H + 12;
  const width = columns.length * COL_WIDTH;
  const nodes = new Map<string, Node>();
  columns.forEach((column, c) => {
    const offset = ((rows - column.length) * ROW_H) / 2;
    column.forEach((id, r) => nodes.set(`${c}:${id}`, {
      id, x: c * COL_WIDTH + (COL_WIDTH - NODE_W) / 2, y: 6 + offset + r * ROW_H,
      kind: id === self ? "self" : c < levels.length ? "dep" : "dependent",
    }));
  });
  const selfNode = nodes.get(`${levels.length}:${self}`)!;
  const edges: { from: Node; to: Node; direct: boolean }[] = [];
  columns.forEach((column, c) => {
    if (c === columns.length - 1) return;
    for (const id of column) {
      const from = nodes.get(`${c}:${id}`)!;
      if (c < levels.length - 1) for (const next of columns[c + 1]!) edges.push({ from, to: nodes.get(`${c + 1}:${next}`)!, direct: false });
      else if (c === levels.length - 1 && levels.length > 0) edges.push({ from, to: selfNode, direct: directDeps.includes(id) });
      else if (c === levels.length) for (const next of columns[c + 1]!) edges.push({ from, to: nodes.get(`${c + 1}:${next}`)!, direct: true });
    }
  });
  const description = levels.length === 0 && dependents.length === 0
    ? t("deps.none")
    : [
      levels.length ? t("deps.startOrder", { order: graph.startOrder.map(level => level.join(" + ")).join(" → ") }) : "",
      dependents.length ? t("deps.dependents", { list: dependents.join(", ") }) : "",
    ].filter(Boolean).join(". ");

  return (
    <figure className="dep-graph">
      <div className="dep-scroll">
        <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={description}>
          <defs><marker id="arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L8 4L0 8z" className="dep-arrow" /></marker></defs>
          {edges.map((edge, index) => (
            <path key={index} className="dep-edge" data-direct={edge.direct || undefined} markerEnd="url(#arrow)"
              d={`M${edge.from.x + NODE_W} ${edge.from.y + NODE_H / 2}C${edge.from.x + NODE_W + 14} ${edge.from.y + NODE_H / 2} ${edge.to.x - 14} ${edge.to.y + NODE_H / 2} ${edge.to.x - 1} ${edge.to.y + NODE_H / 2}`} />
          ))}
          {[...nodes.values()].map(node => {
            const { app, env } = split(node.id);
            const body = (
              <g className="dep-node" data-kind={node.kind} transform={`translate(${node.x} ${node.y})`}>
                <rect width={NODE_W} height={NODE_H} rx={7} />
                <text x={NODE_W / 2} y={NODE_H / 2} textAnchor="middle" dominantBaseline="middle">{app.length > 16 ? `${app.slice(0, 15)}…` : app} · {env.toUpperCase()}</text>
                <title>{node.id}</title>
              </g>
            );
            return node.kind === "self" ? <g key={node.id + node.kind}>{body}</g> : <Link key={node.id + node.kind} to={`/apps/${app}`} aria-label={node.id}>{body}</Link>;
          })}
        </svg>
      </div>
      <figcaption>{description}</figcaption>
    </figure>
  );
}
