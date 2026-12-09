import { AiModelError, MAX_PDF_BYTES } from "./gemini.ts";

export interface ExtractedPdfResult {
  numPages: number;
  text: string;
  decodedBytes: number;
  hasSelectableText: boolean;
}

export async function extractPdfInfoAndText(
  rawPdfBase64: unknown,
  label = "arquivo PDF"
): Promise<ExtractedPdfResult & { cleanBase64: string }> {
  if (typeof rawPdfBase64 !== "string" || !rawPdfBase64.trim()) {
    throw new AiModelError(400, `O ${label} está vazio. Envie um PDF válido.`);
  }
  const rawTrimmed = rawPdfBase64.trim();
  if (
    rawTrimmed.startsWith("data:") &&
    !/^data:application\/(?:pdf|octet-stream);base64,/i.test(rawTrimmed)
  ) {
    throw new AiModelError(
      400,
      `Formato inválido para ${label}. Envie um arquivo .PDF válido ou use a aba de texto.`
    );
  }
  const cleanBase64 = rawTrimmed.includes(",") ? rawTrimmed.split(",")[1] : rawTrimmed;
  const trimmed = cleanBase64.replace(/\s+/g, "");
  if (!trimmed) {
    throw new AiModelError(400, `O ${label} está vazio. Envie um PDF válido.`);
  }

  const buffer = Buffer.from(trimmed, "base64");
  const decodedBytes = buffer.length;
  if (decodedBytes <= 0) {
    throw new AiModelError(400, `O ${label} está vazio ou corrompido.`);
  }
  if (decodedBytes > MAX_PDF_BYTES) {
    throw new AiModelError(
      413,
      `Arquivo muito grande (${(decodedBytes / (1024 * 1024)).toFixed(
        1
      )} MB). O limite é 10 MB — reduza o PDF ou cole os trechos principais na aba Texto.`
    );
  }
  const headerPrefix = buffer.subarray(0, 8).toString("latin1");
  if (!headerPrefix.includes("%PDF-")) {
    throw new AiModelError(
      400,
      `O ${label} não possui assinatura PDF válida (%PDF-) ou está corrompido.`
    );
  }

  try {
    const pdfjsLib = await import("pdfjs-dist/legacy/build/pdf.mjs");
    const loadingTask = pdfjsLib.getDocument({
      data: new Uint8Array(buffer),
      useSystemFonts: true,
      disableFontFace: true,
      verbosity: 0,
    });
    const pdfDoc = await loadingTask.promise;
    const numPages = Math.max(1, pdfDoc.numPages || 1);
    const pageTexts: string[] = [];

    for (let p = 1; p <= numPages; p += 1) {
      const page = await pdfDoc.getPage(p);
      const content = await page.getTextContent();
      const strings = (content.items || [])
        .map((it: unknown) =>
          it && typeof it === "object" && "str" in it && typeof (it as { str?: unknown }).str === "string"
            ? (it as { str: string }).str
            : ""
        )
        .filter(Boolean);
      const joined = strings.join(" ").replace(/\s+/g, " ").trim();
      if (joined) {
        pageTexts.push(`[Página ${p}]\n${joined}`);
      }
    }

    const fullText = pageTexts.join("\n\n").trim();
    const nonSpaceCount = fullText.replace(/\s+/g, "").length;
    await (pdfDoc as unknown as { destroy?: () => Promise<void> }).destroy?.();

    return {
      cleanBase64: trimmed,
      numPages,
      text: fullText,
      decodedBytes,
      hasSelectableText: nonSpaceCount >= 60,
    };
  } catch (err) {
    const errName = (err as { name?: string } | null)?.name || "";
    const errMsg = err instanceof Error ? err.message : String(err || "");
    if (errName === "PasswordException" || /password|encrypted/i.test(errMsg)) {
      throw new AiModelError(
        400,
        "PDF protegido por senha. Remova a proteção antes do envio ou cole o texto principal na aba Texto."
      );
    }
    throw new AiModelError(
      400,
      "Não foi possível ler a estrutura interna do PDF (arquivo corrompido ou incompatível). Reexporte o edital ou use a aba Texto."
    );
  }
}

export function splitTextIntoBlocks(
  fullText: string,
  maxCharsPerBlock = 22_000,
  maxBlocks = 5
): string[] {
  const clean = String(fullText || "").trim();
  if (!clean) return [];
  if (clean.length <= maxCharsPerBlock) return [clean];

  const blocks: string[] = [];
  let cursor = 0;
  while (cursor < clean.length && blocks.length < maxBlocks) {
    let end = Math.min(clean.length, cursor + maxCharsPerBlock);
    if (end < clean.length) {
      const lastBreak = clean.lastIndexOf("\n\n", end);
      if (lastBreak > cursor + maxCharsPerBlock * 0.6) {
        end = lastBreak;
      }
    }
    const slice = clean.slice(cursor, end).trim();
    if (slice) blocks.push(slice);
    cursor = end;
  }
  return blocks;
}
