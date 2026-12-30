import type { PrestamoReporte } from "@/db/reportes";
import type { NivelRiesgo } from "@/engine/estado-prestamo";
import type { Fecha } from "@/engine/fechas";
import { cuotasImpagas, enMora, finalizado, morosos, resultadoFinalizado, saldosPrestamo } from "@/engine/reportes";
import { formatearDocumento } from "./formato";
import { numeroPrestamo } from "./prestamos";
import type { Celda, ColumnaExcel, HojaExcel } from "./xlsx";

/** La pantalla y el Excel salen de estas mismas tablas: no pueden mostrar números distintos. */

export const VISTAS = {
  prestamos: { etiqueta: "Préstamos", fecha: "Emitidos" },
  cuotas: { etiqueta: "Cuotas", fecha: "Vencen" },
  morosos: { etiqueta: "Morosos", fecha: null },
  finalizados: { etiqueta: "Finalizados", fecha: "Cerrados" },
} as const;
export type Vista = keyof typeof VISTAS;

export const SITUACIONES = { todas: "Todas", "por-vencer": "Por vencer", vencidas: "Vencidas" } as const;
export type Situacion = keyof typeof SITUACIONES;

export interface Filtros {
  desde: Fecha | null;
  hasta: Fecha | null;
  /** Solo para la vista de cuotas. */
  situacion: Situacion;
}
export const SIN_FILTROS: Filtros = { desde: null, hasta: null, situacion: "todas" };

const RIESGO: Record<NivelRiesgo, string> = {
  verde: "Leve",
  amarillo: "Atención",
  naranja: "Preocupante",
  rojo: "Grave",
  negro: "Muy grave",
};

export type Tono = NivelRiesgo | "neutro" | "perdida";

export interface Columna extends ColumnaExcel {
  /** Va al Excel pero no entra en la pantalla. */
  soloExcel?: boolean;
  /** Versión compacta para la pantalla; el Excel lleva los datos por separado. */
  soloPantalla?: boolean;
}
export interface Fila {
  id: string;
  celdas: Celda[];
  /** Links por índice de columna. */
  links: Record<number, string>;
  /** Color de la etiqueta por índice de columna. */
  tonos: Record<number, Tono>;
}
export interface Tabla {
  vista: Vista;
  columnas: Columna[];
  filas: Fila[];
}

interface Definicion<T> extends Columna {
  valor: (x: T) => Celda;
  link?: (x: T) => string;
  tono?: (x: T) => Tono;
}

const armar = <T,>(vista: Vista, defs: Definicion<T>[], xs: T[], id: (x: T) => string): Tabla => ({
  vista,
  columnas: defs.map(({ titulo, tipo, ancho, total, soloExcel, soloPantalla }) => ({ titulo, tipo, ancho, total, soloExcel, soloPantalla })),
  filas: xs.map((x) => ({
    id: id(x),
    celdas: defs.map((d) => d.valor(x)),
    links: Object.fromEntries(defs.flatMap((d, i) => (d.link ? [[i, d.link(x)]] : []))),
    tonos: Object.fromEntries(defs.flatMap((d, i) => (d.tono ? [[i, d.tono(x)]] : []))),
  })),
});

/** Columnas de identificación, iguales en las tablas que listan préstamos. */
const deQuien = <T,>(prestamo: (x: T) => PrestamoReporte): Definicion<T>[] => [
  { titulo: "N° préstamo", tipo: "texto", ancho: 13, valor: (x) => numeroPrestamo(prestamo(x).numero), link: (x) => `/prestamos/${prestamo(x).id}` },
  { titulo: "Cliente", tipo: "texto", ancho: 28, valor: (x) => prestamo(x).cliente.nombre, link: (x) => `/clientes/${prestamo(x).cliente.id}` },
  { titulo: "Documento", tipo: "texto", ancho: 16, soloExcel: true, valor: (x) => formatearDocumento(prestamo(x).cliente.documento) || null },
  { titulo: "Teléfono", tipo: "texto", ancho: 18, soloExcel: true, valor: (x) => prestamo(x).cliente.telefono },
];

/** Los castigados son finalizados, pero marcados como pérdida. */
function estadoVisible(p: PrestamoReporte): { texto: string; tono: Tono } {
  if (p.estado === "castigado") return { texto: "Pérdida", tono: "perdida" };
  if (p.estado === "cancelado") return { texto: "Cancelado", tono: "neutro" };
  if (p.estado === "refinanciado") return { texto: "Refinanciado", tono: "neutro" };
  return enMora(p) ? { texto: "En mora", tono: p.riesgo } : { texto: "Al día", tono: "verde" };
}
const colEstado: Definicion<PrestamoReporte> = {
  titulo: "Estado",
  tipo: "texto",
  ancho: 14,
  valor: (p) => estadoVisible(p).texto,
  tono: (p) => estadoVisible(p).tono,
};

const en = (fecha: Fecha | null, { desde, hasta }: Filtros) =>
  (!desde || (fecha !== null && fecha >= desde)) && (!hasta || (fecha !== null && fecha <= hasta));

