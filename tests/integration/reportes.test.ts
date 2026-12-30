/** Datos de los reportes contra la base real (siempre ROLLBACK). */
import Decimal from "decimal.js";
import { eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { db, type Tx } from "@/db";
import { insertarPrestamo } from "@/db/alta-prestamo";
import { anular } from "@/db/anulaciones";
import { cargarDeudaCliente, insertarPago } from "@/db/registrar-pago";
import { cargarPrestamosReporte } from "@/db/reportes";
import { clientes, participantes, usuarios } from "@/db/schema";
import { deudasAFecha, distribuirFifo } from "@/engine/pago";

class Rollback extends Error {}

async function enRollback(fn: (tx: Tx) => Promise<void>) {
  try {
    await db.transaction(async (tx) => {
      await fn(tx);
      await tx.execute(sql`set constraints all immediate`);
      throw new Rollback();
    });
  } catch (e) {
    if (!(e instanceof Rollback)) throw e;
    return;
  }
  throw new Error("La transacción no terminó en ROLLBACK");
}

describe("cargarPrestamosReporte", () => {
  it("la mora coincide con la que se cobraría al registrar un pago ese día", async () => {
    await enRollback(async (tx) => {
      const [u] = await tx.insert(usuarios).values({ email: `test-${crypto.randomUUID()}@test.local`, nombre: "Test" }).returning();
      await tx.execute(sql`select set_config('app.usuario_id', ${u!.id}, true)`);
      const [c] = await tx.insert(clientes).values({ nombre: "Cliente reporte", telefono: "11 5555-0000", creadoPor: u!.id }).returning();
      let [soc] = await tx.select().from(participantes).where(eq(participantes.tipo, "sociedad"));
      soc ??= (await tx.insert(participantes).values({ nombre: "Sociedad", tipo: "sociedad" }).returning())[0];
      const { id } = await insertarPrestamo(
        tx,
        {
          clienteId: c!.id,
          fechaDesembolso: "2026-01-01",
          arsCapital: new Decimal("100000"),
          tcEntrada: new Decimal("1600"),
          tasaMensualPct: new Decimal("10"),
          tasaTotalPct: new Decimal("20"),
          frecuencia: "mes",
          nCuotas: 2,
          moraPct: new Decimal("20"),
          diasGracia: 5,
          notas: null,
        },
        { usuarioId: u!.id, sociedadId: soc!.id },
      );
      const leer = async (hoy: string) => (await cargarPrestamosReporte(hoy, tx)).find((p) => p.id === id)!;
      const mora = async (hoy: string) => [...(await leer(hoy)).moraPorCuota.values()].map((m) => m.toFixed(2));
      const moraDelPago = async (fecha: string) =>
        deudasAFecha(await cargarDeudaCliente(tx, c!.id), fecha)
          .deudas.filter((d) => d.mora.gt(0))
          .map((d) => d.mora.toFixed(2));

      expect((await leer("2026-01-15")).cliente.telefono).toBe("11 5555-0000");
      expect(await mora("2026-02-06")).toEqual([]); // dentro de la gracia
      expect(await mora("2026-02-07")).toEqual(["10000.00"]); // 20% de 50.000
      expect(await mora("2026-02-07")).toEqual(await moraDelPago("2026-02-07"));

      const pagar = async (fecha: string, ars: string) => {
        const { deudas } = deudasAFecha(await cargarDeudaCliente(tx, c!.id), fecha);
        const { pagoId } = await insertarPago(
          tx,
          {
            clienteId: c!.id,
            fecha,
            tipo: "transferencia",
            ars: new Decimal(ars),
            tcSalida: new Decimal("1500"),
            metodo: "Banco",
            notas: null,
            montos: distribuirFifo(ars, deudas),
            usarSaldo: false,
            descuentos: new Map(),
            motivoDescuento: null,
          },
          { usuarioId: u!.id },
        );
        return pagoId!;
      };
      const pago = await pagar("2026-02-10", "4000");
      expect(await mora("2026-02-10")).toEqual(await moraDelPago("2026-02-10"));
      await anular(tx, "pagos", { id: pago, motivo: "Duplicado" }, { usuarioId: u!.id, hoy: "2026-02-10" });
      expect(await mora("2026-02-10")).toEqual(await moraDelPago("2026-02-10"));
    });
  });
});
