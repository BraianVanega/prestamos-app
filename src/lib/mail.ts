import "server-only";
import type { Mail } from "./alertas";

/** Sin dominio verificado en Resend solo se puede mandar desde este remitente (y solo a la casilla de la cuenta). */
const REMITENTE_PRUEBA = "Cierre & Reparto <onboarding@resend.dev>";

/**
 * Manda un mail por la API de Resend. `idempotencia` evita duplicados si el
 * envío se reintenta (Resend la recuerda 24 h).
 */
export async function enviarMail(para: string[], mail: Mail, idempotencia: string): Promise<void> {
  const clave = process.env.RESEND_API_KEY;
  if (!clave) throw new Error("Falta RESEND_API_KEY");
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${clave}`,
      "Content-Type": "application/json",
      "Idempotency-Key": idempotencia,
    },
    body: JSON.stringify({
      from: process.env.MAIL_REMITENTE || REMITENTE_PRUEBA,
      to: para,
      subject: mail.asunto,
      text: mail.texto,
      html: mail.html,
    }),
  });
  if (!res.ok) throw new Error(`Resend respondió ${res.status}: ${await res.text()}`);
}