/** null si no es deuda viva (préstamo no vigente): celda vacía en vez de $ 0. */
const saldo = (campo: "saldo" | "vencido" | "mora") => (p: PrestamoReporte) => saldosPrestamo(p)?.[campo] ?? null;

function tablaPrestamos(prestamos: PrestamoReporte[], f: Filtros): Tabla {
  return armar<PrestamoReporte>(
    "prestamos",
    [
      ...deQuien<PrestamoReporte>((p) => p),
      colEstado,
      { titulo: "Emisión", tipo: "fecha", ancho: 12, valor: (p) => p.fechaDesembolso },
      { titulo: "Último vencimiento", tipo: "fecha", ancho: 13, soloExcel: true, valor: (p) => p.vencimientoFinal },
      { titulo: "Dueño capital", tipo: "texto", ancho: 24, soloExcel: true, valor: (p) => p.dueno },
      { titulo: "Capital ARS", tipo: "ars", ancho: 19, total: true, valor: (p) => p.arsCapital },
      { titulo: "Interés pactado ARS", tipo: "ars", ancho: 19, total: true, soloExcel: true, valor: (p) => p.arsInteres },
      { titulo: "TC entrada", tipo: "tc", ancho: 12, soloExcel: true, valor: (p) => p.tcEntrada },
      { titulo: "Prestado USDT", tipo: "usdt", ancho: 16, total: true, valor: (p) => p.usdtPrestado },
      { titulo: "Recuperado USDT", tipo: "usdt", ancho: 16, total: true, valor: (p) => p.recuperadoUsdt },
      { titulo: "Cuotas", tipo: "entero", ancho: 10, soloPantalla: true, valor: (p) => `${p.plan.cuotasPagadas}/${p.nCuotas}` },
      { titulo: "Cuotas pagadas", tipo: "entero", ancho: 10, soloExcel: true, valor: (p) => p.plan.cuotasPagadas },
      { titulo: "Cuotas totales", tipo: "entero", ancho: 10, soloExcel: true, valor: (p) => p.nCuotas },
      { titulo: "Saldo de cuotas ARS", tipo: "ars", ancho: 19, total: true, valor: saldo("saldo") },
      { titulo: "Vencido ARS", tipo: "ars", ancho: 19, total: true, valor: saldo("vencido") },
      { titulo: "Mora ARS", tipo: "ars", ancho: 17, total: true, valor: saldo("mora") },
      { titulo: "Días de atraso", tipo: "entero", ancho: 10, soloExcel: true, valor: (p) => (p.estado === "vigente" ? p.plan.diasAtraso : null) },
    ],
    prestamos.filter((p) => en(p.fechaDesembolso, f)),
    (p) => p.id,
  );
}

function tablaCuotas(prestamos: PrestamoReporte[], hoy: Fecha, f: Filtros): Tabla {
  type C = ReturnType<typeof cuotasImpagas<PrestamoReporte>>[number];
  return armar<C>(
    "cuotas",
    [
      ...deQuien<C>((c) => c.prestamo),
      { titulo: "Cuota", tipo: "entero", ancho: 8, soloPantalla: true, valor: (c) => `${c.cuota.numero}/${c.prestamo.nCuotas}` },
      { titulo: "N° de cuota", tipo: "entero", ancho: 8, soloExcel: true, valor: (c) => c.cuota.numero },
      { titulo: "Cuotas totales", tipo: "entero", ancho: 10, soloExcel: true, valor: (c) => c.prestamo.nCuotas },
      { titulo: "Vencimiento", tipo: "fecha", ancho: 13, valor: (c) => c.cuota.vencimiento },
      {
        titulo: "Situación",
        tipo: "texto",
        ancho: 12,
        valor: (c) => (c.vencida ? "Vencida" : "Por vencer"),
        tono: (c) => (c.vencida ? c.prestamo.riesgo : "neutro"),
      },
      { titulo: "Días de atraso", tipo: "entero", ancho: 10, valor: (c) => (c.vencida ? c.cuota.diasAtraso : null) },
      { titulo: "Días para vencer", tipo: "entero", ancho: 10, valor: (c) => c.faltan },
      { titulo: "Importe de la cuota ARS", tipo: "ars", ancho: 19, total: true, valor: (c) => c.cuota.total },
      { titulo: "Saldo de la cuota ARS", tipo: "ars", ancho: 19, total: true, valor: (c) => c.cuota.saldo },
      { titulo: "Mora ARS", tipo: "ars", ancho: 17, total: true, valor: (c) => c.mora },
    ],
    cuotasImpagas(prestamos, hoy).filter(
      (c) => en(c.cuota.vencimiento, f) && (f.situacion === "todas" || c.vencida === (f.situacion === "vencidas")),
    ),
    (c) => c.cuota.id,
  );
}

