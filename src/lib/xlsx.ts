import Decimal from "decimal.js";
import { strToU8, zipSync } from "fflate";
import { diasEntre } from "@/engine/fechas";

/**
 * Escritor mínimo de Excel (.xlsx). Es propio para que los montos vayan del
 * `Decimal` al archivo como texto exacto: las librerías usuales piden `number`.
 */

export type TipoColumna = "texto" | "ars" | "usdt" | "tc" | "entero" | "fecha";
/** Fechas como `YYYY-MM-DD`; null = celda vacía. */
export type Celda = string | number | Decimal | null;

export interface ColumnaExcel {
  titulo: string;
  tipo: TipoColumna;
  /** Ancho en caracteres. */
  ancho: number;
  /** Suma la columna en la fila de totales. */
  total?: boolean;
}

export interface HojaExcel {
  nombre: string;
  columnas: ColumnaExcel[];
  filas: Celda[][];
}

// Índices en `cellXfs` de ESTILOS: normal y total de cada tipo.
const ENCABEZADO = 1;
const ESTILO: Record<TipoColumna, { normal: number; total: number }> = {
  texto: { normal: 0, total: 2 },
  ars: { normal: 3, total: 4 },
  usdt: { normal: 5, total: 6 },
  tc: { normal: 7, total: 2 },
  entero: { normal: 8, total: 9 },
  fecha: { normal: 10, total: 2 },
};

const NS = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

const xf = (num: number, fuente = 0, relleno = 0, borde = 0, extra = "") =>
  `<xf numFmtId="${num}" fontId="${fuente}" fillId="${relleno}" borderId="${borde}" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1"${extra ? ` applyAlignment="1">${extra}</xf>` : "/>"}`;

const ESTILOS = `${XML}<styleSheet xmlns="${NS}"><numFmts count="4"><numFmt numFmtId="164" formatCode="&quot;$&quot;\\ #,##0.00"/><numFmt numFmtId="165" formatCode="#,##0.00"/><numFmt numFmtId="166" formatCode="#,##0.00####"/><numFmt numFmtId="167" formatCode="dd/mm/yyyy"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFEDEDED"/></patternFill></fill></fills><borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left/><right/><top style="thin"/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="11">${[
  xf(0),
  xf(0, 1, 2, 0, '<alignment vertical="center" wrapText="1"/>'),
  xf(0, 1, 0, 1),
  xf(164),
  xf(164, 1, 0, 1),
  xf(165),
  xf(165, 1, 0, 1),
  xf(166),
  xf(1),
  xf(1, 1, 0, 1),
  xf(167),
].join("")}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;

/** Escapa y saca los caracteres de control que XML no admite (romperían el archivo). */
const escapar = (s: string) =>
  s
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

/** 0 → A, 25 → Z, 26 → AA. */
export function letraColumna(i: number): string {
  let s = "";
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}

const celdaTexto = (ref: string, estilo: number, texto: string) =>
  `<c r="${ref}" s="${estilo}" t="inlineStr"><is><t xml:space="preserve">${escapar(texto)}</t></is></c>`;

function celda(ref: string, tipo: TipoColumna, v: Celda): string {
  const estilo = ESTILO[tipo].normal;
  if (v === null) return "";
  if (tipo === "texto") return celdaTexto(ref, estilo, String(v));
  // Excel cuenta las fechas en días desde el 30/12/1899.
  const valor = tipo === "fecha" ? String(diasEntre("1899-12-30", String(v))) : new Decimal(v).toFixed();
  return `<c r="${ref}" s="${estilo}"><v>${valor}</v></c>`;
}

function xmlHoja({ columnas, filas }: HojaExcel): string {
  const ultima = letraColumna(columnas.length - 1);
  const fin = filas.length + 1;
  const encabezado = `<row r="1" ht="32" customHeight="1">${columnas.map((c, i) => celdaTexto(`${letraColumna(i)}1`, ENCABEZADO, c.titulo)).join("")}</row>`;
  const cuerpo = filas
    .map((f, n) => `<row r="${n + 2}">${columnas.map((c, i) => celda(`${letraColumna(i)}${n + 2}`, c.tipo, f[i] ?? null)).join("")}</row>`)
    .join("");
  // SUBTOTAL(109) suma solo lo visible: si filtran en Excel, el total acompaña.
  const totales =
    filas.length && columnas.some((c) => c.total)
      ? `<row r="${fin + 1}">${columnas
          .map((c, i) => {
            const col = letraColumna(i);
            const estilo = ESTILO[c.tipo].total;
            if (c.total) {
              const suma = filas.reduce((s, f) => s.plus(f[i] ?? 0), new Decimal(0));
              return `<c r="${col}${fin + 1}" s="${estilo}"><f>SUBTOTAL(109,${col}2:${col}${fin})</f><v>${suma.toFixed()}</v></c>`;
            }
            return i === 0 ? celdaTexto(`${col}${fin + 1}`, ESTILO.texto.total, "Total") : `<c r="${col}${fin + 1}" s="${ESTILO.texto.total}"/>`;
          })
          .join("")}</row>`
      : "";
  const anchos = columnas.map((c, i) => `<col min="${i + 1}" max="${i + 1}" width="${c.ancho}" customWidth="1"/>`).join("");
  return `${XML}<worksheet xmlns="${NS}"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${anchos}</cols><sheetData>${encabezado}${cuerpo}${totales}</sheetData><autoFilter ref="A1:${ultima}${fin}"/></worksheet>`;
}

/** Arma el archivo .xlsx con una hoja por tabla: encabezado fijo, filtros y totales. */
export function crearExcel(hojas: HojaExcel[]): Uint8Array<ArrayBuffer> {
  if (hojas.length === 0) throw new Error("El Excel necesita al menos una hoja");
  const n = hojas.map((_, i) => i + 1);
  const PAQ = "http://schemas.openxmlformats.org/package/2006";
  const TIPO = "application/vnd.openxmlformats-officedocument.spreadsheetml";
  const archivos: Record<string, string> = {
    "[Content_Types].xml": `${XML}<Types xmlns="${PAQ}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${TIPO}.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="${TIPO}.styles+xml"/>${n.map((i) => `<Override PartName="/xl/worksheets/sheet${i}.xml" ContentType="${TIPO}.worksheet+xml"/>`).join("")}</Types>`,
    "_rels/.rels": `${XML}<Relationships xmlns="${PAQ}/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    "xl/workbook.xml": `${XML}<workbook xmlns="${NS}" xmlns:r="${REL}"><sheets>${hojas.map((h, i) => `<sheet name="${escapar(h.nombre)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>`,
    "xl/_rels/workbook.xml.rels": `${XML}<Relationships xmlns="${PAQ}/relationships">${n.map((i) => `<Relationship Id="rId${i}" Type="${REL}/worksheet" Target="worksheets/sheet${i}.xml"/>`).join("")}<Relationship Id="rId${n.length + 1}" Type="${REL}/styles" Target="styles.xml"/></Relationships>`,
    "xl/styles.xml": ESTILOS,
  };
  hojas.forEach((h, i) => (archivos[`xl/worksheets/sheet${i + 1}.xml`] = xmlHoja(h)));
  return zipSync(Object.fromEntries(Object.entries(archivos).map(([k, v]) => [k, strToU8(v)])));
}
