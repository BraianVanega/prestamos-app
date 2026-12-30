import Decimal from "decimal.js";
import { ChevronLeft, ChevronRight, Download } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Pestanas } from "@/components/app/pestanas";
import { BadgeRiesgo } from "@/components/app/riesgo";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cargarPrestamosReporte } from "@/db/reportes";
import { formatearFecha } from "@/lib/formato";
import { hoyArgentina } from "@/lib/hoy";
import { formatearArs, formatearTc, formatearUsdt } from "@/lib/numeros";
import {
  armarTabla,
  leerFiltros,
  leerVista,
  parametros,
  SIN_FILTROS,
  SITUACIONES,
  VISTAS,
  type Situacion,
  type Tono,
  type Vista,
} from "@/lib/reportes";
import type { Celda, TipoColumna } from "@/lib/xlsx";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Reportes · Cierre & Reparto" };

const POR_PAGINA = 50;

const VACIO: Record<Vista, string> = {
  prestamos: "No hay préstamos para mostrar.",
  cuotas: "No hay cuotas impagas para mostrar.",
  morosos: "Ningún cliente en mora.",
  finalizados: "No hay préstamos finalizados para mostrar.",
};

const NOTA: Record<Vista, string> = {
  prestamos: "Saldo, vencido y mora son solo de los préstamos vigentes. La mora no está incluida en el saldo.",
  cuotas: "Cuotas impagas de préstamos vigentes. La mora no está incluida en el saldo.",
  morosos: "Clientes con al menos una cuota vencida. Deuda vencida = saldo vencido + mora.",
  finalizados: "Los castigados figuran como Pérdida. En un cancelado, el costo sin recuperar puede ser efectivo todavía sin convertir.",
};

