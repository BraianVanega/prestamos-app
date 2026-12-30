import Decimal from "decimal.js";
import { peorRiesgo } from "./overview";
import type { CuotaEstado, NivelRiesgo } from "./estado-prestamo";
import { diasEntre, type Fecha } from "./fechas";

export interface PrestamoParaReporte {
  id: string;
  estado: string;
  riesgo: NivelRiesgo;
  cliente: { id: string };
  usdtPrestado: Decimal;
  recuperadoUsdt: Decimal;
  plan: { cuotas: CuotaEstado[]; diasAtraso: number; saldoArs: Decimal };
  /** Mora impaga por cuota a la fecha del reporte: la ya cargada más la que corresponde cargar. */
  moraPorCuota: ReadonlyMap<string, Decimal>;
}

const sumar = (xs: Decimal[]) => xs.reduce((s, x) => s.plus(x), new Decimal(0));

/** Moroso = en mora: préstamo vigente con al menos una cuota vencida impaga. */
export const enMora = (p: Pick<PrestamoParaReporte, "estado"> & { plan: { diasAtraso: number } }) =>
  p.estado === "vigente" && p.plan.diasAtraso > 0;

/** Finalizados: los cancelados y los castigados (estos últimos, como pérdida). */
export const finalizado = (p: Pick<PrestamoParaReporte, "estado">) => p.estado === "cancelado" || p.estado === "castigado";

export interface FilaCuota<P> {
  prestamo: P;
  cuota: CuotaEstado;
  vencida: boolean;
  /** Días que faltan para el vencimiento (0 = hoy); null si ya venció. */
  faltan: number | null;
  /** Mora impaga de la cuota; no forma parte de `cuota.saldo`. */
  mora: Decimal;
}

/** Cuotas impagas de los préstamos vigentes, la más vieja primero. La que vence hoy está por vencer. */
export function cuotasImpagas<P extends PrestamoParaReporte>(prestamos: P[], hoy: Fecha): FilaCuota<P>[] {
  return prestamos
    .filter((p) => p.estado === "vigente")
    .flatMap((prestamo) =>
      prestamo.plan.cuotas
        .filter((c) => !c.pagada)
        .map((cuota) => {
          const dias = diasEntre(hoy, cuota.vencimiento);
          return {
            prestamo,
            cuota,
            vencida: dias < 0,
            faltan: dias < 0 ? null : dias,
            mora: prestamo.moraPorCuota.get(cuota.id) ?? new Decimal(0),
          };
        }),
    )
    .sort((a, b) => (a.cuota.vencimiento < b.cuota.vencimiento ? -1 : a.cuota.vencimiento > b.cuota.vencimiento ? 1 : a.cuota.numero - b.cuota.numero));
}

export interface SaldosPrestamo {
  /** Capital + interés impago de todo el plan. */
  saldo: Decimal;
  /** Parte del saldo que ya venció. */
  vencido: Decimal;
  mora: Decimal;
}

/** Lo que debe el cliente por el préstamo; null si no está vigente (no hay deuda por cobrar). */
export function saldosPrestamo(p: PrestamoParaReporte): SaldosPrestamo | null {
  if (p.estado !== "vigente") return null;
  return {
    saldo: p.plan.saldoArs,
    vencido: sumar(p.plan.cuotas.filter((c) => c.situacion === "vencida").map((c) => c.saldo)),
    mora: sumar([...p.moraPorCuota.values()]),
  };
}

export interface Moroso<P> {
  cliente: P extends { cliente: infer C } ? C : never;
  /** Sus préstamos en mora. */
  prestamos: P[];
  cuotasVencidas: number;
  /** Atraso de la cuota impaga más vieja. */
  diasAtraso: number;
  riesgo: NivelRiesgo;
  /** Capital + interés de las cuotas vencidas, sin mora. */
  vencido: Decimal;
  /** Mora impaga de sus préstamos en mora. */
  mora: Decimal;
  /** Vencido + mora. */
  total: Decimal;
}

/** Deuda vencida agrupada por cliente, el de mayor atraso primero. */
export function morosos<P extends PrestamoParaReporte>(prestamos: P[]): Moroso<P>[] {
  const porCliente = new Map<string, P[]>();
  for (const p of prestamos.filter(enMora)) porCliente.set(p.cliente.id, [...(porCliente.get(p.cliente.id) ?? []), p]);

  return [...porCliente.values()]
    .map((suyos): Moroso<P> => {
      const saldos = suyos.map((p) => saldosPrestamo(p)!);
      const vencido = sumar(saldos.map((s) => s.vencido));
      const mora = sumar(saldos.map((s) => s.mora));
      return {
        cliente: suyos[0]!.cliente as Moroso<P>["cliente"],
        prestamos: suyos,
        cuotasVencidas: suyos.flatMap((p) => p.plan.cuotas).filter((c) => c.situacion === "vencida").length,
        diasAtraso: Math.max(...suyos.map((p) => p.plan.diasAtraso)),
        riesgo: peorRiesgo(suyos.map((p) => p.riesgo)),
        vencido,
        mora,
        total: vencido.plus(mora),
      };
    })
    .sort((a, b) => b.diasAtraso - a.diasAtraso || b.total.cmp(a.total));
}

/**
 * Resultado en USDT de un préstamo finalizado: ganancia sobre el costo o costo
 * que no volvió. En un castigado lo no recuperado es la pérdida; en un cancelado
 * puede ser efectivo todavía sin convertir.
 */
export function resultadoFinalizado(p: Pick<PrestamoParaReporte, "usdtPrestado" | "recuperadoUsdt">): {
  ganancia: Decimal;
  sinRecuperar: Decimal;
} {
  const dif = p.recuperadoUsdt.minus(p.usdtPrestado);
  return { ganancia: Decimal.max(dif, 0), sinRecuperar: Decimal.max(dif.neg(), 0) };
}
