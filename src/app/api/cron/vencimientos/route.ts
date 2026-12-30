import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { cargarResumenPrestamos } from "@/db/resumen-prestamos";
import { usuarios } from "@/db/schema";
import { cuotasPorVencer, DIAS_AVISO_VENCIMIENTO } from "@/engine/alertas";
import { mailAvisoVencimiento } from "@/lib/alertas";
import { hoyArgentina } from "@/lib/hoy";
import { enviarMail } from "@/lib/mail";

/** URL pública de la app para el link a la ficha (APP_URL o el dominio de producción de Vercel). */
function urlApp(): string | null {
  if (process.env.APP_URL) return process.env.APP_URL.replace(/\/$/, "");
  const prod = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  return prod ? `https://${prod}` : null;
}

/**
 * Cron diario (vercel.json): un mail a cada admin activo por cada cuota impaga
 * de un préstamo vigente que vence en DIAS_AVISO_VENCIMIENTO días.
 */
export async function GET(request: Request) {
  const secreto = process.env.CRON_SECRET;
  if (!secreto || request.headers.get("authorization") !== `Bearer ${secreto}`) {
    return new Response("No autorizado", { status: 401 });
  }

  const hoy = hoyArgentina();
  const [resumen, admins] = await Promise.all([
    cargarResumenPrestamos(hoy),
    db
      .select({ email: usuarios.email })
      .from(usuarios)
      .where(and(eq(usuarios.rol, "admin"), eq(usuarios.activo, true))),
  ]);
  const para = admins.map((a) => a.email);
  const avisos = cuotasPorVencer(
    resumen.map((p) => ({ estado: p.estado, cuotas: p.plan.cuotas, datos: p })),
    hoy,
  );
  if (para.length === 0 || avisos.length === 0) return Response.json({ hoy, enviados: 0 });

  const base = urlApp();
  const errores: string[] = [];
  let enviados = 0;
  for (const { datos: p, cuota } of avisos) {
    const mail = mailAvisoVencimiento({
      prestamoId: p.id,
      prestamoNumero: p.numero,
      nCuotas: p.nCuotas,
      cliente: p.cliente.nombre,
      cuotaNumero: cuota.numero,
      vencimiento: cuota.vencimiento,
      saldo: cuota.saldo,
      total: cuota.total,
      dias: DIAS_AVISO_VENCIMIENTO,
      url: base ? `${base}/prestamos/${p.id}` : null,
    });
    try {
      await enviarMail(para, mail, `vencimiento-${cuota.id}-${hoy}`);
      enviados++;
    } catch (e) {
      errores.push(`Cuota ${cuota.id}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  if (errores.length) console.error("Avisos de vencimiento con errores", errores);
  return Response.json({ hoy, enviados, errores }, { status: errores.length ? 500 : 200 });
}