export default async function ReportesPage({ searchParams }: PageProps<"/reportes">) {
  const params = await searchParams;
  const vista = leerVista(params.vista) ?? "prestamos";
  const filtros = leerFiltros(vista, params);
  const paginaPedida = typeof params.pagina === "string" ? Number.parseInt(params.pagina, 10) || 1 : 1;

  const hoy = hoyArgentina();
  const prestamos = await cargarPrestamosReporte(hoy);
  const tabla = armarTabla(vista, prestamos, hoy, filtros);

  const paginas = Math.max(1, Math.ceil(tabla.filas.length / POR_PAGINA));
  const pagina = Math.min(Math.max(1, paginaPedida), paginas);
  const filas = tabla.filas.slice((pagina - 1) * POR_PAGINA, pagina * POR_PAGINA);
  const columnas = tabla.columnas.map((c, i) => ({ ...c, i })).filter((c) => !c.soloExcel);

  const query = parametros(vista, filtros);
  const hrefPagina = (n: number) => {
    const sp = new URLSearchParams(query);
    if (n > 1) sp.set("pagina", String(n));
    return `/reportes?${sp}`;
  };
  const fecha = VISTAS[vista].fecha;
  const filtrado = Boolean(filtros.desde || filtros.hasta);

  return (
    <section className="flex flex-col gap-margin">
      <div className="flex flex-wrap items-center gap-gutter">
        <div className="flex flex-col">
          <h1 className="text-headline-xl text-foreground">Reportes</h1>
          <span className="text-body-sm text-muted-foreground">
            Al <span className="font-mono tabular-nums">{formatearFecha(hoy)}</span>
          </span>
        </div>
        {/* Descargas: <a> y no <Link>, para que Next no las precargue. */}
        <div className="flex flex-wrap gap-space-sm sm:ml-auto">
          <a href="/reportes/excel" download className={cn(buttonVariants({ variant: "outline" }))}>
            <Download aria-hidden />
            Descargar todo
          </a>
          <a href={`/reportes/excel?${query}`} download className={cn(buttonVariants())}>
            <Download aria-hidden />
            Descargar esta tabla
          </a>
        </div>
      </div>

      <Pestanas
        etiqueta="Reportes"
        items={(Object.keys(VISTAS) as Vista[]).map((v) => ({
          etiqueta: VISTAS[v].etiqueta,
          cantidad: armarTabla(v, prestamos, hoy).filas.length,
          href: `/reportes?${parametros(v, SIN_FILTROS)}`,
          activa: v === vista,
        }))}
      />

      {fecha && (
        <div className="flex flex-wrap items-center gap-gutter">
          {vista === "cuotas" && (
            <Pestanas
              etiqueta="Situación de la cuota"
              items={(Object.keys(SITUACIONES) as Situacion[]).map((situacion) => ({
                etiqueta: SITUACIONES[situacion],
                cantidad: armarTabla("cuotas", prestamos, hoy, { ...filtros, situacion }).filas.length,
                href: `/reportes?${parametros("cuotas", { ...filtros, situacion })}`,
                activa: situacion === filtros.situacion,
              }))}
            />
          )}
          <form key={query.toString()} action="/reportes" className="flex flex-wrap items-center gap-space-sm text-body-sm text-muted-foreground">
            <input type="hidden" name="vista" value={vista} />
            {filtros.situacion !== "todas" && <input type="hidden" name="situacion" value={filtros.situacion} />}
            <label className="flex items-center gap-space-sm">
              {fecha} desde
              <Input name="desde" type="date" defaultValue={filtros.desde ?? ""} className="w-40 bg-card font-mono tabular-nums" />
            </label>
            <label className="flex items-center gap-space-sm">
              hasta
              <Input name="hasta" type="date" defaultValue={filtros.hasta ?? ""} className="w-40 bg-card font-mono tabular-nums" />
            </label>
            <Button type="submit" variant="outline">
              Filtrar
            </Button>
            {filtrado && (
              <Link
                href={`/reportes?${parametros(vista, { ...filtros, desde: null, hasta: null })}`}
                className={buttonVariants({ variant: "ghost" })}
              >
                Limpiar fechas
              </Link>
            )}
          </form>
        </div>
      )}

      <div className="overflow-hidden rounded-lg border border-border bg-card">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse">
            <thead className="border-b border-border bg-muted">
              <tr>
                {columnas.map((c) => (
                  <th
                    key={c.titulo}
                    className={cn("px-space-sm py-space-sm align-bottom text-label text-muted-foreground first:pl-space-md last:pr-space-md", esNumero(c.tipo) ? "text-right" : "text-left")}
                  >
                    {c.titulo}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {filas.map((f) => (
                <tr key={f.id} className="border-b border-border/60 transition-colors last:border-b-0 hover:bg-primary/4">
                  {columnas.map((c) => (
                    <td key={c.titulo} className={cn(claseCelda(c.tipo), c.titulo === "Préstamos en mora" && "min-w-40 whitespace-normal")}>
                      <Valor celda={f.celdas[c.i] ?? null} tipo={c.tipo} titulo={c.titulo} link={f.links[c.i]} tono={f.tonos[c.i]} />
                    </td>
                  ))}
                </tr>
              ))}
              {filas.length === 0 && (
                <tr>
                  <td colSpan={columnas.length} className="px-space-md py-margin-panel text-center text-body-lg text-muted-foreground">
                    {VACIO[vista]}
                  </td>
                </tr>
              )}
            </tbody>
            {filas.length > 0 && (
              <tfoot className="border-t border-border bg-muted font-medium">
                <tr>
                  {columnas.map((c, n) => (
                    <td key={c.titulo} className={claseCelda(c.tipo)}>
                      {c.total
                        ? formatear(tabla.filas.reduce((s, f) => s.plus(f.celdas[c.i] ?? 0), new Decimal(0)), c.tipo)
                        : n === 0 && "Total"}
                    </td>
                  ))}
                </tr>
              </tfoot>
            )}
          </table>
        </div>
        <div className="flex flex-wrap items-center gap-x-margin gap-y-space-sm border-t border-border px-space-md py-space-sm text-body-sm text-muted-foreground">
          <span>{NOTA[vista]} El Excel trae más columnas.</span>
          {paginas > 1 && (
            <nav aria-label="Páginas" className="ml-auto flex items-center gap-space-xs">
              <Link
                href={hrefPagina(pagina - 1)}
                aria-disabled={pagina === 1}
                aria-label="Página anterior"
                className={cn(buttonVariants({ variant: "ghost", size: "icon-sm" }), pagina === 1 && "pointer-events-none opacity-40")}
              >
                <ChevronLeft aria-hidden />
              </Link>
              <span className="font-mono tabular-nums">
                {pagina} / {paginas}
              </span>
              <Link
                href={hrefPagina(pagina + 1)}
                aria-disabled={pagina === paginas}
                aria-label="Página siguiente"
                className={cn(buttonVariants({ variant: "ghost", size: "icon-sm" }), pagina === paginas && "pointer-events-none opacity-40")}
              >
                <ChevronRight aria-hidden />
              </Link>
            </nav>
          )}
        </div>
      </div>
    </section>
  );
}

const esNumero = (t: TipoColumna) => t !== "texto" && t !== "fecha";

const claseCelda = (t: TipoColumna) =>
  cn(
    "px-space-sm py-space-sm whitespace-nowrap first:pl-space-md last:pr-space-md",
    t === "texto" ? "text-body-md" : "font-mono text-data-cell tabular-nums",
    esNumero(t) && "text-right",
  );

function formatear(v: Celda, tipo: TipoColumna): string {
  if (v === null) return "—";
  if (tipo === "ars") return `$ ${formatearArs(v)}`;
  if (tipo === "usdt") return formatearUsdt(v);
  if (tipo === "tc") return formatearTc(v);
  if (tipo === "fecha") return formatearFecha(String(v));
  return String(v);
}

function Valor({ celda, tipo, titulo, link, tono }: { celda: Celda; tipo: TipoColumna; titulo: string; link?: string; tono?: Tono }) {
  const texto = formatear(celda, tipo);
  if (tono === "neutro" || tono === "perdida") {
    return (
      <span
        className={cn(
          "inline-flex items-center rounded-full px-space-md py-space-2xs text-badge-label",
          tono === "perdida" ? "bg-danger-soft text-danger" : "bg-accent text-muted-foreground",
        )}
      >
        {texto}
      </span>
    );
  }
  if (tono) return <BadgeRiesgo nivel={tono}>{texto}</BadgeRiesgo>;
  // Los N° de préstamo son números aunque la columna sea de texto.
  const numerico = titulo.includes("réstamo") || titulo === "Teléfono";
  const clase = numerico ? "font-mono tabular-nums" : undefined;
  if (link) {
    return (
      <Link href={link} className={cn("font-medium text-link hover:underline", clase)}>
        {texto}
      </Link>
    );
  }
  return <span className={cn(clase, celda === null && "text-muted-foreground")}>{texto}</span>;
}
