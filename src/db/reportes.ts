import "server-only";
import Decimal from "decimal.js";
import { and, eq, gt, inArray, notInArray } from "drizzle-orm";
import { db as dbGlobal, type Tx } from "./index";
import { cargarResumenPrestamos, type ResumenPrestamo } from "./resumen-prestamos";
import { anulaciones, cargos, clientes, cuotas, imputaciones, pagos, prestamos } from "./schema";
import { cargosDeCuota } from "@/engine/estado-prestamo";
import type { Fecha } from "@/engine/fechas";
import { moraACargar } from "@/engine/mora";

export interface PrestamoReporte extends ResumenPrestamo {
  cliente: ResumenPrestamo["cliente"] & { telefono: string | null };
  arsInteres: Decimal;
  vencimientoFinal: Fecha;
  fechaCierre: Fecha | null;
  /** Mora impaga por cuota a la fecha: la ya cargada más la que corresponde cargar (solo vigentes). */
  moraPorCuota: Map<string, Decimal>;
}

/**
 * Préstamos (sin los anulados, que son versiones anteriores) con lo que
 * necesitan los reportes. Saldos, atraso y recupero salen del mismo resumen que
 * usan el listado y el Inicio; la mora sigue la regla de la ficha.
 */
export async function cargarPrestamosReporte(hoy: Fecha, l: typeof dbGlobal | Tx = dbGlobal): Promise<PrestamoReporte[]> {
  const resumen = (await cargarResumenPrestamos(hoy, l)).filter((p) => p.estado !== "anulado").sort((a, b) => b.numero - a.numero);
  if (resumen.length === 0) return [];
  const vigentes = resumen.filter((p) => p.estado === "vigente").map((p) => p.id);

  const anulados = (entidad: string) => l.select({ id: anulaciones.entidadId }).from(anulaciones).where(eq(anulaciones.entidad, entidad));
  const [extra, plan, filasCargos, imputado, cargosAnulados] = await Promise.all([
    l
      .select({
        id: prestamos.id,
        telefono: clientes.telefono,
        arsInteres: prestamos.arsInteresPactado,
        vencimientoFinal: prestamos.vencimientoFinal,
        fechaCierre: prestamos.fechaCierre,
        moraPct: prestamos.moraPct,
        diasGracia: prestamos.diasGracia,
      })
      .from(prestamos)
      .innerJoin(clientes, eq(clientes.id, prestamos.clienteId)),
    // Solo hace falta el plan de los préstamos que pueden generar mora.
    l
      .select({ id: cuotas.id, prestamoId: cuotas.prestamoId, vencimiento: cuotas.vencimiento, arsCapital: cuotas.arsCapital })
      .from(cuotas)
      .innerJoin(prestamos, eq(prestamos.id, cuotas.prestamoId))
      .where(and(inArray(cuotas.prestamoId, vigentes), gt(prestamos.moraPct, "0"))),
    l.select({ id: cargos.id, cuotaId: cargos.cuotaId, tipo: cargos.tipo, ars: cargos.ars }).from(cargos).where(inArray(cargos.prestamoId, vigentes)),
    l
      .select({ cuotaId: imputaciones.cuotaId, concepto: imputaciones.concepto, ars: imputaciones.ars, fecha: pagos.fecha })
      .from(imputaciones)
      .innerJoin(pagos, eq(pagos.id, imputaciones.pagoId))
      .where(
        and(
          inArray(imputaciones.prestamoId, vigentes),
          inArray(imputaciones.concepto, ["capital", "mora"]),
          notInArray(imputaciones.pagoId, anulados("pagos")),
        ),
      ),
    anulados("cargos"),
  ]);

  const agrupar = <T>(xs: T[], clave: (x: T) => string | null) => {
    const m = new Map<string, T[]>();
    for (const x of xs) {
      const k = clave(x);
      if (!k) continue;
      const lista = m.get(k);
      if (lista) lista.push(x);
      else m.set(k, [x]);
    }
    return m;
  };
  const sumar = (xs: { ars: string }[]) => xs.reduce((s, x) => s.plus(x.ars), new Decimal(0));
  const cargoAnulado = new Set(cargosAnulados.map((c) => c.id));
  const cargosPor = agrupar(filasCargos, (c) => c.cuotaId);
  const imputadoPor = agrupar(imputado, (i) => i.cuotaId);
  const planPor = agrupar(plan, (c) => c.prestamoId);
  const extraPor = new Map(extra.map((e) => [e.id, e]));

  return resumen.map((p) => {
    const e = extraPor.get(p.id)!;
    const moraPorCuota = new Map<string, Decimal>();
    if (p.estado === "vigente") {
      const agregar = (cuotaId: string, ars: Decimal) => {
        if (ars.gt(0)) moraPorCuota.set(cuotaId, (moraPorCuota.get(cuotaId) ?? new Decimal(0)).plus(ars));
      };
      for (const c of p.plan.cuotas) {
        const cargado = sumar((cargosPor.get(c.id) ?? []).filter((x) => !cargoAnulado.has(x.id)));
        const pagado = sumar((imputadoPor.get(c.id) ?? []).filter((i) => i.concepto === "mora"));
        agregar(c.id, cargosDeCuota(cargado, pagado).mora);
      }
      const aCargar = moraACargar({
        fecha: hoy,
        moraPct: e.moraPct,
        diasGracia: e.diasGracia,
        cuotas: (planPor.get(p.id) ?? []).map((c) => ({
          cuotaId: c.id,
          vencimiento: c.vencimiento,
          arsCapital: c.arsCapital,
          pagosCapital: (imputadoPor.get(c.id) ?? []).filter((i) => i.concepto === "capital"),
          tieneMora: (cargosPor.get(c.id) ?? []).some((x) => x.tipo === "mora"),
        })),
      });
      for (const m of aCargar) agregar(m.cuotaId, m.ars);
    }
    return {
      ...p,
      cliente: { ...p.cliente, telefono: e.telefono },
      arsInteres: new Decimal(e.arsInteres),
      vencimientoFinal: e.vencimientoFinal,
      fechaCierre: e.fechaCierre,
      moraPorCuota,
    };
  });
}
