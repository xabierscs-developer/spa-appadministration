import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { ActionButton, Async, Badge, EmptyState, Meter } from "../../src/components/ui";
import { ConfirmDialog } from "../../src/components/Dialog";
import { DependencyGraph } from "../../src/components/DependencyGraph";
import { ApiError } from "../../src/api/http";

describe("ActionButton", () => {
  it("con motivo queda aria-disabled, sigue enfocable, no ejecuta y expone la explicación", async () => {
    const onClick = vi.fn();
    render(<ActionButton disabledReason="Requiere rol operador" onClick={onClick}>Parar</ActionButton>);
    const button = screen.getByRole("button", { name: "Parar" });
    expect(button).toHaveAttribute("aria-disabled", "true");
    expect(button).not.toBeDisabled();
    await userEvent.click(button);
    expect(onClick).not.toHaveBeenCalled();
    expect(button).toHaveAccessibleDescription("Requiere rol operador");
  });

  it("sin motivo ejecuta la acción y en busy no repite", async () => {
    const onClick = vi.fn();
    const { rerender } = render(<ActionButton onClick={onClick}>Iniciar</ActionButton>);
    await userEvent.click(screen.getByRole("button", { name: "Iniciar" }));
    expect(onClick).toHaveBeenCalledTimes(1);
    rerender(<ActionButton busy onClick={onClick}>Iniciar</ActionButton>);
    await userEvent.click(screen.getByRole("button", { name: "Iniciar" }));
    expect(onClick).toHaveBeenCalledTimes(1);
  });
});

describe("ConfirmDialog", () => {
  const setup = (extra = {}) => {
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    render(<ConfirmDialog open title="Confirmar: reboot" confirmLabel="Ejecutar" confirmText="reboot" requirePassword onConfirm={onConfirm} onCancel={onCancel} {...extra} />);
    return { onConfirm, onCancel };
  };

  it("exige escribir el nombre exacto de la operación y la contraseña", async () => {
    const { onConfirm } = setup();
    const typed = screen.getByLabelText(/Escribe «reboot»/);
    const password = screen.getByLabelText("Tu contraseña");
    await userEvent.type(password, "secreto");
    await userEvent.type(typed, "reboo");
    expect((typed as HTMLInputElement).validity.valid).toBe(false);
    await userEvent.click(screen.getByRole("button", { name: "Ejecutar" }));
    expect(onConfirm).not.toHaveBeenCalled();
    await userEvent.type(typed, "t");
    expect((typed as HTMLInputElement).validity.valid).toBe(true);
    await userEvent.click(screen.getByRole("button", { name: "Ejecutar" }));
    expect(onConfirm).toHaveBeenCalledWith({ password: "secreto" });
  });

  it("el foco inicial está en la acción segura (Cancelar) y muestra errores con role=alert", () => {
    setup({ error: "Contraseña incorrecta." });
    expect(screen.getByRole("button", { name: "Cancelar" })).toHaveFocus();
    expect(screen.getByRole("alert")).toHaveTextContent("Contraseña incorrecta.");
    expect(screen.getByRole("heading", { level: 1, name: "Confirmar: reboot" })).toBeInTheDocument();
  });
});

describe("estados asíncronos", () => {
  const base = { data: undefined, isPending: false, isError: false, error: null, refetch: vi.fn() };
  it("muestra skeleton accesible mientras carga", () => {
    render(<Async query={{ ...base, isPending: true }}>{() => <p>datos</p>}</Async>);
    expect(screen.getByRole("status")).toHaveTextContent("Cargando…");
  });
  it("muestra el error del problema+json y permite reintentar", async () => {
    const refetch = vi.fn();
    render(<Async query={{ ...base, isError: true, error: new ApiError(503, "x"), refetch }}>{() => <p>datos</p>}</Async>);
    expect(screen.getByRole("alert")).toHaveTextContent("no está disponible temporalmente");
    await userEvent.click(screen.getByRole("button", { name: "Reintentar" }));
    expect(refetch).toHaveBeenCalled();
  });
  it("muestra el estado vacío y, con datos, el contenido", () => {
    const { rerender } = render(<Async query={{ ...base, data: [] as number[] }} isEmpty={d => d.length === 0} empty={<EmptyState title="Nada" />}>{d => <p>{d.length}</p>}</Async>);
    expect(screen.getByText("Nada")).toBeInTheDocument();
    rerender(<Async query={{ ...base, data: [1, 2] }} isEmpty={d => d.length === 0}>{d => <p>total {d.length}</p>}</Async>);
    expect(screen.getByText("total 2")).toBeInTheDocument();
  });
});

describe("elementos visuales", () => {
  it("Meter expone role=meter con valor y límites", () => {
    render(<Meter value={42} label="CPU" text="42 %" />);
    expect(screen.getByRole("meter", { name: "CPU" })).toHaveAttribute("aria-valuenow", "42");
  });
  it("Badge no depende solo del color: lleva texto", () => {
    render(<Badge tone="bad">Fallida</Badge>);
    expect(screen.getByText("Fallida")).toBeInTheDocument();
  });
});

describe("DependencyGraph", () => {
  it("describe el orden de arranque y los dependientes en texto", () => {
    render(
      <MemoryRouter>
        <DependencyGraph
          graph={{ app: "app-b", environment: "pro", dependsOn: [{ app: "shared-postgres", environment: "pro", required: true }], dependents: [{ app: "panel", environment: "pro" }], startOrder: [["shared-postgres:pro"], ["app-b:pro"]], stopOrder: [["app-b:pro"], ["shared-postgres:pro"]] }}
          directDeps={["shared-postgres:pro"]}
        />
      </MemoryRouter>,
    );
    expect(screen.getByRole("img", { name: /Orden de arranque: shared-postgres:pro → app-b:pro/ })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "shared-postgres:pro" })).toHaveAttribute("href", "/apps/shared-postgres");
    expect(screen.getByRole("link", { name: "panel:pro" })).toBeInTheDocument();
  });
  it("sin dependencias lo indica", () => {
    render(<MemoryRouter><DependencyGraph graph={{ app: "x", environment: "pre", dependsOn: [], dependents: [], startOrder: [["x:pre"]], stopOrder: [["x:pre"]] }} directDeps={[]} /></MemoryRouter>);
    expect(screen.getByRole("img", { name: "Sin dependencias ni dependientes." })).toBeInTheDocument();
  });
});
