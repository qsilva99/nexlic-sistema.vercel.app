/**
 * Utilitário central de impressão multipágina via iframe oculto.
 * Clona o elemento alvo com todos os estilos do documento, aplica @page A4 (margens 15mm),
 * preserva quebras naturais de página e evita cortes em tabelas e blocos de assinatura.
 */

export function buildIframePrintStyles(extraCss = ""): string {
  return `
    @page {
      size: A4 portrait;
      margin: 15mm;
    }
    html, body {
      margin: 0 !important;
      padding: 0 !important;
      background: #ffffff !important;
      color: #0f172a !important;
      height: auto !important;
      min-height: 0 !important;
      overflow: visible !important;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    .no-print,
    .print\\:hidden {
      display: none !important;
    }
    .print\\:block {
      display: block !important;
    }
    .print\\:inline {
      display: inline !important;
    }
    .print\\:static {
      position: static !important;
    }
    .print\\:overflow-visible {
      overflow: visible !important;
    }
    .print\\:max-h-none {
      max-height: none !important;
    }
    .print\\:border-none {
      border: none !important;
    }
    .print\\:rounded-none {
      border-radius: 0 !important;
    }
    .print\\:shadow-none {
      box-shadow: none !important;
    }
    .print\\:p-0 {
      padding: 0 !important;
    }
    .print-root {
      width: 100% !important;
      height: auto !important;
      max-height: none !important;
      overflow: visible !important;
      position: static !important;
      background: #ffffff !important;
    }
    .print-root * {
      max-height: none !important;
    }
    table {
      width: 100% !important;
      border-collapse: collapse !important;
      page-break-inside: auto !important;
      break-inside: auto !important;
    }
    thead {
      display: table-header-group !important;
    }
    tfoot {
      display: table-footer-group !important;
    }
    tr,
    .print-avoid-break {
      page-break-inside: avoid !important;
      break-inside: avoid !important;
    }
    .print-break-before {
      page-break-before: always !important;
      break-before: page !important;
    }
    ${extraCss}
  `;
}

function syncFormControlValues(sourceRoot: HTMLElement, cloneRoot: HTMLElement): void {
  const srcInputs = sourceRoot.querySelectorAll("input, textarea, select");
  const dstInputs = cloneRoot.querySelectorAll("input, textarea, select");

  srcInputs.forEach((srcEl, index) => {
    const dstEl = dstInputs[index];
    if (!dstEl) return;

    if (srcEl instanceof HTMLInputElement && dstEl instanceof HTMLInputElement) {
      if (srcEl.type === "checkbox" || srcEl.type === "radio") {
        dstEl.checked = srcEl.checked;
        if (srcEl.checked) dstEl.setAttribute("checked", "checked");
        else dstEl.removeAttribute("checked");
      } else {
        dstEl.value = srcEl.value;
        dstEl.setAttribute("value", srcEl.value);
      }
    } else if (srcEl instanceof HTMLTextAreaElement && dstEl instanceof HTMLTextAreaElement) {
      dstEl.value = srcEl.value;
      dstEl.textContent = srcEl.value;
    } else if (srcEl instanceof HTMLSelectElement && dstEl instanceof HTMLSelectElement) {
      dstEl.value = srcEl.value;
    }
  });
}

export function printElementById(id: string, title = "Documento NEXLIC"): boolean {
  if (typeof document === "undefined") return false;
  const target = document.getElementById(id);
  if (!target) {
    if (typeof window !== "undefined" && typeof window.print === "function") {
      window.print();
      return true;
    }
    return false;
  }

  const iframe = document.createElement("iframe");
  iframe.setAttribute("aria-hidden", "true");
  iframe.style.position = "fixed";
  iframe.style.right = "0";
  iframe.style.bottom = "0";
  iframe.style.width = "0";
  iframe.style.height = "0";
  iframe.style.border = "0";
  iframe.style.opacity = "0";
  iframe.style.pointerEvents = "none";

  document.body.appendChild(iframe);

  const cleanup = () => {
    window.setTimeout(() => {
      if (iframe.parentNode) {
        iframe.parentNode.removeChild(iframe);
      }
    }, 800);
  };

  try {
    const doc = iframe.contentDocument || iframe.contentWindow?.document;
    const win = iframe.contentWindow;
    if (!doc || !win) {
      cleanup();
      window.print();
      return false;
    }

    doc.open();
    doc.write("<!doctype html><html lang=\"pt-BR\"><head></head><body></body></html>");
    doc.close();

    doc.title = title;

    // Copia todos os stylesheets e blocos <style> do documento principal
    const styleNodes = document.querySelectorAll('link[rel="stylesheet"], style');
    const pendingStyles: Promise<void>[] = [];
    styleNodes.forEach((node) => {
      if (node.tagName.toLowerCase() === "link") {
        const srcLink = node as HTMLLinkElement;
        const link = doc.createElement("link");
        link.rel = "stylesheet";
        link.href = srcLink.href;
        if (srcLink.media) link.media = srcLink.media;
        pendingStyles.push(
          new Promise<void>((resolve) => {
            link.onload = () => resolve();
            link.onerror = () => resolve();
            window.setTimeout(resolve, 1200);
          })
        );
        doc.head.appendChild(link);
      } else {
        const style = doc.createElement("style");
        style.textContent = node.textContent || "";
        doc.head.appendChild(style);
      }
    });

    const overrideStyle = doc.createElement("style");
    overrideStyle.textContent = buildIframePrintStyles();
    doc.head.appendChild(overrideStyle);

    const cloned = target.cloneNode(true) as HTMLElement;
    cloned.classList.remove("hidden", "print:hidden", "no-print");
    cloned.classList.add("print-root");
    syncFormControlValues(target, cloned);
    doc.body.appendChild(cloned);

    const triggerPrint = () => {
      try {
        win.addEventListener("afterprint", cleanup, { once: true });
        win.focus();
        win.print();
      } catch {
        window.print();
      } finally {
        // Garante remoção mesmo se navegador não disparar afterprint no iframe
        window.setTimeout(cleanup, 60_000);
      }
    };

    if (pendingStyles.length > 0) {
      void Promise.all(pendingStyles).then(() => {
        window.setTimeout(triggerPrint, 60);
      });
    } else {
      window.setTimeout(triggerPrint, 60);
    }
    return true;
  } catch {
    cleanup();
    window.print();
    return false;
  }
}
