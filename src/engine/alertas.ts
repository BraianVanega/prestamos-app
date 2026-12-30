import type { CuotaEstado } from "./estado-prestamo";
import { diasEntre, type Fecha } from "./fechas";

/** Con cuántos días de anticipación se avisa un vencimiento. */
export const DIAS_AVISO_VENCIMIENTO = 3;

export interface PrestamoParaAviso<T> {
  estado: string;
  cuotas: CuotaEstado[];
  /** Datos del préstamo que viajan tal cual al aviso (N°, cliente…). */
  datos: T;
}

export interface AvisoVencimiento<T> {
  datos: T;
  cuota: CuotaEstado;
}

/**
 * Cuotas impagas (total o parcialmente) de préstamos vigentes que vencen
 * exactamente dentro de `dias` días desde `hoy`. Ordenadas por N° de cuota
 * dentro de cada préstamo, en el orden en que llegan los préstamos.
 */
export function cuotasPorVencer<T>(
  prestamos: PrestamoParaAviso<T>[],
  hoy: Fecha,
  dias: number = DIAS_AVISO_VENCIMIENTO,
): AvisoVencimiento<T>[] {
  return prestamos
    .filter((p) => p.estado === "vigente")
    .flatMap((p) =>
      [...p.cuotas]
        .sort((a, b) => a.numero - b.numero)
        .filter((c) => !c.pagada && diasEntre(hoy, c.vencimiento) === dias)
        .map((cuota) => ({ datos: p.datos, cuota })),
    );
}
