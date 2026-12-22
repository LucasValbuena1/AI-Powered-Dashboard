import { z } from "zod";
import { answerChat } from "@/lib/chat/answer";

const MAX_CHARS = 500;
const Body = z.object({
  message: z.string().trim().min(1, "Escribe una pregunta.").max(MAX_CHARS, `La pregunta admite máximo ${MAX_CHARS} caracteres.`),
  context: z.object({ from: z.string().max(30), to: z.string().max(30), tab: z.string().max(40) }).optional(),
  previous: z.object({ tool: z.string().max(40), args: z.record(z.string(), z.unknown()) }).optional(),
});

const fail = (error: string, status: number) => Response.json({ error }, { status });

export async function POST(request: Request) {
  try {
    const raw = await request.text();
    if (raw.length > 10_000) return fail("La solicitud es demasiado grande.", 413);
    let json: unknown;
    try {
      json = JSON.parse(raw);
    } catch {
      return fail("La solicitud no es un JSON válido.", 400);
    }
    const body = Body.safeParse(json);
    if (!body.success) return fail(body.error.issues.find((i) => i.path[0] === "message" && i.code !== "invalid_type")?.message ?? "La solicitud no tiene el formato esperado.", 400);
    return Response.json(await answerChat(body.data));
  } catch {
    return fail("Ocurrió un error al responder. Intenta de nuevo.", 500);
  }
}
