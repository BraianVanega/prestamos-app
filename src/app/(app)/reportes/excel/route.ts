import type { NextRequest } from "next/server";
import { cargarPrestamosReporte } from "@/db/reportes";
import { usuarioActual } from "@/lib/auth";
import { hoyArgentina } from "@/lib/hoy";
import { armarTabla, hojaExcel, leerFiltros, leerVista, VISTAS, type Vista } from "@/lib/reportes";
import { crearExcel } from "@/lib/xlsx";

/** Descarga: `?vista=` (con sus filtros) baja esa tabla; sin vista, todas en un archivo con una hoja por tabla. */
export async function GET(request: NextRequest) {
  // El layout no corre en las rutas: la sesión se verifica acá.
  await usuarioActual();

  const params = Object.fromEntries(request.nextUrl.searchParams);
  const vista = leerVista(params.vista);
  const hoy = hoyArgentina();
  const prestamos = await cargarPrestamosReporte(hoy);
  const tablas = vista
    ? [armarTabla(vista, prestamos, hoy, leerFiltros(vista, params))]
    : (Object.keys(VISTAS) as Vista[]).map((v) => armarTabla(v, prestamos, hoy));

  return new Response(crearExcel(tablas.map(hojaExcel)), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${vista ?? "reportes"}-${hoy}.xlsx"`,
      "Cache-Control": "private, no-store",
    },
  });
}
