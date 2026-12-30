import Decimal from "decimal.js";
import { describe, expect, it } from "vitest";
import type { PrestamoReporte } from "@/db/reportes";
import { estadoCuotas } from "@/engine/estado-prestamo";
import { armarTabla, hojaExcel, leerFiltros, leerVista, parametros, SIN_FILTROS, type Tabla } from "./reportes";

const HOY = "2026-03-10";
const base = (o: Partial<PrestamoReporte>): PrestamoReporte => ({
  id: "p1",
  numero: 1,
  estado: "vigente",
  fechaDesembolso: "2026-01-10",
  nCuotas: 2,
  cliente: { id: "c1", nombre: "Ana", documento: "32891004", telefono: "11 5555" },
  dueno: "Sociedad",
  arsCapital: new Decimal(2000),
  arsInteres: new Decimal(400),
  tcEntrada: new Decimal(1000),
  usdtPrestado: new Decimal(2),
  recuperadoUsdt: new Decimal(0),
  carteraUsdt: new Decimal(2),
  vencimientoFinal: "2026-03-20",
  fechaCierre: null,
  riesgo: "rojo",
  moraPorCuota: new Map([["q1", new Decimal(50)]]),
  plan: estadoCuotas(
    ["2026-02-10", "2026-03-20"].map((vencimiento, i) => ({
      id: `q${i + 1}`,
      numero: i + 1,
      vencimiento,
      arsCapital: "1000",
      arsInteres: "200",
      pagadoCapital: "0",
      pagadoInteres: "0",
    })),
    HOY,
  ),
  ...o,
});
const col = (t: Tabla, titulo: string) => {
  const i = t.columnas.findIndex((c) => c.titulo === titulo);
  if (i < 0) throw new Error(`No existe la columna ${titulo}`);
  return t.filas.map((f) => (f.celdas[i] === null ? null : String(f.celdas[i])));
};
const lista = [
  base({}),
  base({ id: "p2", numero: 2, estado: "cancelado", fechaCierre: "2026-02-01", recuperadoUsdt: new Decimal(3) }),
  base({ id: "p3", numero: 3, estado: "castigado", fechaCierre: "2026-03-01", recuperadoUsdt: new Decimal("0.5") }),
];

describe("armarTabla", () => {
  it("préstamos: mora en su columna, y sin deuda en los no vigentes", () => {
    const t = armarTabla("prestamos", lista, HOY);
    expect(col(t, "Estado")).toEqual(["En mora", "Cancelado", "Pérdida"]);
    expect(col(t, "Saldo de cuotas ARS")).toEqual(["2400", null, null]);
    expect(col(t, "Vencido ARS")).toEqual(["1200", null, null]);
    expect(col(t, "Mora ARS")).toEqual(["50", null, null]);
  });
  it("cuotas: por situación y fecha de vencimiento", () => {
    const n = (f: object) => col(armarTabla("cuotas", lista, HOY, { ...SIN_FILTROS, ...f }), "Vencimiento");
    expect(n({})).toEqual(["2026-02-10", "2026-03-20"]);
    expect(n({ situacion: "vencidas" })).toEqual(["2026-02-10"]);
    expect(n({ situacion: "por-vencer" })).toEqual(["2026-03-20"]);
    expect(n({ desde: "2026-03-20", hasta: "2026-03-20" })).toEqual(["2026-03-20"]);
  });
  it("morosos: vencido, mora y total por separado", () => {
    const t = armarTabla("morosos", lista, HOY);
    expect(["Saldo vencido ARS", "Mora ARS", "Deuda vencida ARS"].map((c) => col(t, c))).toEqual([["1200"], ["50"], ["1250"]]);
  });
  it("finalizados: el castigado va como pérdida; filtra por cierre", () => {
    const t = armarTabla("finalizados", lista, HOY);
    expect(col(t, "Estado")).toEqual(["Pérdida", "Cancelado"]);
    expect(col(t, "Ganancia USDT")).toEqual(["0", "1"]);
    expect(col(t, "Costo sin recuperar USDT")).toEqual(["1.5", "0"]);
    expect(armarTabla("finalizados", lista, HOY, { ...SIN_FILTROS, hasta: "2026-02-15" }).filas.map((f) => f.id)).toEqual(["p2"]);
  });
});

it("el Excel separa la cuota en números y no lleva las columnas de pantalla", () => {
  const h = hojaExcel(armarTabla("cuotas", lista, HOY));
  const titulos = h.columnas.map((c) => c.titulo);
  expect(titulos).not.toContain("Cuota");
  expect(h.filas[0]!.slice(titulos.indexOf("N° de cuota"), titulos.indexOf("N° de cuota") + 2)).toEqual([1, 2]);
  expect(h.filas.every((f) => f.length === h.columnas.length)).toBe(true);
});

describe("filtros de la URL", () => {
  it("ida y vuelta", () => {
    const f = { desde: "2026-01-01", hasta: "2026-12-31", situacion: "vencidas" } as const;
    expect(leerFiltros("cuotas", Object.fromEntries(parametros("cuotas", f)))).toEqual(f);
  });
  it("ignora lo inválido y lo que no aplica a la vista", () => {
    expect(leerVista("constructor")).toBeNull();
    expect(leerFiltros("cuotas", { desde: "ayer", situacion: "toString" })).toEqual(SIN_FILTROS);
    expect(leerFiltros("morosos", { desde: "2026-01-01", situacion: "vencidas" })).toEqual(SIN_FILTROS);
  });
});
