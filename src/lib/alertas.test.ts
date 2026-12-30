import Decimal from "decimal.js";
import { describe, expect, it } from "vitest";
import { mailAvisoVencimiento, type DatosAvisoVencimiento } from "./alertas";

const base: DatosAvisoVencimiento = {
  prestamoId: "p1",
  prestamoNumero: 12,
  nCuotas: 6,
  cliente: "Juan Pérez",
  cuotaNumero: 3,
  vencimiento: "2026-12-10",
  saldo: new Decimal("150000"),
  total: new Decimal("150000"),
  dias: 3,
  url: "https://app.example/prestamos/p1",
};

describe("mailAvisoVencimiento", () => {
  it("nombra cuota, préstamo, cliente, monto y fecha", () => {
    const m = mailAvisoVencimiento(base);
    expect(m.asunto).toBe("Vence en 3 días: cuota 3/6 de Juan Pérez · $ 150.000,00");
    expect(m.texto).toBe(
      "La cuota 3/6 del préstamo N° 12 de Juan Pérez vence en 3 días, el 10/12/2026.\n" +
        "Falta cobrar $ 150.000,00.\n\nVer préstamo: https://app.example/prestamos/p1",
    );
    expect(m.html).toContain('<a href="https://app.example/prestamos/p1">Ver préstamo N° 12</a>');
  });

  it("aclara el pago parcial y omite el link si no hay URL", () => {
    const m = mailAvisoVencimiento({ ...base, saldo: new Decimal("50000.5"), url: null });
    expect(m.texto).toBe(
      "La cuota 3/6 del préstamo N° 12 de Juan Pérez vence en 3 días, el 10/12/2026.\n" +
        "Falta cobrar $ 50.000,50 (de $ 150.000,00; ya tiene un pago parcial).",
    );
    expect(m.html).not.toContain("<a");
  });

  it("escapa el nombre del cliente en el HTML", () => {
    expect(mailAvisoVencimiento({ ...base, cliente: "A<b>" }).html).toContain("A&lt;b&gt;");
  });
});