function tablaMorosos(prestamos: PrestamoReporte[]): Tabla {
  type M = ReturnType<typeof morosos<PrestamoReporte>>[number];
  return armar<M>(
    "morosos",
    [
      { titulo: "Cliente", tipo: "texto", ancho: 28, valor: (m) => m.cliente.nombre, link: (m) => `/clientes/${m.cliente.id}` },
      { titulo: "Documento", tipo: "texto", ancho: 16, soloExcel: true, valor: (m) => formatearDocumento(m.cliente.documento) || null },
      { titulo: "Teléfono", tipo: "texto", ancho: 18, valor: (m) => m.cliente.telefono },
      { titulo: "Préstamos en mora", tipo: "texto", ancho: 24, valor: (m) => m.prestamos.map((p) => numeroPrestamo(p.numero)).join(", ") },
      { titulo: "Cuotas vencidas", tipo: "entero", ancho: 10, total: true, valor: (m) => m.cuotasVencidas },
      { titulo: "Días de atraso", tipo: "entero", ancho: 10, valor: (m) => m.diasAtraso },
      { titulo: "Riesgo", tipo: "texto", ancho: 14, valor: (m) => RIESGO[m.riesgo], tono: (m) => m.riesgo },
      { titulo: "Saldo vencido ARS", tipo: "ars", ancho: 19, total: true, valor: (m) => m.vencido },
      { titulo: "Mora ARS", tipo: "ars", ancho: 17, total: true, valor: (m) => m.mora },
      { titulo: "Deuda vencida ARS", tipo: "ars", ancho: 19, total: true, valor: (m) => m.total },
    ],
    morosos(prestamos),
    (m) => m.cliente.id,
  );
}

function tablaFinalizados(prestamos: PrestamoReporte[], f: Filtros): Tabla {
  return armar<PrestamoReporte>(
    "finalizados",
    [
      ...deQuien<PrestamoReporte>((p) => p),
      colEstado,
      { titulo: "Emisión", tipo: "fecha", ancho: 12, valor: (p) => p.fechaDesembolso },
      { titulo: "Cierre", tipo: "fecha", ancho: 12, valor: (p) => p.fechaCierre },
      { titulo: "Capital ARS", tipo: "ars", ancho: 19, total: true, valor: (p) => p.arsCapital },
      { titulo: "Prestado USDT", tipo: "usdt", ancho: 16, total: true, valor: (p) => p.usdtPrestado },
      { titulo: "Recuperado USDT", tipo: "usdt", ancho: 16, total: true, valor: (p) => p.recuperadoUsdt },
      { titulo: "Ganancia USDT", tipo: "usdt", ancho: 16, total: true, valor: (p) => resultadoFinalizado(p).ganancia },
      { titulo: "Costo sin recuperar USDT", tipo: "usdt", ancho: 16, total: true, valor: (p) => resultadoFinalizado(p).sinRecuperar },
    ],
    prestamos
      .filter((p) => finalizado(p) && en(p.fechaCierre, f))
      .sort((a, b) => (b.fechaCierre ?? "").localeCompare(a.fechaCierre ?? "") || b.numero - a.numero),
    (p) => p.id,
  );
}

export function armarTabla(vista: Vista, prestamos: PrestamoReporte[], hoy: Fecha, filtros: Filtros = SIN_FILTROS): Tabla {
  if (vista === "prestamos") return tablaPrestamos(prestamos, filtros);
  if (vista === "cuotas") return tablaCuotas(prestamos, hoy, filtros);
  if (vista === "morosos") return tablaMorosos(prestamos);
  return tablaFinalizados(prestamos, filtros);
}

export const hojaExcel = (t: Tabla): HojaExcel => ({
  nombre: VISTAS[t.vista].etiqueta,
  columnas: t.columnas.filter((c) => !c.soloPantalla),
  filas: t.filas.map((f) => f.celdas.filter((_, i) => !t.columnas[i]!.soloPantalla)),
});

type Parametros = Record<string, string | string[] | undefined>;

const FECHA = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const leerFecha = (v: unknown) => (typeof v === "string" && FECHA.test(v) ? v : null);

export const leerVista = (v: unknown): Vista | null => (typeof v === "string" && Object.hasOwn(VISTAS, v) ? (v as Vista) : null);

/** Filtros desde la URL; lo inválido o que no aplica a la vista se ignora. */
export function leerFiltros(vista: Vista, p: Parametros): Filtros {
  const conFecha = VISTAS[vista].fecha !== null;
  const s = p.situacion;
  return {
    desde: conFecha ? leerFecha(p.desde) : null,
    hasta: conFecha ? leerFecha(p.hasta) : null,
    situacion: vista === "cuotas" && typeof s === "string" && Object.hasOwn(SITUACIONES, s) ? (s as Situacion) : "todas",
  };
}

/** Parámetros de URL de una vista con sus filtros (la pantalla y la descarga usan los mismos). */
export function parametros(vista: Vista, f: Filtros): URLSearchParams {
  const sp = new URLSearchParams({ vista });
  if (f.situacion !== "todas") sp.set("situacion", f.situacion);
  if (f.desde) sp.set("desde", f.desde);
  if (f.hasta) sp.set("hasta", f.hasta);
  return sp;
}
