import Decimal from "decimal.js";
import { describe, expect, it } from "vitest";
import { estadoCuotas, type NivelRiesgo } from "./estado-prestamo";
import { cuotasImpagas, enMora, finalizado, morosos, resultadoFinalizado, saldosPrestamo, type PrestamoParaReporte } from "./reportes";

const HOY = "2026-03-10";

function prestamo(
  id: string,
  vencimientos: string[],
  o: { cliente?: string; estado?: string; riesgo?: NivelRiesgo; pagadas?: number; mora?: Record<string, string> } = {},
): PrestamoParaReporte {
  return {
    id,
    estado: o.estado ?? "vigente",
    riesgo: o.riesgo ?? "verde",
    cliente: { id: o.cliente ?? "ana" },
    usdtPrestado: new Decimal(100),
    recuperadoUsdt: new Decimal(0),
    plan: estadoCuotas(
      vencimientos.map((vencimiento, i) => ({
        id: `${id}-${i + 1}`,
        numero: i + 1,
        vencimiento,
        arsCapital: "1000",
        arsInteres: "200",
        pagadoCapital: i < (o.pagadas ?? 0) ? "1000" : "0",
        pagadoInteres: i < (o.pagadas ?? 0) ? "200" : "0",
      })),
      HOY,
    ),
    moraPorCuota: new Map(Object.entries(o.mora ?? {}).map(([k, v]) => [k, new Decimal(v)])),
  };
}

describe("cuotasImpagas", () => {
  it("separa vencidas y por vencer; la de hoy está por vencer; ordena por fecha", () => {
    const a = prestamo("a", ["2026-02-10", "2026-03-10", "2026-04-10"], { mora: { "a-1": "100" } });
    const b = prestamo("b", ["2026-01-05", "2026-03-09"], { pagadas: 1 });
    const filas = cuotasImpagas([a, b], HOY);
    expect(filas.map((f) => [f.cuota.id, f.vencida, f.faltan, f.mora.toString()])).toEqual([
      ["a-1", true, null, "100"],
      ["b-2", true, null, "0"],
      ["a-2", false, 0, "0"],
      ["a-3", false, 31, "0"],
    ]);
    expect(filas[0]!.cuota.saldo.toString()).toBe("1200"); // sin la mora
  });

  it("no incluye préstamos que no están vigentes", () => {
    expect(cuotasImpagas([prestamo("a", ["2026-01-01"], { estado: "castigado" })], HOY)).toEqual([]);
  });
});

describe("morosos", () => {
  it("agrupa por cliente, con la mora aparte y solo los préstamos en mora", () => {
    const filas = morosos([
      prestamo("a", ["2026-03-01", "2026-04-01"], { riesgo: "amarillo" }),
      prestamo("b", ["2026-02-01", "2026-03-05"], { riesgo: "rojo", mora: { "b-1": "150.50" } }),
      prestamo("c", ["2026-05-01"]),
      prestamo("d", ["2026-01-01"], { cliente: "beto", riesgo: "negro" }),
      prestamo("e", ["2026-01-01"], { cliente: "carla", estado: "castigado" }),
    ]);
    expect(
      filas.map((m) => [m.cliente.id, m.prestamos.map((p) => p.id), m.cuotasVencidas, m.diasAtraso, m.riesgo, m.vencido.toFixed(2), m.mora.toFixed(2), m.total.toFixed(2)]),
    ).toEqual([
      ["beto", ["d"], 1, 68, "negro", "1200.00", "0.00", "1200.00"],
      ["ana", ["a", "b"], 3, 37, "rojo", "3600.00", "150.50", "3750.50"],
    ]);
  });

  it("un solo día de atraso ya es mora; el día del vencimiento no", () => {
    expect(enMora(prestamo("a", ["2026-03-09"]))).toBe(true);
    expect(enMora(prestamo("a", ["2026-03-10"]))).toBe(false);
  });
});

describe("saldosPrestamo", () => {
  it("separa saldo, vencido y mora; sin deuda si no está vigente", () => {
    const s = saldosPrestamo(prestamo("a", ["2026-02-10", "2026-04-10"], { mora: { "a-1": "100" } }))!;
    expect([s.saldo, s.vencido, s.mora].map(String)).toEqual(["2400", "1200", "100"]);
    expect(saldosPrestamo(prestamo("a", ["2026-02-10"], { estado: "refinanciado" }))).toBeNull();
  });
});

describe("finalizados", () => {
  it("cancelados y castigados", () => {
    expect(["vigente", "cancelado", "castigado", "refinanciado"].filter((estado) => finalizado({ estado }))).toEqual(["cancelado", "castigado"]);
  });
  it("ganancia o costo sin recuperar, nunca los dos", () => {
    const r = (rec: string) => resultadoFinalizado({ usdtPrestado: new Decimal(100), recuperadoUsdt: new Decimal(rec) });
    expect([r("130").ganancia, r("130").sinRecuperar].map(String)).toEqual(["30", "0"]);
    expect([r("40").ganancia, r("40").sinRecuperar].map(String)).toEqual(["0", "60"]);
  });
});
