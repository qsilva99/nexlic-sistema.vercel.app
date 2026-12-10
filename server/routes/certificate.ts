import crypto from "crypto";
import { Router } from "express";
import forge from "node-forge";
import { requireAuth, requireFinanceiroOrAdmin } from "../middleware/auth.ts";
import { readStoredCertMeta, writeStoredCertMeta } from "../services/storage.ts";
import type { AuthenticatedRequest, StoredCertificateMeta } from "../types.ts";

export function createCertificateRouter(): Router {
  const router = Router();

  router.get(
    "/certificate/status",
    requireAuth,
    requireFinanceiroOrAdmin,
    (_req: AuthenticatedRequest, res) => {
      try {
        res.json({ certificate: readStoredCertMeta() });
      } catch (err) {
        res.status(500).json({
          error:
            err instanceof Error
              ? `Erro ao consultar certificado armazenado: ${err.message}`
              : "Erro ao consultar status do certificado.",
        });
      }
    }
  );

  router.post(
    "/certificate/inspect",
    requireAuth,
    requireFinanceiroOrAdmin,
    (req: AuthenticatedRequest, res) => {
      const pfxBase64 = String(req.body?.pfxBase64 || "");
      const password = String(req.body?.password || "");
      const fileName = String(req.body?.fileName || "certificado.pfx").trim();

      if (!pfxBase64 || !password) {
        res.status(400).json({ error: "Selecione o arquivo .pfx/.p12 e informe a senha do certificado." });
        return;
      }

      try {
        const cleanB64 = pfxBase64.includes(",") ? pfxBase64.split(",")[1] : pfxBase64;
        const derBytes = forge.util.decode64(cleanB64);
        if (derBytes.length > 5 * 1024 * 1024) {
          res.status(400).json({ error: "Arquivo de certificado excede o limite de 5 MB." });
          return;
        }

        const p12Asn1 = forge.asn1.fromDer(derBytes);
        const p12 = forge.pkcs12.pkcs12FromAsn1(p12Asn1, password);
        const certBags = p12.getBags({ bagType: forge.pki.oids.certBag });
        const bags = certBags[forge.pki.oids.certBag] || [];
        const primaryBag = bags.find((b) => Boolean(b.cert));

        if (!primaryBag?.cert) {
          res.status(400).json({ error: "Nenhum certificado X.509 válido encontrado no arquivo." });
          return;
        }

        const cert = primaryBag.cert;
        const getAttr = (attrs: forge.pki.CertificateField[], name: string) =>
          String(attrs.find((a) => a.shortName === name || a.name === name)?.value || "");

        const cn = getAttr(cert.subject.attributes, "CN") || "Titular não identificado";
        const issuerCn =
          getAttr(cert.issuer.attributes, "CN") ||
          getAttr(cert.issuer.attributes, "O") ||
          "Autoridade Certificadora";
        const issuerText = cert.issuer.attributes.map((a) => String(a.value || "")).join(" ");
        const subjectText = cert.subject.attributes.map((a) => String(a.value || "")).join(" ");

        const cnpjMatch = `${cn} ${subjectText}`.match(/\d{14}/);
        const formattedCnpj = cnpjMatch
          ? cnpjMatch[0].replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5")
          : "";

        const notBefore = cert.validity.notBefore.toISOString();
        const notAfter = cert.validity.notAfter.toISOString();
        const now = Date.now();
        const endMs = cert.validity.notAfter.getTime();
        const startMs = cert.validity.notBefore.getTime();

        const meta: StoredCertificateMeta = {
          id: `cert-${crypto.randomUUID().slice(0, 8)}`,
          fileName,
          titular: cn.split(":")[0].trim(),
          cnpjTitular: formattedCnpj,
          emissor: issuerCn,
          serialNumber: cert.serialNumber || "-",
          validadeInicio: notBefore,
          validadeFim: notAfter,
          valido: now >= startMs && now <= endMs,
          diasRestantes: Math.ceil((endMs - now) / 86400000),
          icpBrasil: /icp-brasil|receita federal|rfb|ac /i.test(`${issuerText} ${issuerCn}`),
          uploadedAt: new Date().toISOString(),
        };

        writeStoredCertMeta(meta);
        res.json({ certificate: meta });
      } catch {
        res.status(400).json({
          error: "Não foi possível abrir o certificado .pfx/.p12. Verifique se o arquivo e a senha estão corretos.",
        });
      }
    }
  );

  router.delete(
    "/certificate",
    requireAuth,
    requireFinanceiroOrAdmin,
    (_req: AuthenticatedRequest, res) => {
      try {
        writeStoredCertMeta(null);
        res.json({ ok: true });
      } catch (err) {
        res.status(500).json({
          error:
            err instanceof Error
              ? `Erro ao remover metadados do certificado: ${err.message}`
              : "Erro ao remover certificado.",
        });
      }
    }
  );

  return router;
}
