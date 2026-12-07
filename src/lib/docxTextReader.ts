/**
 * Extrai texto real de arquivos .txt ou .docx diretamente no navegador / Node
 * sem depender de APIs falsas ou bibliotecas externas extras.
 * Para .docx, lê os entries do arquivo ZIP (PK) localizando `word/document.xml`
 * e descomprimindo com DecompressionStream("deflate-raw") quando método = 8.
 */
export async function extractReadableTextFromUploadFile(file: File): Promise<string> {
  const lower = file.name.toLowerCase();
  if (lower.endsWith(".txt") || file.type === "text/plain") {
    return (await file.text()).trim();
  }

  if (!lower.endsWith(".docx")) {
    throw new Error("Formato de texto não suportado diretamente. Use PDF, DOCX ou TXT.");
  }

  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);

  let offset = 0;
  while (offset + 30 < bytes.length) {
    const sig = view.getUint32(offset, true);
    if (sig !== 0x04034b50) {
      // Procurar próximo local file header caso haja bytes extras
      offset += 1;
      continue;
    }

    const compressionMethod = view.getUint16(offset + 8, true);
    const compressedSize = view.getUint32(offset + 18, true);
    const fileNameLen = view.getUint16(offset + 26, true);
    const extraLen = view.getUint16(offset + 28, true);

    const nameStart = offset + 30;
    const nameEnd = nameStart + fileNameLen;
    if (nameEnd > bytes.length) break;

    const entryName = new TextDecoder("utf-8").decode(bytes.subarray(nameStart, nameEnd));
    const dataStart = nameEnd + extraLen;
    const dataEnd =
      compressedSize > 0
        ? dataStart + compressedSize
        : findNextPkSignature(bytes, dataStart);

    if (dataEnd > bytes.length || dataEnd < dataStart) break;

    if (entryName === "word/document.xml") {
      const payload = bytes.subarray(dataStart, dataEnd);
      const xmlBytes =
        compressionMethod === 0
          ? payload
          : compressionMethod === 8
            ? await inflateRawBytes(payload)
            : null;
      if (!xmlBytes) {
        throw new Error("Método de compressão do arquivo .docx não suportado.");
      }
      const xmlString = new TextDecoder("utf-8").decode(xmlBytes);
      return stripWordXmlToText(xmlString);
    }

    offset = dataEnd;
  }

  throw new Error(
    "Não foi possível localizar word/document.xml dentro do .docx selecionado. Verifique se o arquivo é um DOCX válido."
  );
}

function findNextPkSignature(bytes: Uint8Array, fromIndex: number): number {
  for (let i = fromIndex; i + 3 < bytes.length; i += 1) {
    if (
      bytes[i] === 0x50 &&
      bytes[i + 1] === 0x4b &&
      ((bytes[i + 2] === 0x03 && bytes[i + 3] === 0x04) ||
        (bytes[i + 2] === 0x07 && bytes[i + 3] === 0x08) ||
        (bytes[i + 2] === 0x01 && bytes[i + 3] === 0x02))
    ) {
      return i;
    }
  }
  return bytes.length;
}

async function inflateRawBytes(compressed: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream !== "undefined") {
    const ds = new DecompressionStream("deflate-raw");
    const writer = ds.writable.getWriter();
    await writer.write(new Uint8Array(compressed));
    await writer.close();
    const outBuf = await new Response(ds.readable).arrayBuffer();
    return new Uint8Array(outBuf);
  }
  throw new Error("Seu navegador não suporta descompressão nativa de DOCX.");
}

export function stripWordXmlToText(xml: string): string {
  return xml
    .replace(/<\/w:p>/g, "\n")
    .replace(/<\/w:tr>/g, "\n")
    .replace(/<\/w:tc>/g, " | ")
    .replace(/<w:tab\/>/g, " ")
    .replace(/<[^>]+>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
