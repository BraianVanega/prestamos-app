import Decimal from "decimal.js";
import { describe, expect, it } from "vitest";
import { cuotasPorVencer, DIAS_AVISO_VENCIMIENTO } from "./alertas";
import type { CuotaEstado } from "./estado-prestamo";

const cuota = (numero: number, vencimiento: string, saldo: string): CuotaEstado => ({
  id: `C${numero}`,
  numero,
  vencimiento,
  saldoCapital: new Decimal(saldo),
  saldoInteres: new Decimal(0),
  saldo: new Decimal(saldo),
  total: new Decimal(saldo),
  pagada: saldo === "0",
  situacion: saldo === "0" ? "pagada" : "pendiente",
  diasAtraso: 0,
});

describe("cuotasPorVencer", () => {
  it("avisa con 3 días de anticipación por defecto", () => {
    expect(DIAS_AVISO_VENCIMIENTO).toBe(3);
  });

  it("toma solo las cuotas impagas de préstamos vigentes que vencen justo en N días", () => {
    const avisos = cuotasPorVencer(
      [
        { estado: "vigente", datos: "A", cuotas: [cuota(2, "2026-12-10", "100"), cuota(1, "2026-12-10", "50"), cuota(3, "2026-12-11", "100")] },
        { estado: "vigente", datos: "B", cuotas: [cuota(1, "2026-12-10", "0"), cuota(2, "2026-12-09", "80")] },
        { estado: "cancelado", datos: "C", cuotas: [cuota(1, "2026-12-10", "10")] },
        { estado: "anulado", datos: "D", cuotas: [cuota(1, "2026-12-10", "10")] },
      ],
      "2026-12-07",
    );
    expect(avisos.map((a) => `${a.datos}${a.cuota.numero}`)).toEqual(["A1", "A2"]);
  });

  it("cruza meses y años", () => {
    const avisos = cuotasPorVencer([{ estado: "vigente", datos: "A", cuotas: [cuota(1, "2027-01-02", "10")] }], "2026-12-30");
    expect(avisos).toHaveLength(1);
  });

  it("acepta otra anticipación", () => {
    const p = [{ estado: "vigente", datos: "A", cuotas: [cuota(1, "2026-12-08", "10")] }];
    expect(cuotasPorVencer(p, "2026-12-07", 1)).toHaveLength(1);
    expect(cuotasPorVencer(p, "2026-12-07")).toHaveLength(0);
  });
});
