import type Decimal from "decimal.js";
import type { Fecha } from "@/engine/fechas";
import { formatearFecha } from "./formato";
import { formatearArs } from "./numeros";

export interface DatosAvisoVencimiento {
  prestamoId: string;
  prestamoNumero: number;
  nCuotas: number;
  cliente: string;
  cuotaNumero: number;
  vencimiento: Fecha;
  /** Lo que falta pagar de la cuota (capital + interés, sin mora). */
  saldo: Decimal;
  /** Total de la cuota, para aclarar si ya tiene un pago parcial. */
  total: Decimal;
  dias: number;
  /** URL absoluta de la ficha del préstamo, si se conoce la de la app. */
  url: string | null;
}

export interface Mail {
  asunto: string;
  texto: string;
  html: string;
}

const escapar = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Mail de aviso: "la cuota X del préstamo N° Y de Z por $ W vence en N días". */
export function mailAvisoVencimiento(d: DatosAvisoVencimiento): Mail {
  const monto = `$ ${formatearArs(d.saldo)}`;
  const fecha = formatearFecha(d.vencimiento);
  const cuota = `${d.cuotaNumero}/${d.nCuotas}`;
  const enDias = d.dias === 1 ? "mañana" : `en ${d.dias} días`;
  const parcial = !d.saldo.eq(d.total) ? ` (de $ ${formatearArs(d.total)}; ya tiene un pago parcial)` : "";

  const asunto = `Vence ${enDias}: cuota ${cuota} de ${d.cliente} · ${monto}`;
  const lineas = [
    `La cuota ${cuota} del préstamo N° ${d.prestamoNumero} de ${d.cliente} vence ${enDias}, el ${fecha}.`,
    `Falta cobrar ${monto}${parcial}.`,
  ];
  const texto = [...lineas, ...(d.url ? ["", `Ver préstamo: ${d.url}`] : [])].join("\n");
  const html = [
    ...lineas.map((l) => `<p>${escapar(l)}</p>`),
    ...(d.url ? [`<p><a href="${escapar(d.url)}">Ver préstamo N° ${d.prestamoNumero}</a></p>`] : []),
  ].join("\n");
  return { asunto, texto, html };
}
