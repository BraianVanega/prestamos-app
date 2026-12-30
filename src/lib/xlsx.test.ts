import Decimal from "decimal.js";
import { strFromU8, unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { crearExcel, letraColumna, type HojaExcel } from "./xlsx";

const hoja: HojaExcel = {
  nombre: "Préstamos",
  columnas: [
    { titulo: "Cliente", tipo: "texto", ancho: 20 },
    { titulo: "Fecha", tipo: "fecha", ancho: 12 },
    { titulo: "Monto", tipo: "ars", ancho: 18, total: true },
  ],
  filas: [
    ["Pérez & <Hijos>\u0001", "2026-01-01", new Decimal("9007199254740993.01")],
    ["=1+1", null, new Decimal("0.02")],
  ],
};
const leer = (hojas: HojaExcel[], i = 1) => strFromU8(unzipSync(crearExcel(hojas))[`xl/worksheets/sheet${i}.xml`]!);

describe("crearExcel", () => {
  it("montos exactos, fechas como número de serie y vacíos sin celda", () => {
    const xml = leer([hoja]);
    expect(xml).toContain('<c r="C2" s="3"><v>9007199254740993.01</v></c>');
    expect(xml).toContain('<c r="B2" s="10"><v>46023</v></c>');
    expect(xml).not.toContain('r="B3"');
  });
  it("el texto se escapa y nunca es fórmula", () => {
    const xml = leer([hoja]);
    expect(xml).toContain("Pérez &amp; &lt;Hijos&gt;</t>");
    expect(xml).toContain('t="inlineStr"><is><t xml:space="preserve">=1+1</t>');
  });
  it("total que acompaña a los filtros, fuera del rango filtrado", () => {
    const xml = leer([hoja]);
    expect(xml).toContain("<f>SUBTOTAL(109,C2:C3)</f><v>9007199254740993.03</v>");
    expect(xml).toContain('<autoFilter ref="A1:C3"/>');
  });
  it("una hoja por tabla; sin filas no hay total", () => {
    const xml = leer([hoja, { ...hoja, nombre: "Otra", filas: [] }], 2);
    expect(xml).not.toContain("SUBTOTAL");
    expect(xml).toContain('<autoFilter ref="A1:C1"/>');
  });
});

it("letraColumna", () => {
  expect([0, 25, 26, 51, 52, 701, 702].map(letraColumna)).toEqual(["A", "Z", "AA", "AZ", "BA", "ZZ", "AAA"]);
});
