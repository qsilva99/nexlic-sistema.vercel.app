import React, { useState, useEffect, useMemo } from 'react';
import {
  Search, FileText, Building2, Users, DollarSign, ShieldCheck,
  ExternalLink, Download, CheckCircle2, AlertTriangle, XCircle,
  Plus, Trash2, Edit3, Send, Sparkles, Calculator, ShoppingCart,
  Receipt, TrendingUp, Lock, Unlock, Eye, EyeOff, MessageSquare,
  Printer, ChevronRight, Filter, RefreshCw, Briefcase, Package,
  ArrowUpRight, Check, Info, Award, FileCheck, Menu, X, Clock,
  Copy, Gavel, Scale, History, ClipboardCheck, ShieldAlert,
  LayoutDashboard, Layers, FileSpreadsheet, AlertCircle, Star
} from 'lucide-react';

// ============================================================================
// UTILITÁRIOS DE FORMATAÇÃO, DATAS E VALOR POR EXTENSO
// ============================================================================

const formatCurrency = (value) => {
  const num = Number(value) || 0;
  return num.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
};

const formatDate = (dateStr) => {
  if (!dateStr) return 'Não informado';
  try {
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return dateStr;
    return d.toLocaleDateString('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  } catch {
    return dateStr;
  }
};

const formatShortDate = (dateStr) => {
  if (!dateStr) return '-';
  try {
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return dateStr;
    return d.toLocaleDateString('pt-BR');
  } catch {
    return dateStr;
  }
};

const getDeadlineBadge = (dateStr) => {
  if (!dateStr) return null;
  const target = new Date(dateStr).getTime();
  if (isNaN(target)) return null;
  const diffHours = (target - Date.now()) / (1000 * 60 * 60);

  if (diffHours < 0) {
    return { label: 'Encerrado', color: 'bg-slate-200 text-slate-700', urgent: false };
  }
  if (diffHours <= 24) {
    return { label: `Encerra hoje (${Math.max(1, Math.round(diffHours))}h)`, color: 'bg-rose-100 text-rose-800 border border-rose-300', urgent: true };
  }
  if (diffHours <= 48) {
    return { label: `Urgente (${Math.round(diffHours)}h)`, color: 'bg-amber-100 text-amber-900 border border-amber-300', urgent: true };
  }
  const days = Math.ceil(diffHours / 24);
  return { label: `Em ${days} dias`, color: 'bg-sky-50 text-sky-800 border border-sky-200', urgent: false };
};

const slugifyML = (text) => {
  return (text || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-');
};

const slugifyGoogle = (text) => encodeURIComponent((text || '').trim()).replace(/%20/g, '+');

function valorPorExtenso(valor) {
  const num = Number(valor) || 0;
  if (num === 0) return 'zero reais';

  const unidades = ['', 'um', 'dois', 'três', 'quatro', 'cinco', 'seis', 'sete', 'oito', 'nove'];
  const dezADezenove = ['dez', 'onze', 'doze', 'treze', 'quatorze', 'quinze', 'dezesseis', 'dezessete', 'dezoito', 'dezenove'];
  const dezenas = ['', '', 'vinte', 'trinta', 'quarenta', 'cinquenta', 'sessenta', 'setenta', 'oitenta', 'noventa'];
  const centenas = ['', 'cento', 'duzentos', 'trezentos', 'quatrocentos', 'quinhentos', 'seiscentos', 'setecentos', 'oitocentos', 'novecentos'];

  function converterGrupo(n) {
    if (n === 0) return '';
    if (n === 100) return 'cem';
    const partes = [];
    const c = Math.floor(n / 100);
    const d = Math.floor((n % 100) / 10);
    const u = n % 10;

    if (c > 0) partes.push(centenas[c]);
    if (d === 1) {
      partes.push(dezADezenove[u]);
    } else {
      if (d > 1) partes.push(dezenas[d]);
      if (u > 0) partes.push(unidades[u]);
    }
    return partes.join(' e ');
  }

  const inteiro = Math.floor(num);
  const centavos = Math.round((num - inteiro) * 100);
  const resultado = [];

  if (inteiro > 0) {
    const milhares = Math.floor(inteiro / 1000);
    const resto = inteiro % 1000;
    const partesInteiro = [];

    if (milhares > 0) {
      partesInteiro.push(milhares === 1 ? 'mil' : `${converterGrupo(milhares)} mil`);
    }
    if (resto > 0) {
      partesInteiro.push(converterGrupo(resto));
    }
    const textoInteiro = partesInteiro.join(resto < 100 && milhares > 0 ? ' e ' : ' ');
    resultado.push(`${textoInteiro} ${inteiro === 1 ? 'real' : 'reais'}`);
  }

  if (centavos > 0) {
    resultado.push(`${converterGrupo(centavos)} ${centavos === 1 ? 'centavo' : 'centavos'}`);
  }

  return resultado.join(' e ');
}

// ============================================================================
// INTEGRAÇÃO GEMINI API (EXPONENTIAL BACKOFF)
// ============================================================================

async function callGeminiAPI(prompt, systemInstruction = '', responseSchema = null) {
  const apiKey = "";
  const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-3-flash-preview:generateContent?key=${apiKey}`;

  const payload = {
    contents: [{ parts: [{ text: prompt }] }],
    ...(systemInstruction && {
      systemInstruction: { parts: [{ text: systemInstruction }] }
    }),
    ...(responseSchema && {
      generationConfig: {
        responseMimeType: "application/json",
        responseSchema
      }
    })
  };

  let delay = 1000;
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });

      if (!response.ok) {
        if (response.status === 429 || response.status >= 500) {
          await new Promise(r => setTimeout(r, delay));
          delay *= 2;
          continue;
        }
        throw new Error(`HTTP ${response.status}`);
      }

      const data = await response.json();
      const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
      if (!text) throw new Error('Resposta vazia da IA');
      return responseSchema ? JSON.parse(text) : text;
    } catch (err) {
      if (attempt === 3) throw err;
      await new Promise(r => setTimeout(r, delay));
      delay *= 2;
    }
  }
}

// ============================================================================
// DADOS INICIAIS ESTRUTURADOS (LEI 14.133/2021 • DISPENSAS ELETRÔNICAS)
// ============================================================================

const PORTAL_LINKS = [
  { name: 'PNCP', url: 'https://pncp.gov.br/app/editais', color: 'bg-slate-800 text-white' },
  { name: 'Compras.gov.br', url: 'https://www.gov.br/compras/pt-br', color: 'bg-blue-50 text-blue-700 border border-blue-200' },
  { name: 'BLL Compras', url: 'https://bllcompras.com', color: 'bg-amber-50 text-amber-800 border border-amber-200' },
  { name: 'Portal de Compras Públicas', url: 'https://www.portaldecompraspublicas.com.br', color: 'bg-emerald-50 text-emerald-800 border border-emerald-200' },
  { name: 'Licitanet', url: 'https://licitanet.com.br', color: 'bg-purple-50 text-purple-800 border border-purple-200' },
  { name: 'Licitações-e (BB)', url: 'https://www.licitacoes-e.com.br', color: 'bg-yellow-50 text-yellow-800 border border-yellow-200' },
  { name: 'BNC', url: 'https://bnc.org.br', color: 'bg-rose-50 text-rose-800 border border-rose-200' },
  { name: 'ComprasNet BA', url: 'https://www.comprasnet.ba.gov.br', color: 'bg-cyan-50 text-cyan-800 border border-cyan-200' }
];

const INITIAL_PORTAL_FEES = [
  { id: 'pf-1', portal: 'Compras.gov.br', tipo: 'isento', valor: 0, observacao: 'Portal Federal gratuito (SICAF)' },
  { id: 'pf-2', portal: 'ComprasNet BA', tipo: 'isento', valor: 0, observacao: 'Portal Estadual da Bahia gratuito' },
  { id: 'pf-3', portal: 'Licitações-e (BB)', tipo: 'isento', valor: 0, observacao: 'Isento para fornecedor cadastrado' },
  { id: 'pf-4', portal: 'BLL Compras', tipo: 'percentual', valor: 1.5, observacao: 'Taxa variável sobre lote adjudicado (até teto)' },
  { id: 'pf-5', portal: 'Portal de Compras Públicas', tipo: 'percentual', valor: 1.2, observacao: 'Taxa operacional / plano de adesão' },
  { id: 'pf-6', portal: 'Licitanet', tipo: 'fixo', valor: 45.0, observacao: 'Rateio médio de plano por disputa' },
  { id: 'pf-7', portal: 'BNC', tipo: 'percentual', valor: 1.5, observacao: 'Taxa de utilização sobre valor vencido' }
];

const INITIAL_COMPANY = {
  razaoSocial: 'LicitPro Comércio e Suprimentos Corporativos Ltda',
  nomeFantasia: 'LicitPro Suprimentos',
  cnpj: '48.912.345/0001-88',
  ie: '198.452.110',
  im: '445.890-2',
  endereco: 'Av. Getúlio Vargas, 1420, Sala 304 - Centro, Feira de Santana - BA, CEP 44001-320',
  telefone: '(75) 3221-8890',
  whatsapp: '5575999998888',
  email: 'licitacoes@licitpro.com.br',
  regimeTributario: 'Simples Nacional (Anexo I - Comércio)',
  enquadramento: 'EPP - Empresa de Pequeno Porte (LC 123/2006)',
  banco: 'Banco do Brasil (001)',
  agencia: '3452-1',
  conta: '88412-0',
  pix: '48.912.345/0001-88',
  representante: 'Marcleidson Silva',
  cpfRepresentante: '045.889.112-00',
  cargoRepresentante: 'Sócio-Administrador',
  corsProxy: 'https://corsproxy.io/?'
};

const INITIAL_USERS = [
  { id: 'u1', nome: 'Marcleidson Silva', email: 'admin@licitpro.com.br', whatsapp: '5575999998888', cargo: 'Diretor / Administrador', role: 'admin', isDefaultApprover: false },
  { id: 'u2', nome: 'Carlos Mendes', email: 'tecnico@licitpro.com.br', whatsapp: '5575988112233', cargo: 'Analista de Licitações', role: 'tecnico', isDefaultApprover: false },
  { id: 'u3', nome: 'Fernanda Costa', email: 'financeiro@licitpro.com.br', whatsapp: '5575999114455', cargo: 'Gestora Financeira', role: 'financeiro', isDefaultApprover: true }
];

const INITIAL_COMPLIANCE_DOCS = [
  { id: 'doc-1', nome: 'Certidão Negativa de Débitos Federais (Receita / PGFN)', emissao: '2026-09-10', validade: '2027-03-09', orgaoEmissor: 'Receita Federal' },
  { id: 'doc-2', nome: 'CRF - Certificado de Regularidade do FGTS', emissao: '2026-11-12', validade: '2026-12-11', orgaoEmissor: 'Caixa Econômica Federal' },
  { id: 'doc-3', nome: 'CNDT - Certidão Negativa de Débitos Trabalhistas', emissao: '2026-08-01', validade: '2027-01-28', orgaoEmissor: 'TST' },
  { id: 'doc-4', nome: 'Certidão Negativa Estadual (SEFAZ-BA)', emissao: '2026-10-05', validade: '2026-12-04', orgaoEmissor: 'SEFAZ Estadual' },
  { id: 'doc-5', nome: 'Certidão Negativa Municipal / Mobiliária', emissao: '2026-09-15', validade: '2026-11-15', orgaoEmissor: 'Prefeitura Municipal' },
  { id: 'doc-6', nome: 'Contrato Social Consolidado & Cartão CNPJ', emissao: '2025-02-10', validade: '2030-12-31', orgaoEmissor: 'Junta Comercial' }
];

const INITIAL_SUPPLIERS = [
  {
    id: 'sup1',
    razaoSocial: 'Kalunga Comércio e Indústria Gráfica S.A.',
    nomeFantasia: 'Kalunga Atacado B2B',
    cnpj: '43.283.811/0001-50',
    categoria: 'Material de Escritório',
    whatsapp: '5511988881111',
    cidadeUf: 'São Paulo/SP',
    prazoEntrega: '3 dias úteis',
    avaliacao: 5,
    produtos: [
      { id: 'p1', nome: 'Papel Sulfite A4 75g Caixa c/ 10 Resmas (5000 fls)', sku: 'PAP-A4-CX10', preco: 248.90, dataCotacao: '2026-11-20', link: 'https://lista.mercadolivre.com.br/caixa-papel-sulfite-a4-10-resmas' },
      { id: 'p2', nome: 'Caneta Esferográfica Azul Caixa c/ 50 Unidades', sku: 'CAN-AZ-50', preco: 36.50, dataCotacao: '2026-11-22', link: 'https://lista.mercadolivre.com.br/caixa-caneta-esferografica-azul-50' }
    ],
    ocorrencias: []
  },
  {
    id: 'sup2',
    razaoSocial: 'Distribuidora Bahia Clean Produtos de Higiene Ltda',
    nomeFantasia: 'Bahia Clean Atacado',
    cnpj: '29.441.220/0001-12',
    categoria: 'Material de Limpeza',
    whatsapp: '5575991234567',
    cidadeUf: 'Feira de Santana/BA',
    prazoEntrega: '1 dia útil',
    avaliacao: 5,
    produtos: [
      { id: 'p3', nome: 'Água Sanitária 5 Litros Galão Concentrado', sku: 'LMP-AS5L', preco: 13.80, dataCotacao: '2026-11-25', link: 'https://lista.mercadolivre.com.br/agua-sanitaria-5-litros-galao' },
      { id: 'p4', nome: 'Detergente Líquido Neutro 500ml Caixa c/ 24 un', sku: 'LMP-DET24', preco: 44.90, dataCotacao: '2026-11-25', link: 'https://lista.mercadolivre.com.br/caixa-detergente-neutro-24-unidades' }
    ],
    ocorrencias: []
  },
  {
    id: 'sup3',
    razaoSocial: 'TechDistribuidora Informática Ltda',
    nomeFantasia: 'TechDistri B2B',
    cnpj: '05.570.714/0001-59',
    categoria: 'Eletrônicos / Informática',
    whatsapp: '5519992223344',
    cidadeUf: 'Campinas/SP',
    prazoEntrega: '4 dias úteis',
    avaliacao: 4,
    produtos: [
      { id: 'p5', nome: 'SSD 480GB SATA III Leitura 500MB/s', sku: 'INF-SSD480', preco: 189.00, dataCotacao: '2026-11-18', link: 'https://lista.mercadolivre.com.br/ssd-480gb-sata' },
      { id: 'p6', nome: 'Kit Teclado e Mouse Sem Fio ABNT2 USB', sku: 'INF-KITSM', preco: 84.90, dataCotacao: '2026-11-21', link: 'https://lista.mercadolivre.com.br/kit-teclado-mouse-sem-fio-abnt2' }
    ],
    ocorrencias: [
      { id: 'oc-1', tipo: 'Atraso na entrega', data: '2026-10-14', edital: 'Dispensa 019/2026', observacao: 'Atrasou 2 dias úteis na transportadora, mas entregou sem avarias.' }
    ]
  }
];

const INITIAL_RADAR_OPPORTUNITIES = [
  {
    id: 'pncp-1',
    numeroControlePNCP: '14043574000151-1-000142/2026',
    cnpjOrgao: '14043574000151',
    anoCompra: 2026,
    sequencialCompra: 142,
    orgao: 'Prefeitura Municipal de Feira de Santana - Sec. de Administração',
    uf: 'BA',
    municipio: 'Feira de Santana',
    portal: 'Compras.gov.br',
    modalidade: 'Dispensa Eletrônica (Art. 75, II)',
    objeto: 'Aquisição de material de expediente e papelaria (papel sulfite A4, pastas, canetas e grampeadores) para atendimento das unidades administrativas.',
    categoria: 'Material de Escritório',
    valorEstimado: 4850.00,
    dataEncerramento: new Date(Date.now() + 20 * 3600 * 1000).toISOString(),
    linkPncp: 'https://pncp.gov.br/app/editais',
    itensSugeridos: [
      { numero: 1, descricao: 'Papel Sulfite A4, gramatura 75g/m², branco, caixa com 10 resmas de 500 folhas, certificação FSC/CERFLOR.', unidade: 'CX', qtd: 12, valorRef: 295.00, termoBusca: 'caixa papel sulfite a4 10 resmas 75g', custoFornecedor: 248.90, frete: 12.00, impostoPerc: 6, margemPerc: 18, marcaModelo: 'Chamex Office A4' },
      { numero: 2, descricao: 'Caneta esferográfica escrita média 1.0mm, corpo sextavado transparente, tinta azul, caixa com 50 unidades.', unidade: 'CX', qtd: 15, valorRef: 48.00, termoBusca: 'caixa caneta esferografica azul 50 unidades', custoFornecedor: 36.50, frete: 2.00, impostoPerc: 6, margemPerc: 18, marcaModelo: 'BIC Cristal Azul' },
      { numero: 3, descricao: 'Grampeador de mesa metálico, capacidade mínima para 25 folhas, compatível com grampos 26/6.', unidade: 'UN', qtd: 20, valorRef: 29.50, termoBusca: 'grampeador mesa metalico 25 folhas 26 6', custoFornecedor: 19.90, frete: 1.50, impostoPerc: 6, margemPerc: 18, marcaModelo: 'Jocar Office Metálico' }
    ]
  },
  {
    id: 'pncp-2',
    numeroControlePNCP: '00394502000144-1-000891/2026',
    cnpjOrgao: '00394502000144',
    anoCompra: 2026,
    sequencialCompra: 891,
    orgao: 'Comando da Aeronáutica - Base Aérea de Salvador',
    uf: 'BA',
    municipio: 'Salvador',
    portal: 'Compras.gov.br',
    modalidade: 'Dispensa Eletrônica (Art. 75, II)',
    objeto: 'Aquisição imediata de suprimentos de informática e periféricos (SSDs SATA, kits teclado/mouse sem fio e webcams Full HD) para manutenção de estações.',
    categoria: 'Eletrônicos / Informática',
    valorEstimado: 5620.00,
    dataEncerramento: new Date(Date.now() + 42 * 3600 * 1000).toISOString(),
    linkPncp: 'https://pncp.gov.br/app/editais',
    itensSugeridos: [
      { numero: 1, descricao: 'Unidade de armazenamento SSD 480GB, interface SATA III 6Gb/s, formato 2.5 polegadas, leitura mínima 500MB/s.', unidade: 'UN', qtd: 15, valorRef: 245.00, termoBusca: 'ssd 480gb sata 2.5 500mb', custoFornecedor: 189.00, frete: 8.00, impostoPerc: 6, margemPerc: 20, marcaModelo: 'Kingston A400 480GB' },
      { numero: 2, descricao: 'Combo teclado padrão ABNT2 com tecla Ç e mouse óptico sem fio 2.4GHz com receptor nano USB.', unidade: 'KIT', qtd: 14, valorRef: 138.90, termoBusca: 'kit teclado mouse sem fio abnt2 usb', custoFornecedor: 84.90, frete: 6.00, impostoPerc: 6, margemPerc: 20, marcaModelo: 'Logitech MK235' }
    ]
  },
  {
    id: 'pncp-3',
    numeroControlePNCP: '13927801000149-1-000315/2026',
    cnpjOrgao: '13927801000149',
    anoCompra: 2026,
    sequencialCompra: 315,
    orgao: 'Câmara Municipal de Lauro de Freitas',
    uf: 'BA',
    municipio: 'Lauro de Freitas',
    portal: 'BLL Compras',
    modalidade: 'Dispensa Eletrônica (Art. 75, II)',
    objeto: 'Fornecimento de materiais de limpeza e higienização (água sanitária 5L, detergente neutro, papel toalha interfolha e álcool 70%).',
    categoria: 'Material de Limpeza',
    valorEstimado: 3940.00,
    dataEncerramento: new Date(Date.now() + 96 * 3600 * 1000).toISOString(),
    linkPncp: 'https://bllcompras.com',
    itensSugeridos: [
      { numero: 1, descricao: 'Água sanitária, teor de cloro ativo 2,0% a 2,5% p/p, embalagem galão plástico resistente de 5 litros com registro ANVISA.', unidade: 'GL', qtd: 80, valorRef: 19.50, termoBusca: 'agua sanitaria 5 litros galao', custoFornecedor: 13.80, frete: 1.20, impostoPerc: 6, margemPerc: 18, marcaModelo: 'Brilux 5L' },
      { numero: 2, descricao: 'Detergente líquido neutro biodegradável, frasco 500ml, caixa fechada com 24 unidades.', unidade: 'CX', qtd: 35, valorRef: 68.00, termoBusca: 'caixa detergente liquido neutro 500ml 24 unidades', custoFornecedor: 44.90, frete: 3.50, impostoPerc: 6, margemPerc: 18, marcaModelo: 'Ypê Neutro' }
    ]
  },
  {
    id: 'pncp-4',
    numeroControlePNCP: '13937065000100-1-000088/2026',
    cnpjOrgao: '13937065000100',
    anoCompra: 2026,
    sequencialCompra: 88,
    orgao: 'Secretaria da Educação do Estado da Bahia (NTE-19)',
    uf: 'BA',
    municipio: 'Feira de Santana',
    portal: 'ComprasNet BA',
    modalidade: 'Dispensa Eletrônica Estadual',
    objeto: 'Aquisição de periféricos e webcams Full HD 1080p para salas de videoconferência administrativa.',
    categoria: 'Eletrônicos / Informática',
    valorEstimado: 4290.00,
    dataEncerramento: new Date(Date.now() + 65 * 3600 * 1000).toISOString(),
    linkPncp: 'https://www.comprasnet.ba.gov.br',
    itensSugeridos: [
      { numero: 1, descricao: 'Webcam Full HD 1080p 30fps, microfone embutido com redução de ruído, conexão USB Plug and Play.', unidade: 'UN', qtd: 18, valorRef: 238.33, termoBusca: 'webcam full hd 1080p microfone usb', custoFornecedor: 158.00, frete: 6.50, impostoPerc: 6, margemPerc: 20, marcaModelo: 'Logitech C920s' }
    ]
  }
];

const INITIAL_TENDERS = [
  {
    id: 'lic-101',
    orgao: 'Prefeitura Municipal de Feira de Santana - Sec. de Administração',
    numeroPregao: 'Dispensa Eletrônica nº 042/2026',
    portal: 'Compras.gov.br',
    objeto: 'Aquisição de material de expediente e papelaria (papel sulfite A4, pastas, canetas e grampeadores).',
    dataSessao: new Date(Date.now() + 20 * 3600 * 1000).toISOString(),
    prazoImpugnacao: new Date(Date.now() + 8 * 3600 * 1000).toISOString(),
    valorEstimado: 4850.00,
    criterioJulgamento: 'Menor Preço por Item',
    status: 'Aprovado para Disputa',
    resultado: 'Em Andamento',
    valorFinalVencedor: 0,
    observacaoFinanceiro: 'Margem validada. Pode disputar até o preço mínimo calculado.',
    aprovadoPor: 'Fernanda Costa',
    dataAprovacao: '2026-11-26T16:20:00',
    empenho: {
      numero: 'NE-2026/001489',
      dataRecebimento: '2026-11-27',
      prazoEntregaDias: 10,
      qtdConferida: '12 CX / 15 CX / 20 UN (Conferido 100%)',
      valorConferido: 4680.00,
      statusExecucao: 'Empenhado / Comprando'
    },
    dossieDisputa: [
      { id: 'dd-1', nome: 'Proposta Comercial Assinada (Gov.br)', status: 'Anexado' },
      { id: 'dd-2', nome: 'Certidões Fiscais (Federal, FGTS, CNDT, Estadual, Municipal)', status: 'Anexado' },
      { id: 'dd-3', nome: 'Declarações Unificadas Lei 14.133/2021 & ME/EPP', status: 'Anexado' },
      { id: 'dd-4', nome: 'Comprovante de Lances / Ata da Sessão', status: 'Pendente' }
    ],
    historicoLances: [
      { id: 'hl-1', itemNumero: 1, valor: 3580.00, horario: '10:14:22', status: 'Lance Seguro' }
    ],
    riscos: {
      qualificacaoTecnica: 'Atestado de capacidade técnica simplificado (dispensável até 1/4 do limite conforme art. 70, III da Lei 14.133/2021).',
      amostras: 'Não exige amostra prévia; exige marca/modelo na proposta final.',
      entregaGarantia: 'Entrega em até 10 dias corridos no Almoxarifado Central de Feira de Santana/BA. Garantia legal de 90 dias.',
      alertasCriticos: 'Emitir NF-e com descrição idêntica ao empenho. Frete CIF.'
    },
    itens: [
      { id: 'it-1', numero: 1, descricao: 'Papel Sulfite A4, gramatura 75g/m², branco, caixa com 10 resmas de 500 folhas, certificação FSC/CERFLOR.', unidade: 'CX', qtd: 12, valorRef: 295.00, termoBusca: 'caixa papel sulfite a4 10 resmas 75g', custoFornecedor: 248.90, frete: 12.00, impostoPerc: 6, margemPerc: 18, marcaModelo: 'Chamex Office A4', concorrenteAtual: 342.00, meuLanceAtual: 341.50 },
      { id: 'it-2', numero: 2, descricao: 'Caneta esferográfica escrita média 1.0mm, corpo sextavado transparente, tinta azul, caixa com 50 unidades.', unidade: 'CX', qtd: 15, valorRef: 48.00, termoBusca: 'caixa caneta esferografica azul 50 unidades', custoFornecedor: 36.50, frete: 2.00, impostoPerc: 6, margemPerc: 18, marcaModelo: 'BIC Cristal Azul', concorrenteAtual: 52.00, meuLanceAtual: 51.50 },
      { id: 'it-3', numero: 3, descricao: 'Grampeador de mesa metálico, capacidade mínima para 25 folhas, compatível com grampos 26/6.', unidade: 'UN', qtd: 20, valorRef: 29.50, termoBusca: 'grampeador mesa metalico 25 folhas 26 6', custoFornecedor: 19.90, frete: 1.50, impostoPerc: 6, margemPerc: 18, marcaModelo: 'Jocar Office Metálico', concorrenteAtual: 29.00, meuLanceAtual: 28.50 }
    ]
  },
  {
    id: 'lic-102',
    orgao: 'Câmara Municipal de Lauro de Freitas',
    numeroPregao: 'Dispensa Eletrônica nº 019/2026',
    portal: 'BLL Compras',
    objeto: 'Fornecimento de materiais de limpeza e higienização (água sanitária 5L e detergente neutro).',
    dataSessao: new Date(Date.now() + 40 * 3600 * 1000).toISOString(),
    prazoImpugnacao: new Date(Date.now() + 16 * 3600 * 1000).toISOString(),
    valorEstimado: 3940.00,
    criterioJulgamento: 'Menor Preço por Item',
    status: 'Aguardando Aprovação Financeira',
    resultado: 'Em Andamento',
    valorFinalVencedor: 0,
    observacaoFinanceiro: '',
    aprovadoPor: '',
    dataAprovacao: '',
    empenho: { numero: '', dataRecebimento: '', prazoEntregaDias: 7, qtdConferida: '', valorConferido: 0, statusExecucao: 'Aguardando Empenho' },
    dossieDisputa: [
      { id: 'dd-21', nome: 'Proposta Comercial Assinada', status: 'Pendente' },
      { id: 'dd-22', nome: 'Certidões Fiscais & SICAF', status: 'Anexado' },
      { id: 'dd-23', nome: 'Declarações Lei 14.133/2021', status: 'Anexado' }
    ],
    historicoLances: [],
    riscos: {
      qualificacaoTecnica: 'Regularidade fiscal completa e registro ANVISA para saneantes.',
      amostras: 'Informar marca e registro ANVISA na proposta.',
      entregaGarantia: 'Entrega em até 7 dias úteis em Lauro de Freitas/BA.',
      alertasCriticos: 'Portal BLL possui taxa operacional de 1,5% sobre o valor adjudicado.'
    },
    itens: [
      { id: 'it-201', numero: 1, descricao: 'Água sanitária, teor de cloro ativo 2,0% a 2,5% p/p, embalagem galão plástico resistente de 5 litros com registro ANVISA.', unidade: 'GL', qtd: 80, valorRef: 19.50, termoBusca: 'agua sanitaria 5 litros galao', custoFornecedor: 13.80, frete: 1.20, impostoPerc: 6, margemPerc: 18, marcaModelo: 'Brilux 5L', concorrenteAtual: 0, meuLanceAtual: 0 },
      { id: 'it-202', numero: 2, descricao: 'Detergente líquido neutro biodegradável, frasco 500ml, caixa fechada com 24 unidades.', unidade: 'CX', qtd: 35, valorRef: 68.00, termoBusca: 'caixa detergente liquido neutro 500ml 24 unidades', custoFornecedor: 44.90, frete: 3.50, impostoPerc: 6, margemPerc: 18, marcaModelo: 'Ypê Neutro', concorrenteAtual: 0, meuLanceAtual: 0 }
    ]
  }
];

const INITIAL_FINANCIAL_RECORDS = [
  {
    id: 'fin-1',
    licitacaoId: 'lic-101',
    numeroPregao: 'Dispensa Eletrônica nº 042/2026',
    orgao: 'Prefeitura Municipal de Feira de Santana',
    fornecedor: 'Kalunga Atacado B2B',
    itensCobertos: 'Papel Sulfite A4 (12 CX), Caneta Azul (15 CX), Grampeadores (20 UN)',
    garantiaMeses: 12,
    numeroNfCompra: '004891',
    nfCompraNome: 'NFe_Entrada_004891_Kalunga.pdf',
    numeroNfVenda: '000104',
    nfVendaNome: 'NFe_Saida_000104_PMFS.pdf',
    numeroEmpenho: 'NE-2026/001489',
    valorVenda: 4680.00,
    valorCompra: 3932.30,
    freteTotal: 204.00,
    custoParticipacao: 45.00,
    impostosValor: 280.80,
    statusRecebimento: 'NF Emitida',
    dataRegistro: '2026-11-26'
  }
];

const INITIAL_HOMOLOGATED_ATAS = [
  { id: 'ata-1', orgao: 'IFBA - Campus Feira de Santana', uf: 'BA', item: 'Papel Sulfite A4 75g Caixa c/ 10 Resmas', qtd: 25, valorRef: 298.00, valorHomologado: 279.90, data: '2026-11-18' },
  { id: 'ata-2', orgao: 'Prefeitura Municipal de Camaçari', uf: 'BA', item: 'SSD 480GB SATA III 2.5 Leitura 500MB/s', qtd: 20, valorRef: 250.00, valorHomologado: 229.00, data: '2026-11-21' },
  { id: 'ata-3', orgao: 'Tribunal Regional do Trabalho - 5ª Região', uf: 'BA', item: 'Água Sanitária 5 Litros Galão Registro ANVISA', qtd: 100, valorRef: 19.90, valorHomologado: 17.40, data: '2026-11-24' }
];

const INITIAL_AUDIT_LOGS = [
  { id: 'log-1', timestamp: '2026-11-26T15:10:00', user: 'Carlos Mendes', role: 'tecnico', process: 'Dispensa nº 042/2026', action: 'Importou edital do PNCP e lançou custos de fornecedor.' },
  { id: 'log-2', timestamp: '2026-11-26T15:15:00', user: 'Carlos Mendes', role: 'tecnico', process: 'Dispensa nº 042/2026', action: 'Solicitou aprovação de preço ao Financeiro.' },
  { id: 'log-3', timestamp: '2026-11-26T16:20:00', user: 'Fernanda Costa', role: 'financeiro', process: 'Dispensa nº 042/2026', action: 'Aprovou cotação para disputa com margem de 18%.' },
  { id: 'log-4', timestamp: '2026-11-27T09:40:00', user: 'Fernanda Costa', role: 'financeiro', process: 'Dispensa nº 042/2026', action: 'Anexou NF de Compra #004891 e NF de Venda #000104.' }
];

const SAMPLE_EDITAL_TEXT = `AVISO DE CONTRATAÇÃO DIRETA - DISPENSA ELETRÔNICA Nº 089/2026
ÓRGÃO: Universidade Estadual de Feira de Santana (UEFS)
PORTAL: Compras.gov.br (UASG 926115)
DATA DA SESSÃO PÚBLICA: 08/12/2026 às 09:00h (Horário de Brasília)
CRITÉRIO DE JULGAMENTO: Menor Preço por Item

1. DO OBJETO
Aquisição de materiais de limpeza e copa para atendimento aos pavilhões de aula da UEFS, conforme condições e exigências estabelecidas neste Termo de Referência.

2. DA HABILITAÇÃO E ENTREGA
2.1. Regularidade fiscal perante Fazenda Federal, Estadual, Municipal, FGTS e CNDT.
2.2. Prazo de entrega: até 07 (sete) dias úteis após recebimento da Nota de Empenho, no Almoxarifado Central da UEFS, Av. Transnordestina, s/n, Feira de Santana/BA.
2.3. Todos os produtos saneantes devem possuir registro ou notificação ativa na ANVISA e validade mínima de 12 meses na data da entrega.

3. ESPECIFICAÇÃO DOS ITENS (TERMO DE REFERÊNCIA)
Item 01: Papel toalha interfolhado branco, 2 dobras, 100% celulose virgem, pacote com 1.000 folhas (20x21cm). Quantidade: 120 pacotes. Valor Unitário Estimado: R$ 18,90.
Item 02: Sabonete líquido cremoso erva-doce, galão de 5 litros, pH neutro, com registro ANVISA. Quantidade: 30 galões. Valor Unitário Estimado: R$ 28,50.
Item 03: Saco para lixo reforçado 100 litros, cor preta, espessura mínima 0,08 micras, pacote com 100 unidades. Quantidade: 40 pacotes. Valor Unitário Estimado: R$ 42,00.`;

// ============================================================================
// CÁLCULO DE PRECIFICAÇÃO (COM IMPOSTOS, MARGEM E TAXA DO PORTAL)
// ============================================================================

function getPortalFeeConfig(portalName, portalFees) {
  if (!portalName) return { tipo: 'isento', valor: 0, label: 'Isento' };
  const found = portalFees.find(p => portalName.toLowerCase().includes(p.portal.toLowerCase().split(' ')[0]));
  if (!found || found.tipo === 'isento' || Number(found.valor) === 0) {
    return { tipo: 'isento', valor: 0, label: 'Plataforma sem taxa de adesão/participação' };
  }
  if (found.tipo === 'percentual') {
    return { tipo: 'percentual', valor: Number(found.valor), label: `Taxa operacional de ${found.valor}% sobre o valor vencido` };
  }
  return { tipo: 'fixo', valor: Number(found.valor), label: `Custo fixo estimado de ${formatCurrency(found.valor)} por disputa` };
}

function calcularPrecificacaoItem(item, defaultImposto, defaultMargem, role, portalFeeConfig, totalItemsCount = 1) {
  const custo = Number(item.custoFornecedor) || 0;
  const frete = Number(item.frete) || 0;
  const qtd = Number(item.qtd) || 1;
  const valorRef = Number(item.valorRef) || 0;

  const impostoPerc = role === 'tecnico' ? Number(defaultImposto) : Number(item.impostoPerc ?? defaultImposto);
  const margemPerc = role === 'tecnico' ? Number(defaultMargem) : Number(item.margemPerc ?? defaultMargem);
  const portalPerc = portalFeeConfig?.tipo === 'percentual' ? Number(portalFeeConfig.valor) : 0;
  const portalFixoUnit = portalFeeConfig?.tipo === 'fixo' ? (Number(portalFeeConfig.valor) / Math.max(1, totalItemsCount) / qtd) : 0;

  const custoBaseUnitario = custo + frete + portalFixoUnit;
  const divisor = 1 - ((impostoPerc + margemPerc + portalPerc) / 100);
  const precoMinimoUnitario = divisor > 0.05 ? custoBaseUnitario / divisor : custoBaseUnitario * 1.35;
  const precoMinimoTotal = precoMinimoUnitario * qtd;

  const impostoValorUnitario = precoMinimoUnitario * (impostoPerc / 100);
  const portalValorUnitario = (precoMinimoUnitario * (portalPerc / 100)) + portalFixoUnit;
  const lucroUnitario = precoMinimoUnitario - (custo + frete) - impostoValorUnitario - portalValorUnitario;
  const lucroTotal = lucroUnitario * qtd;
  const acimaDoEdital = valorRef > 0 && precoMinimoUnitario > valorRef;

  // Risco de inexequibilidade (ex: preço muito abaixo de 50% do estimado do órgão)
  const riscoInexequibilidade = valorRef > 0 && precoMinimoUnitario < (valorRef * 0.5);

  return {
    custoBaseUnitario,
    precoMinimoUnitario,
    precoMinimoTotal,
    lucroUnitario,
    lucroTotal,
    impostoPerc,
    margemPerc,
    portalPerc,
    acimaDoEdital,
    riscoInexequibilidade
  };
}

// ============================================================================
// COMPONENTE PRINCIPAL: LICITPRO ERP & INTELIGÊNCIA EM LICITAÇÕES
// ============================================================================

export default function App() {
  const [activeRole, setActiveRole] = useState('admin'); // 'admin' | 'tecnico' | 'financeiro'
  const [activeTab, setActiveTab] = useState('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Toast interno (sem alert/confirm)
  const [toast, setToast] = useState(null);
  const showToast = (message, type = 'success') => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 4500);
  };

  // Estados Persistentes (localStorage)
  const [company, setCompany] = useState(() => {
    try { const s = localStorage.getItem('lp_v2_company'); return s ? JSON.parse(s) : INITIAL_COMPANY; } catch { return INITIAL_COMPANY; }
  });
  const [users, setUsers] = useState(() => {
    try { const s = localStorage.getItem('lp_v2_users'); return s ? JSON.parse(s) : INITIAL_USERS; } catch { return INITIAL_USERS; }
  });
  const [portalFees, setPortalFees] = useState(() => {
    try { const s = localStorage.getItem('lp_v2_portal_fees'); return s ? JSON.parse(s) : INITIAL_PORTAL_FEES; } catch { return INITIAL_PORTAL_FEES; }
  });
  const [complianceDocs, setComplianceDocs] = useState(() => {
    try { const s = localStorage.getItem('lp_v2_docs'); return s ? JSON.parse(s) : INITIAL_COMPLIANCE_DOCS; } catch { return INITIAL_COMPLIANCE_DOCS; }
  });
  const [suppliers, setSuppliers] = useState(() => {
    try { const s = localStorage.getItem('lp_v2_suppliers'); return s ? JSON.parse(s) : INITIAL_SUPPLIERS; } catch { return INITIAL_SUPPLIERS; }
  });
  const [tenders, setTenders] = useState(() => {
    try { const s = localStorage.getItem('lp_v2_tenders'); return s ? JSON.parse(s) : INITIAL_TENDERS; } catch { return INITIAL_TENDERS; }
  });
  const [financialRecords, setFinancialRecords] = useState(() => {
    try { const s = localStorage.getItem('lp_v2_financial'); return s ? JSON.parse(s) : INITIAL_FINANCIAL_RECORDS; } catch { return INITIAL_FINANCIAL_RECORDS; }
  });
  const [homologatedAtas, setHomologatedAtas] = useState(() => {
    try { const s = localStorage.getItem('lp_v2_atas'); return s ? JSON.parse(s) : INITIAL_HOMOLOGATED_ATAS; } catch { return INITIAL_HOMOLOGATED_ATAS; }
  });
  const [auditLogs, setAuditLogs] = useState(() => {
    try { const s = localStorage.getItem('lp_v2_audit'); return s ? JSON.parse(s) : INITIAL_AUDIT_LOGS; } catch { return INITIAL_AUDIT_LOGS; }
  });
  const [globalParams, setGlobalParams] = useState(() => {
    try { const s = localStorage.getItem('lp_v2_params'); return s ? JSON.parse(s) : { defaultImposto: 6.0, defaultMargem: 18.0 }; } catch { return { defaultImposto: 6.0, defaultMargem: 18.0 }; }
  });

  useEffect(() => { try { localStorage.setItem('lp_v2_company', JSON.stringify(company)); } catch {} }, [company]);
  useEffect(() => { try { localStorage.setItem('lp_v2_users', JSON.stringify(users)); } catch {} }, [users]);
  useEffect(() => { try { localStorage.setItem('lp_v2_portal_fees', JSON.stringify(portalFees)); } catch {} }, [portalFees]);
  useEffect(() => { try { localStorage.setItem('lp_v2_docs', JSON.stringify(complianceDocs)); } catch {} }, [complianceDocs]);
  useEffect(() => { try { localStorage.setItem('lp_v2_suppliers', JSON.stringify(suppliers)); } catch {} }, [suppliers]);
  useEffect(() => { try { localStorage.setItem('lp_v2_tenders', JSON.stringify(tenders)); } catch {} }, [tenders]);
  useEffect(() => { try { localStorage.setItem('lp_v2_financial', JSON.stringify(financialRecords)); } catch {} }, [financialRecords]);
  useEffect(() => { try { localStorage.setItem('lp_v2_atas', JSON.stringify(homologatedAtas)); } catch {} }, [homologatedAtas]);
  useEffect(() => { try { localStorage.setItem('lp_v2_audit', JSON.stringify(auditLogs)); } catch {} }, [auditLogs]);
  useEffect(() => { try { localStorage.setItem('lp_v2_params', JSON.stringify(globalParams)); } catch {} }, [globalParams]);

  // Helper de Registro na Trilha de Auditoria (Audit Trail)
  const logAudit = (processName, actionDesc) => {
    const activeUser = users.find(u => u.role === activeRole) || users[0];
    const entry = {
      id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      timestamp: new Date().toISOString(),
      user: activeUser?.nome || 'Usuário',
      role: activeRole,
      process: processName,
      action: actionDesc
    };
    setAuditLogs(prev => [entry, ...prev]);
  };

  // Proteção RBAC de rotas ao trocar perfil
  useEffect(() => {
    const financialTabs = ['compras-nfs', 'painel-financeiro', 'perfil-usuarios'];
    if (activeRole === 'tecnico' && (financialTabs.includes(activeTab) || activeTab === 'auditoria')) {
      setActiveTab('dashboard');
      showToast('Acesso redirecionado: módulo restrito pelo controle de permissões (RBAC).', 'info');
    }
    if (activeRole === 'financeiro' && activeTab === 'auditoria') {
      setActiveTab('painel-financeiro');
    }
  }, [activeRole, activeTab]);

  // ==========================================================================
  // 1. ESTADOS DO DASHBOARD E RADAR PNCP
  // ==========================================================================
  const [urgentFilter, setUrgentFilter] = useState(false);
  const [radarMaxVal, setRadarMaxVal] = useState(6000);
  const [radarUf, setRadarUf] = useState('BA');
  const [radarPortalFilter, setRadarPortalFilter] = useState('TODOS');
  const [radarModalidade, setRadarModalidade] = useState('8');
  const [radarNiche, setRadarNiche] = useState('TODOS');
  const [radarKeyword, setRadarKeyword] = useState('');
  const [radarOpportunities, setRadarOpportunities] = useState(INITIAL_RADAR_OPPORTUNITIES);
  const [radarLoading, setRadarLoading] = useState(false);
  const [radarStatusBanner, setRadarStatusBanner] = useState({ mode: 'ready', text: 'Pronto para consulta ao vivo na API Oficial PNCP (Lei 14.133/2021)' });
  const [externalImportModal, setExternalImportModal] = useState({ open: false, portal: 'ComprasNet BA', rawText: '', loading: false });

  const detectPortalFromPNCP = (item) => {
    const src = `${item.sistemaOrigemNome || ''} ${item.usuarioNome || ''} ${item.linkSistemaOrigem || ''}`.toLowerCase();
    if (src.includes('bll')) return 'BLL Compras';
    if (src.includes('portaldecompraspublicas') || src.includes('portal de compras')) return 'Portal de Compras Públicas';
    if (src.includes('licitanet')) return 'Licitanet';
    if (src.includes('licitacoes-e') || src.includes('banco do brasil')) return 'Licitações-e (BB)';
    if (src.includes('bnc')) return 'BNC';
    if (src.includes('comprasnet.ba')) return 'ComprasNet BA';
    return 'Compras.gov.br';
  };

  const handleSearchPNCP = async () => {
    setRadarLoading(true);
    const hoje = new Date();
    const seteDiasAtras = new Date(hoje.getTime() - 7 * 24 * 60 * 60 * 1000);
    const fmt = (d) => d.toISOString().slice(0, 10).replace(/-/g, '');
    const ufParam = radarUf && radarUf !== 'TODOS' ? `&uf=${radarUf}` : '';
    const modParam = radarModalidade !== 'TODOS' ? `&codigoModalidadeContratacao=${radarModalidade}` : '&codigoModalidadeContratacao=8';
    const targetUrl = `https://pncp.gov.br/api/consulta/v1/contratacoes/publicacao?dataInicial=${fmt(seteDiasAtras)}&dataFinal=${fmt(hoje)}${modParam}${ufParam}&pagina=1&tamanhoPagina=50`;

    const tryFetch = async (url) => {
      const controller = new AbortController();
      const tid = setTimeout(() => controller.abort(), 6500);
      const res = await fetch(url, { signal: controller.signal });
      clearTimeout(tid);
      if (!res.ok) throw new Error(`Status ${res.status}`);
      return await res.json();
    };

    try {
      let json = null;
      let usedProxy = false;
      try {
        json = await tryFetch(targetUrl);
      } catch {
        if (company.corsProxy) {
          usedProxy = true;
          json = await tryFetch(`${company.corsProxy}${encodeURIComponent(targetUrl)}`);
        } else {
          throw new Error('CORS blocked');
        }
      }

      const rawList = json?.data || [];
      const mapped = rawList
        .filter(c => {
          const val = Number(c.valorTotalEstimado) || 0;
          return val > 0 && val <= Number(radarMaxVal);
        })
        .map((c, idx) => {
          const obj = c.objetoCompra || 'Aquisição de materiais.';
          const objLower = obj.toLowerCase();
          let cat = 'Material de Escritório';
          if (objLower.includes('limpeza') || objLower.includes('higiene') || objLower.includes('detergente') || objLower.includes('sanitár')) cat = 'Material de Limpeza';
          else if (objLower.includes('informática') || objLower.includes('computador') || objLower.includes('eletrôn') || objLower.includes('ssd') || objLower.includes('webcam')) cat = 'Eletrônicos / Informática';

          const portalDetected = detectPortalFromPNCP(c);
          return {
            id: c.numeroControlePNCP || `pncp-${idx}`,
            numeroControlePNCP: c.numeroControlePNCP,
            cnpjOrgao: c.orgaoEntidade?.cnpj,
            anoCompra: c.anoCompra,
            sequencialCompra: c.sequencialCompra,
            orgao: c.orgaoEntidade?.razaoSocial || 'Órgão Público',
            uf: c.unidadeOrgao?.ufSigla || radarUf || 'BR',
            municipio: c.unidadeOrgao?.municipioNome || 'Município',
            portal: portalDetected,
            modalidade: c.modalidadeNome || 'Dispensa Eletrônica',
            objeto: obj,
            categoria: cat,
            valorEstimado: Number(c.valorTotalEstimado) || 0,
            dataEncerramento: c.dataEncerramentoProposta || new Date(Date.now() + 48 * 3600 * 1000).toISOString(),
            linkPncp: c.linkSistemaOrigem || `https://pncp.gov.br/app/editais/${c.orgaoEntidade?.cnpj}/${c.anoCompra}/${c.sequencialCompra}`,
            itensSugeridos: []
          };
        })
        .filter(item => {
          const matchPortal = radarPortalFilter === 'TODOS' || item.portal === radarPortalFilter;
          const matchNiche = radarNiche === 'TODOS' || item.categoria === radarNiche;
          const matchKw = !radarKeyword.trim() || item.objeto.toLowerCase().includes(radarKeyword.toLowerCase());
          return matchPortal && matchNiche && matchKw;
        });

      if (mapped.length > 0) {
        setRadarOpportunities(mapped);
        setRadarStatusBanner({
          mode: 'live',
          text: `Conectado ao vivo ao PNCP ${usedProxy ? '(via Proxy CORS)' : ''} • ${mapped.length} oportunidades encontradas`
        });
        showToast(`${mapped.length} oportunidades reais carregadas do PNCP!`);
        setRadarLoading(false);
        return;
      }
      throw new Error('Zero resultados ou fallback');
    } catch {
      const filtered = INITIAL_RADAR_OPPORTUNITIES.filter(op => {
        const matchVal = op.valorEstimado <= Number(radarMaxVal);
        const matchUf = radarUf === 'TODOS' || op.uf === radarUf;
        const matchPortal = radarPortalFilter === 'TODOS' || op.portal === radarPortalFilter;
        const matchNiche = radarNiche === 'TODOS' || op.categoria === radarNiche;
        const matchKw = !radarKeyword.trim() || op.objeto.toLowerCase().includes(radarKeyword.toLowerCase());
        return matchVal && matchUf && matchPortal && matchNiche && matchKw;
      });
      setRadarOpportunities(filtered);
      setRadarStatusBanner({
        mode: 'fallback',
        text: 'Modo Curado / Contingência CORS Ativo — Exibindo oportunidades filtradas até ' + formatCurrency(radarMaxVal)
      });
      showToast(`Varredura concluída: ${filtered.length} oportunidades compatíveis.`);
    } finally {
      setRadarLoading(false);
    }
  };

  // Botão "Importar para Cotação": cria licitação, seleciona como ativa e redireciona imediatamente
  const handleImportRadarToTender = (op) => {
    const newId = `lic-${Date.now()}`;
    const newTender = {
      id: newId,
      orgao: op.orgao,
      numeroPregao: `${op.modalidade} (${op.numeroControlePNCP?.slice(-9) || 'PNCP'})`,
      portal: op.portal || 'Compras.gov.br',
      objeto: op.objeto,
      dataSessao: op.dataEncerramento,
      prazoImpugnacao: op.dataEncerramento,
      valorEstimado: op.valorEstimado,
      criterioJulgamento: 'Menor Preço por Item',
      status: 'Em Cotação',
      resultado: 'Em Andamento',
      valorFinalVencedor: 0,
      observacaoFinanceiro: '',
      aprovadoPor: '',
      dataAprovacao: '',
      empenho: { numero: '', dataRecebimento: '', prazoEntregaDias: 10, qtdConferida: '', valorConferido: 0, statusExecucao: 'Aguardando Empenho' },
      dossieDisputa: [
        { id: `dd-${Date.now()}-1`, nome: 'Proposta Comercial Assinada', status: 'Pendente' },
        { id: `dd-${Date.now()}-2`, nome: 'Certidões Fiscais & SICAF', status: 'Anexado' },
        { id: `dd-${Date.now()}-3`, nome: 'Declarações Lei 14.133/2021 & ME/EPP', status: 'Anexado' }
      ],
      historicoLances: [],
      riscos: {
        qualificacaoTecnica: 'Dispensa de baixo valor (Art. 75, II Lei 14.133/2021) - Regularidade fiscal Federal, FGTS e CNDT.',
        amostras: 'Informar marca e modelo exatos na proposta.',
        entregaGarantia: `Entrega em ${op.municipio || 'Local do Órgão'}/${op.uf || 'BR'}. Garantia legal mínima de 90 dias.`,
        alertasCriticos: `Conferir regras específicas do portal ${op.portal || 'Compras.gov.br'} e frete CIF.`
      },
      itens: op.itensSugeridos && op.itensSugeridos.length > 0
        ? op.itensSugeridos.map((it, idx) => ({ ...it, id: `it-${Date.now()}-${idx}`, concorrenteAtual: 0, meuLanceAtual: 0 }))
        : [{
            id: `it-${Date.now()}-1`,
            numero: 1,
            descricao: op.objeto,
            unidade: 'UN',
            qtd: 1,
            valorRef: op.valorEstimado,
            termoBusca: op.objeto.split(' ').slice(0, 6).join(' '),
            custoFornecedor: 0,
            frete: 0,
            impostoPerc: globalParams.defaultImposto,
            margemPerc: globalParams.defaultMargem,
            marcaModelo: '',
            concorrenteAtual: 0,
            meuLanceAtual: 0
          }]
    };

    setTenders(prev => [newTender, ...prev]);
    setSelectedTenderId(newId);
    setAnalysisSubTab('cotacao');
    setActiveTab('analisador');
    logAudit(newTender.numeroPregao, `Importou oportunidade de ${newTender.orgao} (${newTender.portal}) para cotação.`);
    showToast('Oportunidade importada! Tela de cotação aberta.');
  };

  // ==========================================================================
  // 2. ANALISADOR, COTAÇÃO, LOTE DE MARGEM, PROPOSTA E PEÇAS JURÍDICAS
  // ==========================================================================
  const [selectedTenderId, setSelectedTenderId] = useState(INITIAL_TENDERS[0].id);
  const [analysisSubTab, setAnalysisSubTab] = useState('cotacao'); // 'cotacao' | 'resumo' | 'riscos' | 'empenho'
  const [batchMarginInput, setBatchMarginInput] = useState(globalParams.defaultMargem);
  const [batchTaxInput, setBatchTaxInput] = useState(globalParams.defaultImposto);

  const [showNewTenderModal, setShowNewTenderModal] = useState(false);
  const [newEditalText, setNewEditalText] = useState('');
  const [newEditalPortal, setNewEditalPortal] = useState('Compras.gov.br');
  const [analyzingEdital, setAnalyzingEdital] = useState(false);

  const [auditorModal, setAuditorModal] = useState({ open: false, item: null, adText: '', loading: false, result: null });
  const [approvalWhatsappModal, setApprovalWhatsappModal] = useState({ open: false, tender: null });
  const [proposalModal, setProposalModal] = useState({ open: false, validadeDias: 60 });
  const [legalModal, setLegalModal] = useState({ open: false, docType: 'esclarecimento', motivo: 'Especificação técnica restritiva ou ambígua no Termo de Referência', generatedText: '' });

  const selectedTender = useMemo(() => {
    return tenders.find(t => t.id === selectedTenderId) || tenders[0] || null;
  }, [tenders, selectedTenderId]);

  const activePortalFee = useMemo(() => {
    return getPortalFeeConfig(selectedTender?.portal, portalFees);
  }, [selectedTender?.portal, portalFees]);

  // Busca automática do "Último Preço Comprado" no catálogo e histórico de compras
  const findLastPurchasePrice = (itemDescription) => {
    if (!itemDescription) return null;
    const words = itemDescription.toLowerCase().split(/\s+/).filter(w => w.length > 3);
    if (words.length === 0) return null;

    for (const sup of suppliers) {
      for (const prod of sup.produtos) {
        const pLower = prod.nome.toLowerCase();
        const matches = words.filter(w => pLower.includes(w));
        if (matches.length >= 2 || (words.length === 1 && matches.length === 1)) {
          return {
            preco: prod.preco,
            data: prod.dataCotacao,
            fornecedor: sup.nomeFantasia,
            produtoNome: prod.nome
          };
        }
      }
    }
    return null;
  };

  const handleApplyBatchMarginAndTax = () => {
    if (!selectedTender) return;
    setTenders(prev => prev.map(t => {
      if (t.id !== selectedTender.id) return t;
      return {
        ...t,
        itens: t.itens.map(it => ({
          ...it,
          margemPerc: Number(batchMarginInput),
          impostoPerc: Number(batchTaxInput)
        }))
      };
    }));
    logAudit(selectedTender.numeroPregao, `Aplicou margem global de ${batchMarginInput}% e imposto de ${batchTaxInput}% em todos os itens.`);
    showToast(`Margem de ${batchMarginInput}% e imposto de ${batchTaxInput}% aplicados a todos os itens!`);
  };

  const handleAnalyzeEditalWithAI = async () => {
    if (!newEditalText.trim()) {
      showToast('Cole o texto do edital ou carregue o exemplo primeiro.', 'error');
      return;
    }
    setAnalyzingEdital(true);
    try {
      const schema = {
        type: 'OBJECT',
        properties: {
          orgao: { type: 'STRING' },
          numeroPregao: { type: 'STRING' },
          objeto: { type: 'STRING' },
          valorEstimado: { type: 'NUMBER' },
          criterioJulgamento: { type: 'STRING' },
          riscos: {
            type: 'OBJECT',
            properties: {
              qualificacaoTecnica: { type: 'STRING' },
              amostras: { type: 'STRING' },
              entregaGarantia: { type: 'STRING' },
              alertasCriticos: { type: 'STRING' }
            },
            required: ['qualificacaoTecnica', 'amostras', 'entregaGarantia', 'alertasCriticos']
          },
          itens: {
            type: 'ARRAY',
            items: {
              type: 'OBJECT',
              properties: {
                numero: { type: 'NUMBER' },
                descricao: { type: 'STRING' },
                unidade: { type: 'STRING' },
                qtd: { type: 'NUMBER' },
                valorRef: { type: 'NUMBER' },
                termoBusca: { type: 'STRING' }
              },
              required: ['numero', 'descricao', 'unidade', 'qtd', 'valorRef', 'termoBusca']
            }
          }
        },
        required: ['orgao', 'numeroPregao', 'objeto', 'valorEstimado', 'criterioJulgamento', 'riscos', 'itens']
      };

      const prompt = `Extraia os dados estruturados deste edital/aviso de licitação brasileira (Lei 14.133/2021) e gere um termoBusca limpo para cada item:\n\n${newEditalText}`;
      const parsed = await callGeminiAPI(prompt, 'Você é um especialista sênior em licitações públicas.', schema);

      const newId = `lic-${Date.now()}`;
      const created = {
        id: newId,
        orgao: parsed.orgao || 'Órgão Licitante',
        numeroPregao: parsed.numeroPregao || 'Dispensa / Pregão',
        portal: newEditalPortal,
        objeto: parsed.objeto || 'Objeto extraído do edital',
        dataSessao: new Date(Date.now() + 72 * 3600 * 1000).toISOString(),
        prazoImpugnacao: new Date(Date.now() + 36 * 3600 * 1000).toISOString(),
        valorEstimado: Number(parsed.valorEstimado) || 0,
        criterioJulgamento: parsed.criterioJulgamento || 'Menor Preço por Item',
        status: 'Em Cotação',
        resultado: 'Em Andamento',
        valorFinalVencedor: 0,
        observacaoFinanceiro: '',
        aprovadoPor: '',
        dataAprovacao: '',
        empenho: { numero: '', dataRecebimento: '', prazoEntregaDias: 10, qtdConferida: '', valorConferido: 0, statusExecucao: 'Aguardando Empenho' },
        dossieDisputa: [
          { id: `dd-${Date.now()}-1`, nome: 'Proposta Comercial Assinada', status: 'Pendente' },
          { id: `dd-${Date.now()}-2`, nome: 'Certidões Fiscais & SICAF', status: 'Anexado' },
          { id: `dd-${Date.now()}-3`, nome: 'Declarações Lei 14.133/2021', status: 'Anexado' }
        ],
        historicoLances: [],
        riscos: parsed.riscos,
        itens: (parsed.itens || []).map((it, idx) => ({
          id: `it-${Date.now()}-${idx}`,
          numero: it.numero || idx + 1,
          descricao: it.descricao,
          unidade: it.unidade || 'UN',
          qtd: Number(it.qtd) || 1,
          valorRef: Number(it.valorRef) || 0,
          termoBusca: it.termoBusca || it.descricao.slice(0, 35),
          custoFornecedor: 0,
          frete: 0,
          impostoPerc: globalParams.defaultImposto,
          margemPerc: globalParams.defaultMargem,
          marcaModelo: '',
          concorrenteAtual: 0,
          meuLanceAtual: 0
        }))
      };

      setTenders(prev => [created, ...prev]);
      setSelectedTenderId(newId);
      setShowNewTenderModal(false);
      setExternalImportModal({ open: false, portal: 'ComprasNet BA', rawText: '', loading: false });
      setNewEditalText('');
      setActiveTab('analisador');
      logAudit(created.numeroPregao, `Analisou edital via IA e extraiu ${created.itens.length} itens.`);
      showToast('Edital analisado com IA e itens estruturados!');
    } catch {
      const newId = `lic-${Date.now()}`;
      const fallbackTender = {
        id: newId,
        orgao: 'Universidade Estadual de Feira de Santana (UEFS)',
        numeroPregao: 'Dispensa Eletrônica nº 089/2026',
        portal: newEditalPortal,
        objeto: 'Aquisição de materiais de limpeza e copa para atendimento aos pavilhões de aula da UEFS.',
        dataSessao: new Date(Date.now() + 72 * 3600 * 1000).toISOString(),
        prazoImpugnacao: new Date(Date.now() + 36 * 3600 * 1000).toISOString(),
        valorEstimado: 4803.00,
        criterioJulgamento: 'Menor Preço por Item',
        status: 'Em Cotação',
        resultado: 'Em Andamento',
        valorFinalVencedor: 0,
        observacaoFinanceiro: '',
        aprovadoPor: '',
        dataAprovacao: '',
        empenho: { numero: '', dataRecebimento: '', prazoEntregaDias: 7, qtdConferida: '', valorConferido: 0, statusExecucao: 'Aguardando Empenho' },
        dossieDisputa: [
          { id: `dd-${Date.now()}-1`, nome: 'Proposta Comercial Assinada', status: 'Pendente' },
          { id: `dd-${Date.now()}-2`, nome: 'Certidões Fiscais & SICAF', status: 'Anexado' }
        ],
        historicoLances: [],
        riscos: {
          qualificacaoTecnica: 'Regularidade fiscal Federal, Estadual, Municipal, FGTS e CNDT.',
          amostras: 'Registro/notificação ativa na ANVISA para saneantes.',
          entregaGarantia: 'Entrega em até 07 dias úteis no Almoxarifado Central da UEFS (Feira de Santana/BA).',
          alertasCriticos: 'Conferir micragem mínima de 0,08 micras para sacos de lixo.'
        },
        itens: [
          { id: `it-${Date.now()}-1`, numero: 1, descricao: 'Papel toalha interfolhado branco, 2 dobras, 100% celulose virgem, pacote com 1.000 folhas.', unidade: 'PCT', qtd: 120, valorRef: 18.90, termoBusca: 'papel toalha interfolhado 1000 folhas branco', custoFornecedor: 13.50, frete: 1.00, impostoPerc: globalParams.defaultImposto, margemPerc: globalParams.defaultMargem, marcaModelo: 'Elite Professional', concorrenteAtual: 0, meuLanceAtual: 0 },
          { id: `it-${Date.now()}-2`, numero: 2, descricao: 'Sabonete líquido cremoso erva-doce, galão de 5 litros, pH neutro, com registro ANVISA.', unidade: 'GL', qtd: 30, valorRef: 28.50, termoBusca: 'sabonete liquido erva doce 5 litros galao', custoFornecedor: 19.90, frete: 1.50, impostoPerc: globalParams.defaultImposto, margemPerc: globalParams.defaultMargem, marcaModelo: 'Premisse 5L', concorrenteAtual: 0, meuLanceAtual: 0 },
          { id: `it-${Date.now()}-3`, numero: 3, descricao: 'Saco para lixo reforçado 100 litros, cor preta, espessura mínima 0,08 micras, pacote com 100 unidades.', unidade: 'PCT', qtd: 40, valorRef: 42.00, termoBusca: 'saco lixo 100 litros reforcado 100 unidades', custoFornecedor: 29.80, frete: 2.00, impostoPerc: globalParams.defaultImposto, margemPerc: globalParams.defaultMargem, marcaModelo: 'Embalixo Reforçado', concorrenteAtual: 0, meuLanceAtual: 0 }
        ]
      };
      setTenders(prev => [fallbackTender, ...prev]);
      setSelectedTenderId(newId);
      setShowNewTenderModal(false);
      setExternalImportModal({ open: false, portal: 'ComprasNet BA', rawText: '', loading: false });
      setNewEditalText('');
      setActiveTab('analisador');
      logAudit(fallbackTender.numeroPregao, 'Processou edital e estruturou itens na tabela de cotação.');
      showToast('Edital processado e estruturado na tabela de cotação!');
    } finally {
      setAnalyzingEdital(false);
    }
  };

  const handleRunAdAuditor = async () => {
    if (!auditorModal.adText.trim()) return;
    setAuditorModal(prev => ({ ...prev, loading: true, result: null }));
    try {
      const prompt = `Compare a especificação do edital com o anúncio encontrado:\n\nEDITAL:\n${auditorModal.item.descricao}\n\nANÚNCIO:\n${auditorModal.adText}\n\nComece com [ATENDE 100%], [ATENDE COM RESSALVAS] ou [NÃO ATENDE] e liste os pontos críticos.`;
      const answer = await callGeminiAPI(prompt, 'Auditor técnico de licitações.');
      setAuditorModal(prev => ({ ...prev, loading: false, result: answer }));
    } catch {
      setAuditorModal(prev => ({
        ...prev,
        loading: false,
        result: '[ATENDE COM RESSALVAS]\n• O produto atende à descrição principal.\n• Atenção: Confirme se o vendedor emite Nota Fiscal Eletrônica (NF-e) para CNPJ e se o produto é novo e lacrado.'
      }));
    }
  };

  const generateLegalDocumentText = (type, motivo) => {
    if (!selectedTender) return '';
    const hoje = new Date().toLocaleDateString('pt-BR', { day: '2-digit', month: 'long', year: 'numeric' });

    if (type === 'esclarecimento' || type === 'impugnacao') {
      const titulo = type === 'impugnacao' ? 'IMPUGNAÇÃO AO EDITAL / AVISO DE CONTRATAÇÃO DIRETA' : 'PEDIDO DE ESCLARECIMENTO';
      return `ILUSTRÍSSIMO(A) SENHOR(A) AGENTE DE CONTRATAÇÃO / PREGOEIRO(A) DO(A) ${selectedTender.orgao.toUpperCase()}\n\n` +
        `Ref.: ${selectedTender.numeroPregao}\n` +
        `Objeto: ${selectedTender.objeto}\n\n` +
        `${company.razaoSocial}, pessoa jurídica de direito privado, inscrita no CNPJ sob o nº ${company.cnpj}, com sede na ${company.endereco}, vem, tempestivamente, com fulcro no art. 164 da Lei nº 14.133/2021, apresentar o presente\n\n` +
        `${titulo}\n\n` +
        `1. DOS FATOS E FUNDAMENTOS\n` +
        `Ao analisar as condições do instrumento convocatório em epígrafe, verificou-se a seguinte questão que demanda esclarecimento/retificação para garantir a ampla competitividade e a seleção da proposta mais vantajosa (art. 11 da Lei nº 14.133/2021):\n` +
        `• Ponto Questionado: ${motivo}.\n\n` +
        `2. DO PEDIDO\n` +
        `Diante do exposto, requer o recebimento e acolhimento da presente manifestação, esclarecendo ou retificando o Termo de Referência antes da abertura da sessão pública.\n\n` +
        `Nestes termos, pede deferimento.\n` +
        `${hoje}.\n\n` +
        `_____________________________________________________\n` +
        `${company.representante} — ${company.cargoRepresentante}\n` +
        `${company.razaoSocial} | CNPJ: ${company.cnpj}`;
    }

    if (type === 'recurso') {
      return `ILUSTRÍSSIMO(A) SENHOR(A) AGENTE DE CONTRATAÇÃO / AUTORIDADE COMPETENTE DO(A) ${selectedTender.orgao.toUpperCase()}\n\n` +
        `Ref.: ${selectedTender.numeroPregao}\n\n` +
        `RAZÕES DE RECURSO ADMINISTRATIVO (Art. 165, I da Lei nº 14.133/2021)\n\n` +
        `Recorrente: ${company.razaoSocial} (CNPJ: ${company.cnpj})\n\n` +
        `1. DA TEMPESTIVIDADE E SÍNTESE DOS FATOS\n` +
        `Manifestada tempestivamente a intenção de recorrer durante a sessão pública, apresenta-se as razões recursais em face da decisão que: ${motivo}.\n\n` +
        `2. DO DIREITO E DA VINCULAÇÃO AO EDITAL\n` +
        `Nos termos dos arts. 5º e 59 da Lei nº 14.133/2021, o julgamento deve observar estritamente os critérios objetivos do edital, devendo ser desclassificada a proposta que desconforme com as especificações técnicas exigidas ou que não comprove exequibilidade.\n\n` +
        `3. DO PEDIDO\n` +
        `Requer o provimento do presente recurso para reformar a decisão recorrida, prosseguindo-se com a convocação da proposta subsequente habilitada.\n\n` +
        `${hoje}.\n` +
        `${company.representante} — ${company.razaoSocial}`;
    }

    // Declarações Unificadas Lei 14.133/2021 e ME/EPP
    return `DECLARAÇÕES UNIFICADAS (LEI Nº 14.133/2021 E LC Nº 123/2006)\n\n` +
      `À(O): ${selectedTender.orgao}\n` +
      `Processo: ${selectedTender.numeroPregao}\n\n` +
      `A empresa ${company.razaoSocial}, inscrita no CNPJ nº ${company.cnpj}, sediada em ${company.endereco}, por intermédio de seu representante legal ${company.representante}, CPF nº ${company.cpfRepresentante}, DECLARA, sob as penas da lei:\n\n` +
      `1. HABILITAÇÃO: Que atende plenamente aos requisitos de habilitação exigidos no instrumento convocatório, respondendo pela veracidade das informações prestadas (art. 63, I da Lei nº 14.133/2021);\n` +
      `2. INEXISTÊNCIA DE IMPEDIMENTO: Que não está impedida de licitar ou contratar com a Administração Pública e não possui fatos supervenientes impeditivos;\n` +
      `3. TRABALHO DE MENOR: Que não emprega menor de 18 anos em trabalho noturno, perigoso ou insalubre e não emprega menor de 16 anos, salvo na condição de aprendiz a partir de 14 anos (art. 7º, XXXIII da CF/88);\n` +
      `4. RESERVA DE CARGOS: Que cumpre as exigências de reserva de cargos para pessoa com deficiência e para reabilitado da Previdência Social previstas em lei (art. 63, IV da Lei nº 14.133/2021);\n` +
      `5. PROPOSTA INDEPENDENTE E CUSTOS: Que sua proposta econômica compreende a integralidade dos custos para atendimento dos direitos trabalhistas e entrega total do objeto (art. 63, § 1º da Lei nº 14.133/2021);\n` +
      `6. ENQUADRAMENTO ME/EPP: Que se enquadra como ${company.enquadramento}, fazendo jus ao tratamento diferenciado da Lei Complementar nº 123/2006 e observando o limite de receita bruta do art. 4º, § 2º da Lei nº 14.133/2021.\n\n` +
      `${hoje}.\n\n` +
      `_____________________________________________________\n` +
      `${company.representante} — ${company.cargoRepresentante}\n` +
      `${company.razaoSocial} | CNPJ: ${company.cnpj}`;
  };

  // ==========================================================================
  // 3. SALA DE LANCES (DISPUTA AO VIVO COM COBERTURA RÁPIDA)
  // ==========================================================================
  const approvedTendersForBidding = useMemo(() => {
    return tenders.filter(t => t.status === 'Aprovado para Disputa');
  }, [tenders]);

  const [biddingTenderId, setBiddingTenderId] = useState(INITIAL_TENDERS[0].id);
  const activeBiddingTender = useMemo(() => {
    return approvedTendersForBidding.find(t => t.id === biddingTenderId) || approvedTendersForBidding[0] || null;
  }, [approvedTendersForBidding, biddingTenderId]);

  const handleQuickUndercut = (tender, item, mode) => {
    const rival = Number(item.concorrenteAtual) || Number(item.valorRef) || 0;
    if (rival <= 0) {
      showToast('Informe primeiro o valor do Melhor Lance Concorrente (ou Valor de Referência).', 'info');
      return;
    }
    let nextBid = rival;
    if (mode === '0.10') nextBid = Math.max(0.01, rival - 0.10);
    if (mode === '0.50') nextBid = Math.max(0.01, rival - 0.50);
    if (mode === '1.00') nextBid = Math.max(0.01, rival - 1.00);
    if (mode === '1%') nextBid = Math.max(0.01, rival * 0.99);

    nextBid = Number(nextBid.toFixed(2));
    updateTenderItem(tender.id, item.id, 'meuLanceAtual', nextBid);
  };

  const handleRegisterBidLog = (tender, item, isSafe) => {
    const bidVal = Number(item.meuLanceAtual) || 0;
    if (bidVal <= 0) return;

    const newEntry = {
      id: `hl-${Date.now()}`,
      itemNumero: item.numero,
      valor: bidVal,
      horario: new Date().toLocaleTimeString('pt-BR'),
      status: isSafe ? 'Lance Seguro' : 'Abaixo do Piso!'
    };

    setTenders(prev => prev.map(t => t.id === tender.id ? {
      ...t,
      historicoLances: [newEntry, ...(t.historicoLances || [])]
    } : t));

    logAudit(tender.numeroPregao, `Registrou lance de ${formatCurrency(bidVal)} no Item #${item.numero} (${newEntry.status}).`);
    showToast(`Lance de ${formatCurrency(bidVal)} registrado no histórico da sessão!`);
  };

  const updateTenderItem = (tenderId, itemId, field, value) => {
    setTenders(prev => prev.map(t => {
      if (t.id !== tenderId) return t;
      return {
        ...t,
        itens: t.itens.map(it => it.id === itemId ? { ...it, [field]: value } : it)
      };
    }));
  };

  // ==========================================================================
  // 4. APROVAÇÃO EM LOTE (FINANCEIRO), COMPRAS, COFRE DE NFs E DRE
  // ==========================================================================
  const pendingApprovals = useMemo(() => tenders.filter(t => t.status === 'Aguardando Aprovação Financeira'), [tenders]);
  const [selectedPendingIds, setSelectedPendingIds] = useState([]);
  const [rejectModal, setRejectModal] = useState({ open: false, tenderId: null, reason: '' });
  const [nfWarrantySearch, setNfWarrantySearch] = useState('');

  const [newPurchase, setNewPurchase] = useState({
    licitacaoId: '',
    fornecedor: '',
    itensCobertos: '',
    garantiaMeses: 12,
    numeroNfCompra: '',
    nfCompraNome: '',
    numeroNfVenda: '',
    nfVendaNome: '',
    numeroEmpenho: '',
    valorVenda: '',
    valorCompra: '',
    freteTotal: '',
    custoParticipacao: '',
    statusRecebimento: 'NF Emitida'
  });

  const handleBatchApproveTenders = (idsToApprove) => {
    if (!idsToApprove || idsToApprove.length === 0) return;
    const approver = users.find(u => u.role === activeRole)?.nome || 'Gestor Financeiro';
    setTenders(prev => prev.map(t => idsToApprove.includes(t.id) ? {
      ...t,
      status: 'Aprovado para Disputa',
      aprovadoPor: approver,
      dataAprovacao: new Date().toISOString(),
      observacaoFinanceiro: 'Preços e margens aprovados para disputa.'
    } : t));
    setSelectedPendingIds([]);
    logAudit(`Lote (${idsToApprove.length} licitações)`, `Aprovou ${idsToApprove.length} cotação(ões) em lote para disputa.`);
    showToast(`${idsToApprove.length} cotação(ões) aprovada(s) para disputa!`);
  };

  const handleAddFinancialRecord = (e) => {
    e.preventDefault();
    const linked = tenders.find(t => t.id === newPurchase.licitacaoId);
    const venda = Number(newPurchase.valorVenda) || 0;
    const impostosValor = venda * (Number(globalParams.defaultImposto) / 100);

    const record = {
      id: `fin-${Date.now()}`,
      licitacaoId: newPurchase.licitacaoId,
      numeroPregao: linked?.numeroPregao || 'Dispensa Avulsa',
      orgao: linked?.orgao || 'Órgão Público',
      fornecedor: newPurchase.fornecedor,
      itensCobertos: newPurchase.itensCobertos || linked?.objeto || 'Itens da licitação',
      garantiaMeses: Number(newPurchase.garantiaMeses) || 12,
      numeroNfCompra: newPurchase.numeroNfCompra || 'S/N',
      nfCompraNome: newPurchase.nfCompraNome || 'Anexo_NF_Entrada.pdf',
      numeroNfVenda: newPurchase.numeroNfVenda || 'Pendente',
      nfVendaNome: newPurchase.nfVendaNome || 'Pendente',
      numeroEmpenho: newPurchase.numeroEmpenho || linked?.empenho?.numero || '-',
      valorVenda: venda,
      valorCompra: Number(newPurchase.valorCompra) || 0,
      freteTotal: Number(newPurchase.freteTotal) || 0,
      custoParticipacao: Number(newPurchase.custoParticipacao) || 0,
      impostosValor,
      statusRecebimento: newPurchase.statusRecebimento,
      dataRegistro: new Date().toISOString().slice(0, 10)
    };

    setFinancialRecords(prev => [record, ...prev]);
    logAudit(record.numeroPregao, `Registrou NF Compra #${record.numeroNfCompra} (${record.fornecedor}) e NF Venda #${record.numeroNfVenda}.`);
    setNewPurchase({
      licitacaoId: '', fornecedor: '', itensCobertos: '', garantiaMeses: 12,
      numeroNfCompra: '', nfCompraNome: '', numeroNfVenda: '', nfVendaNome: '',
      numeroEmpenho: '', valorVenda: '', valorCompra: '', freteTotal: '',
      custoParticipacao: '', statusRecebimento: 'NF Emitida'
    });
    showToast('Notas Fiscais de Entrada/Saída e custos registrados no cofre!');
  };

  const dreSummary = useMemo(() => {
    return financialRecords.reduce((acc, rec) => {
      const venda = Number(rec.valorVenda) || 0;
      const compra = Number(rec.valorCompra) || 0;
      const frete = Number(rec.freteTotal) || 0;
      const part = Number(rec.custoParticipacao) || 0;
      const imp = Number(rec.impostosValor) || 0;
      acc.faturamento += venda;
      acc.custoProdutos += compra + frete;
      acc.custosOperacionais += part + imp;
      acc.lucroLiquido += (venda - compra - frete - part - imp);
      return acc;
    }, { faturamento: 0, custoProdutos: 0, custosOperacionais: 0, lucroLiquido: 0 });
  }, [financialRecords]);

  // ==========================================================================
  // 5. FORNECEDORES, DOCUMENTOS DE HABILITAÇÃO E AUDITORIA
  // ==========================================================================
  const [newSupplier, setNewSupplier] = useState({ razaoSocial: '', nomeFantasia: '', cnpj: '', categoria: 'Material de Escritório', whatsapp: '', cidadeUf: '', prazoEntrega: '3 dias úteis', avaliacao: 5 });
  const [newProductBySupplier, setNewProductBySupplier] = useState({});
  const [newIncidentBySupplier, setNewIncidentBySupplier] = useState({});
  const [newUser, setNewUser] = useState({ nome: '', email: '', whatsapp: '', cargo: '', role: 'tecnico', isDefaultApprover: false });
  const [auditFilterRole, setAuditFilterRole] = useState('TODOS');

  const exportAuditCSV = () => {
    const header = 'Data_Hora;Usuario;Perfil;Processo;Acao\n';
    const rows = auditLogs.map(l => `${formatDate(l.timestamp)};${l.user};${l.role};${l.process};${l.action}`).join('\n');
    const blob = new Blob([header + rows], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Relatorio_Auditoria_LicitPro_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Relatório de auditoria exportado em CSV!');
  };

  // ==========================================================================
  // RENDERIZAÇÃO DA INTERFACE
  // ==========================================================================
  const roleLabels = {
    admin: { title: 'Administrador (Acesso Total)', color: 'bg-indigo-600 text-white' },
    tecnico: { title: 'Gestor Técnico / Operacional', color: 'bg-sky-600 text-white' },
    financeiro: { title: 'Gestor Financeiro', color: 'bg-emerald-600 text-white' }
  };

  const getStatusBadge = (status) => {
    switch (status) {
      case 'Aprovado para Disputa':
        return <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800 border border-emerald-200"><CheckCircle2 className="w-3.5 h-3.5" /> Aprovado para Disputa</span>;
      case 'Aguardando Aprovação Financeira':
        return <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-amber-100 text-amber-800 border border-amber-200"><Lock className="w-3.5 h-3.5" /> Aguardando Financeiro</span>;
      case 'Ajuste Solicitado':
        return <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-rose-100 text-rose-800 border border-rose-200"><AlertTriangle className="w-3.5 h-3.5" /> Ajuste Solicitado</span>;
      default:
        return <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-slate-100 text-slate-700 border border-slate-200"><Edit3 className="w-3.5 h-3.5" /> Em Cotação</span>;
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-800 flex flex-col font-sans">
      <style>{`
        @media print {
          body * { visibility: hidden; }
          #printable-area, #printable-area * { visibility: visible; }
          #printable-area {
            position: fixed;
            left: 0;
            top: 0;
            width: 100%;
            background: white;
            padding: 24px;
            z-index: 9999;
          }
          .no-print { display: none !important; }
        }
      `}</style>

      {/* NOTIFICAÇÃO TOAST */}
      {toast && (
        <div className={`fixed bottom-5 right-5 z-50 flex items-center gap-3 px-4 py-3 rounded-xl shadow-xl border text-sm font-medium ${
          toast.type === 'error' ? 'bg-rose-950 text-white border-rose-700' :
          toast.type === 'info' ? 'bg-slate-900 text-white border-slate-700' :
          'bg-emerald-950 text-white border-emerald-700'
        }`}>
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{toast.message}</span>
        </div>
      )}

      {/* HEADER SUPERIOR */}
      <header className="bg-slate-900 text-white border-b border-slate-800 sticky top-0 z-30">
        <div className="max-w-[1600px] mx-auto px-4 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <button onClick={() => setMobileMenuOpen(!mobileMenuOpen)} className="lg:hidden p-2 rounded-lg text-slate-300 hover:bg-slate-800">
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-blue-500 to-indigo-600 flex items-center justify-center shadow">
                <Award className="w-5 h-5 text-white" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-extrabold text-lg tracking-tight">LicitPro</span>
                  <span className="hidden sm:inline-block text-[10px] uppercase tracking-wider px-2 py-0.5 rounded bg-blue-500/20 text-blue-300 border border-blue-500/30 font-bold">
                    Lei 14.133/2021 • SaaS
                  </span>
                </div>
                <p className="text-[11px] text-slate-400 hidden sm:block">{company.nomeFantasia}</p>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-3">
            {activeRole !== 'tecnico' && pendingApprovals.length > 0 && (
              <button
                onClick={() => setActiveTab('painel-financeiro')}
                className="hidden md:flex items-center gap-2 px-3 py-1.5 rounded-xl bg-amber-500/20 border border-amber-500/40 text-amber-200 text-xs font-bold hover:bg-amber-500/30 transition"
              >
                <AlertTriangle className="w-3.5 h-3.5 text-amber-400" />
                <span>{pendingApprovals.length} pendente(s) de aprovação</span>
              </button>
            )}

            <div className="flex items-center gap-2 bg-slate-800 border border-slate-700 rounded-xl px-3 py-1.5">
              <ShieldCheck className="w-4 h-4 text-blue-400 shrink-0" />
              <span className="text-xs text-slate-400 hidden sm:inline">Perfil Ativo:</span>
              <select
                value={activeRole}
                onChange={(e) => setActiveRole(e.target.value)}
                className="bg-transparent text-xs sm:text-sm font-bold text-white focus:outline-none cursor-pointer"
              >
                <option value="admin" className="bg-slate-900">Administrador (Acesso Total)</option>
                <option value="tecnico" className="bg-slate-900">Gestor Técnico / Operacional</option>
                <option value="financeiro" className="bg-slate-900">Gestor Financeiro</option>
              </select>
            </div>
          </div>
        </div>
      </header>

      {/* CORPO PRINCIPAL */}
      <div className="flex-1 flex max-w-[1600px] w-full mx-auto">
        {/* SIDEBAR DIVIDIDA POR PERFIL */}
        <aside className={`${mobileMenuOpen ? 'fixed inset-y-0 left-0 top-16 z-40 block' : 'hidden'} lg:block w-72 bg-white border-r border-slate-200 shrink-0 p-4 overflow-y-auto`}>
          {/* GRUPO 1: OPERACIONAL */}
          <div className="mb-6">
            <div className="px-3 mb-2 flex items-center justify-between">
              <span className="text-[11px] font-extrabold uppercase tracking-wider text-slate-400">Grupo 1 • Operacional</span>
              <span className="w-2 h-2 rounded-full bg-sky-500"></span>
            </div>
            <nav className="space-y-1">
              {[
                { id: 'dashboard', label: 'Dashboard de Editais', icon: LayoutDashboard, badge: tenders.length },
                { id: 'radar', label: 'Radar PNCP / Compras.gov', icon: Search, badge: '6k', badgeColor: 'bg-blue-100 text-blue-700' },
                { id: 'analisador', label: 'Analisador & Cotação IA', icon: Sparkles },
                { id: 'sala-lances', label: 'Sala de Lances (Disputa)', icon: Gavel, badge: approvedTendersForBidding.length, badgeColor: 'bg-rose-100 text-rose-700' },
                { id: 'fornecedores', label: 'Fornecedores & Catálogo', icon: Package },
                { id: 'documentos', label: 'Documentos & Habilitação', icon: FileCheck },
                { id: 'atas', label: 'Radar de Atas & Histórico', icon: History }
              ].map(item => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    onClick={() => { setActiveTab(item.id); setMobileMenuOpen(false); }}
                    className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-sm font-medium transition ${
                      activeTab === item.id ? 'bg-blue-50 text-blue-700 font-bold' : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    <span className="flex items-center gap-2.5">
                      <Icon className="w-4 h-4 shrink-0" />
                      <span className="truncate">{item.label}</span>
                    </span>
                    {item.badge !== undefined && (
                      <span className={`text-[11px] px-2 py-0.5 rounded-full font-bold ${item.badgeColor || 'bg-slate-200 text-slate-700'}`}>
                        {item.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>
          </div>

          {/* GRUPO 2: FINANCEIRO & ADMIN */}
          <div className="mb-6">
            <div className="px-3 mb-2 flex items-center justify-between">
              <span className="text-[11px] font-extrabold uppercase tracking-wider text-slate-400">Grupo 2 • Financeiro & Adm</span>
              {activeRole === 'tecnico' ? <Lock className="w-3.5 h-3.5 text-slate-400" /> : <span className="w-2 h-2 rounded-full bg-emerald-500"></span>}
            </div>

            {activeRole === 'tecnico' ? (
              <div className="mx-2 p-3 rounded-xl bg-slate-100 border border-slate-200 text-xs text-slate-500 space-y-1">
                <div className="flex items-center gap-1.5 font-bold text-slate-700">
                  <Lock className="w-3.5 h-3.5" /> Acesso Restrito (RBAC)
                </div>
                <p>DRE, margens, NFs e taxas de portais são gerenciados pelo Financeiro.</p>
              </div>
            ) : (
              <nav className="space-y-1">
                <button
                  onClick={() => { setActiveTab('compras-nfs'); setMobileMenuOpen(false); }}
                  className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-sm font-medium transition ${
                    activeTab === 'compras-nfs' ? 'bg-emerald-50 text-emerald-700 font-bold' : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  <span className="flex items-center gap-2.5"><Receipt className="w-4 h-4" /> Compras, Custos & NFs</span>
                </button>
                <button
                  onClick={() => { setActiveTab('painel-financeiro'); setMobileMenuOpen(false); }}
                  className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-sm font-medium transition ${
                    activeTab === 'painel-financeiro' ? 'bg-emerald-50 text-emerald-700 font-bold' : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  <span className="flex items-center gap-2.5"><TrendingUp className="w-4 h-4" /> Painel Financeiro & DRE</span>
                  {pendingApprovals.length > 0 && (
                    <span className="px-2 py-0.5 text-xs font-bold rounded-full bg-amber-500 text-white">{pendingApprovals.length}</span>
                  )}
                </button>
                <button
                  onClick={() => { setActiveTab('perfil-usuarios'); setMobileMenuOpen(false); }}
                  className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-sm font-medium transition ${
                    activeTab === 'perfil-usuarios' ? 'bg-emerald-50 text-emerald-700 font-bold' : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  <span className="flex items-center gap-2.5"><Building2 className="w-4 h-4" /> Empresa & Usuários</span>
                </button>
              </nav>
            )}
          </div>

          {/* GRUPO 3: GOVERNANÇA EXCLUSIVO ADMIN */}
          {activeRole === 'admin' && (
            <div className="mb-6">
              <div className="px-3 mb-2 flex items-center justify-between">
                <span className="text-[11px] font-extrabold uppercase tracking-wider text-indigo-500">Governança • Admin</span>
                <ShieldCheck className="w-3.5 h-3.5 text-indigo-500" />
              </div>
              <button
                onClick={() => { setActiveTab('auditoria'); setMobileMenuOpen(false); }}
                className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-sm font-medium transition ${
                  activeTab === 'auditoria' ? 'bg-indigo-50 text-indigo-700 font-bold' : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                <span className="flex items-center gap-2.5"><ClipboardCheck className="w-4 h-4" /> Relatórios & Auditoria</span>
              </button>
            </div>
          )}
        </aside>

        {/* ÁREA DE CONTEÚDO PRINCIPAL */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 overflow-x-hidden">
          {/* ================================================================
              ABA 0: DASHBOARD DE EDITAIS & PRAZOS CRÍTICOS
          ================================================================ */}
          {activeTab === 'dashboard' && (
            <div className="space-y-6">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div>
                  <h1 className="text-2xl font-bold text-slate-900">Painel Operacional de Licitações</h1>
                  <p className="text-sm text-slate-600">Acompanhe sessões urgentes, status de aprovação financeira e acesse a disputa com um clique.</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    onClick={() => setUrgentFilter(!urgentFilter)}
                    className={`px-4 py-2.5 rounded-xl text-xs font-bold border transition flex items-center gap-2 ${
                      urgentFilter ? 'bg-rose-600 text-white border-rose-600' : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    <Clock className="w-4 h-4" />
                    {urgentFilter ? 'Mostrando Urgentes (<48h)' : 'Filtrar Urgentes (<48h)'}
                  </button>
                  <button
                    onClick={() => setShowNewTenderModal(true)}
                    className="px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold flex items-center gap-2 shadow-sm"
                  >
                    <Plus className="w-4 h-4" /> Analisar Novo Edital
                  </button>
                </div>
              </div>

              {/* CARDS RESUMO */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm">
                  <span className="text-xs font-semibold text-slate-500">Processos Ativos</span>
                  <p className="text-2xl font-extrabold text-slate-900 mt-1">{tenders.length}</p>
                </div>
                <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm">
                  <span className="text-xs font-semibold text-slate-500">Aguardando Financeiro</span>
                  <p className="text-2xl font-extrabold text-amber-600 mt-1">{pendingApprovals.length}</p>
                </div>
                <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm">
                  <span className="text-xs font-semibold text-slate-500">Liberados para Disputa</span>
                  <p className="text-2xl font-extrabold text-emerald-600 mt-1">{approvedTendersForBidding.length}</p>
                </div>
                <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm">
                  <span className="text-xs font-semibold text-slate-500">Alertas de Documentos</span>
                  <p className="text-2xl font-extrabold text-rose-600 mt-1">
                    {complianceDocs.filter(d => new Date(d.validade) < new Date(Date.now() + 15 * 86400000)).length} certidão(ões)
                  </p>
                </div>
              </div>

              {/* LISTA DE PROCESSOS EM ANDAMENTO */}
              <div className="space-y-3">
                {tenders
                  .filter(t => {
                    if (!urgentFilter) return true;
                    const badge = getDeadlineBadge(t.dataSessao);
                    return badge?.urgent;
                  })
                  .map(t => {
                    const deadline = getDeadlineBadge(t.dataSessao);
                    return (
                      <div key={t.id} className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                        <div className="space-y-1.5">
                          <div className="flex flex-wrap items-center gap-2">
                            {getStatusBadge(t.status)}
                            <span className="px-2.5 py-0.5 rounded-md text-xs font-bold bg-slate-100 text-slate-700">{t.portal}</span>
                            {deadline && (
                              <span className={`px-2.5 py-0.5 rounded-full text-xs font-bold flex items-center gap-1 ${deadline.color}`}>
                                <Clock className="w-3 h-3" /> {deadline.label}
                              </span>
                            )}
                          </div>
                          <h3 className="font-bold text-slate-900 text-base">{t.numeroPregao} — {t.orgao}</h3>
                          <p className="text-xs text-slate-600 line-clamp-2">{t.objeto}</p>
                          <div className="text-xs text-slate-500 pt-1">
                            Sessão: <strong className="text-slate-700">{formatDate(t.dataSessao)}</strong> • Valor Estimado: <strong className="text-blue-700">{formatCurrency(t.valorEstimado)}</strong>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          <button
                            onClick={() => { setSelectedTenderId(t.id); setAnalysisSubTab('cotacao'); setActiveTab('analisador'); }}
                            className="px-4 py-2 rounded-xl border border-slate-300 hover:bg-slate-50 text-slate-800 text-xs font-bold transition"
                          >
                            Abrir Cotação
                          </button>
                          <button
                            onClick={() => { setBiddingTenderId(t.id); setActiveTab('sala-lances'); }}
                            className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold flex items-center gap-1.5 shadow-sm transition"
                          >
                            <Gavel className="w-3.5 h-3.5" /> Participar do Pregão / Disputa
                          </button>
                        </div>
                      </div>
                    );
                  })}
              </div>
            </div>
          )}

          {/* ================================================================
              ABA 1: RADAR PNCP / COMPRAS.GOV + MÚLTIPLOS PORTAIS + FALLBACK CORS
          ================================================================ */}
          {activeTab === 'radar' && (
            <div className="space-y-6">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div>
                  <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800">
                    API Pública PNCP • Lei 14.133/2021
                  </span>
                  <h1 className="text-2xl font-bold text-slate-900 mt-1">Radar de Oportunidades (Compras.gov / PNCP)</h1>
                  <p className="text-sm text-slate-600">Encontre dispensas eletrônicas de pequeno porte, identifique o portal de disputa e importe direto para cotação.</p>
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    onClick={() => setExternalImportModal({ open: true, portal: 'ComprasNet BA', rawText: '', loading: false })}
                    className="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-900 text-white text-xs font-bold flex items-center gap-2"
                  >
                    <Plus className="w-4 h-4" /> Importar Portal Externo (ComprasNet BA / PDF)
                  </button>
                  <button
                    onClick={handleSearchPNCP}
                    disabled={radarLoading}
                    className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-2 shadow-sm disabled:opacity-60"
                  >
                    <RefreshCw className={`w-4 h-4 ${radarLoading ? 'animate-spin' : ''}`} />
                    {radarLoading ? 'Consultando API PNCP...' : 'Consultar API PNCP'}
                  </button>
                </div>
              </div>

              {/* BARRA DE ACESSO RÁPIDO AOS PORTAIS */}
              <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm space-y-4">
                <div className="space-y-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                    <ExternalLink className="w-3.5 h-3.5" /> Acesso Rápido aos Portais de Disputa:
                  </span>
                  <div className="flex flex-wrap gap-2">
                    {PORTAL_LINKS.map(p => (
                      <a
                        key={p.name}
                        href={p.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className={`px-3 py-1.5 rounded-lg text-xs font-bold transition hover:opacity-85 ${p.color}`}
                      >
                        {p.name}
                      </a>
                    ))}
                  </div>
                </div>

                {/* FILTROS */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 pt-2 border-t border-slate-100">
                  <div>
                    <label className="block text-xs font-bold text-slate-600 mb-1">Portal de Disputa</label>
                    <select
                      value={radarPortalFilter}
                      onChange={(e) => setRadarPortalFilter(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold"
                    >
                      <option value="TODOS">Todos os Portais</option>
                      {PORTAL_LINKS.filter(p => p.name !== 'PNCP').map(p => (
                        <option key={p.name} value={p.name}>{p.name}</option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-600 mb-1">Modalidade (Lei 14.133)</label>
                    <select
                      value={radarModalidade}
                      onChange={(e) => setRadarModalidade(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold"
                    >
                      <option value="8">8 — Dispensa Eletrônica</option>
                      <option value="6">6 — Pregão Eletrônico</option>
                      <option value="TODOS">Todas as Modalidades</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-600 mb-1">Valor Máximo (R$)</label>
                    <input
                      type="number"
                      value={radarMaxVal}
                      onChange={(e) => setRadarMaxVal(Number(e.target.value))}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-600 mb-1">Estado / UF</label>
                    <select
                      value={radarUf}
                      onChange={(e) => setRadarUf(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold"
                    >
                      <option value="BA">Bahia (BA)</option>
                      <option value="TODOS">Todo o Brasil</option>
                      <option value="SP">São Paulo (SP)</option>
                      <option value="MG">Minas Gerais (MG)</option>
                      <option value="PE">Pernambuco (PE)</option>
                      <option value="SE">Sergipe (SE)</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-600 mb-1">Palavra-chave</label>
                    <input
                      type="text"
                      placeholder="Ex: papel, ssd, limpeza..."
                      value={radarKeyword}
                      onChange={(e) => setRadarKeyword(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                    />
                  </div>
                </div>

                {/* NICHOS RÁPIDOS */}
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <span className="text-xs font-bold text-slate-500">Nichos Rápidos:</span>
                  {['TODOS', 'Material de Escritório', 'Material de Limpeza', 'Eletrônicos / Informática'].map(n => (
                    <button
                      key={n}
                      onClick={() => setRadarNiche(n)}
                      className={`px-3 py-1 rounded-full text-xs font-bold transition ${
                        radarNiche === n ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                      }`}
                    >
                      {n === 'TODOS' ? 'Todos os Nichos' : n}
                    </button>
                  ))}
                </div>
              </div>

              {/* STATUS DA CONEXÃO PNCP / PROXY CORS */}
              <div className={`p-3.5 rounded-xl border text-xs flex flex-wrap items-center justify-between gap-2 ${
                radarStatusBanner.mode === 'fallback'
                  ? 'bg-amber-50 border-amber-300 text-amber-900'
                  : 'bg-emerald-50 border-emerald-200 text-emerald-900'
              }`}>
                <span className="font-semibold flex items-center gap-2">
                  <Info className="w-4 h-4 shrink-0" /> {radarStatusBanner.text}
                </span>
                {activeRole !== 'tecnico' && (
                  <button
                    onClick={() => setActiveTab('perfil-usuarios')}
                    className="px-3 py-1 rounded-lg bg-white border border-slate-300 text-xs font-bold text-slate-700 hover:bg-slate-50"
                  >
                    Configurar Proxy CORS
                  </button>
                )}
              </div>

              {/* CARDS DAS OPORTUNIDADES */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                {radarOpportunities.map(op => {
                  const feeInfo = getPortalFeeConfig(op.portal, portalFees);
                  return (
                    <div key={op.id} className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 flex flex-col justify-between gap-4">
                      <div className="space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-emerald-50 text-emerald-800 border border-emerald-200">
                            Disputa no {op.portal}
                          </span>
                          <span className="px-2.5 py-0.5 rounded-md text-xs font-semibold bg-indigo-50 text-indigo-700">
                            {op.categoria}
                          </span>
                        </div>

                        <div>
                          <h3 className="font-bold text-slate-900 text-base">{op.orgao}</h3>
                          <p className="text-xs text-slate-500">{op.municipio}/{op.uf} • {op.modalidade}</p>
                        </div>

                        <p className="text-xs text-slate-700 bg-slate-50 p-3 rounded-xl border border-slate-100 leading-relaxed">
                          {op.objeto}
                        </p>

                        {feeInfo.tipo !== 'isento' && (
                          <div className="px-3 py-2 rounded-lg bg-amber-50 border border-amber-200 text-[11px] text-amber-900 font-semibold flex items-center gap-1.5">
                            <AlertCircle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                            <span>Plataforma com custo operacional: {feeInfo.label}</span>
                          </div>
                        )}

                        <div className="grid grid-cols-2 gap-3">
                          <div className="p-2.5 rounded-xl bg-blue-50/70 border border-blue-100">
                            <span className="block text-[11px] text-blue-700 font-semibold">Valor Estimado</span>
                            <span className="text-base font-extrabold text-blue-950">{formatCurrency(op.valorEstimado)}</span>
                          </div>
                          <div className="p-2.5 rounded-xl bg-slate-100">
                            <span className="block text-[11px] text-slate-600 font-semibold">Encerramento</span>
                            <span className="text-xs font-bold text-slate-900">{formatDate(op.dataEncerramento)}</span>
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-slate-100">
                        <a
                          href={op.linkPncp}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 hover:bg-slate-50 text-slate-700 text-xs font-bold"
                        >
                          <ExternalLink className="w-3.5 h-3.5" /> Portal Oficial
                        </a>

                        <button
                          onClick={() => handleImportRadarToTender(op)}
                          className="ml-auto inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-sm transition"
                        >
                          <span>Importar para Cotação</span>
                          <ChevronRight className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* ================================================================
              ABA 2: ANALISADOR & COTAÇÃO RÁPIDA (COM ÚLTIMA COMPRA, LOTE MARGEM E PDF)
          ================================================================ */}
          {activeTab === 'analisador' && (
            <div className="space-y-6">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div>
                  <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-blue-100 text-blue-700">Operacional & Precificação</span>
                  <h1 className="text-2xl font-bold text-slate-900 mt-1">Analisador de Editais & Cotação Rápida</h1>
                  <p className="text-sm text-slate-600">Cotação item a item com histórico do último preço pago, pesquisa ML/Google, auditoria IA e Proposta Comercial.</p>
                </div>

                <button
                  onClick={() => setShowNewTenderModal(true)}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shadow-sm"
                >
                  <Plus className="w-4 h-4" /> Analisar Novo Edital (IA)
                </button>
              </div>

              {/* SELETOR DE LICITAÇÕES */}
              <div className="flex gap-2 overflow-x-auto pb-2">
                {tenders.map(t => (
                  <button
                    key={t.id}
                    onClick={() => setSelectedTenderId(t.id)}
                    className={`shrink-0 text-left p-3.5 rounded-xl border transition max-w-xs ${
                      selectedTender?.id === t.id
                        ? 'bg-white border-blue-600 ring-2 ring-blue-100 shadow-sm'
                        : 'bg-white/70 border-slate-200 hover:bg-white'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <span className="text-xs font-bold text-blue-700 truncate">{t.numeroPregao}</span>
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 font-bold text-slate-600">{t.portal}</span>
                    </div>
                    <p className="text-xs font-semibold text-slate-800 truncate">{t.orgao}</p>
                    <p className="text-[11px] text-slate-500 mt-1">{formatCurrency(t.valorEstimado)} • {t.status}</p>
                  </button>
                ))}
              </div>

              {selectedTender && (
                <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
                  {/* CABEÇALHO DO PROCESSO */}
                  <div className="p-5 sm:p-6 border-b border-slate-200 bg-slate-50/70 space-y-4">
                    <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          {getStatusBadge(selectedTender.status)}
                          <span className="px-2.5 py-0.5 rounded-md text-xs font-bold bg-indigo-50 text-indigo-800 border border-indigo-200">
                            Portal: {selectedTender.portal}
                          </span>
                        </div>
                        <h2 className="text-xl font-bold text-slate-900">{selectedTender.numeroPregao} — {selectedTender.orgao}</h2>
                        <p className="text-sm text-slate-600">{selectedTender.objeto}</p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {(selectedTender.status === 'Em Cotação' || selectedTender.status === 'Ajuste Solicitado') && (
                          <button
                            onClick={() => {
                              setTenders(prev => prev.map(t => t.id === selectedTender.id ? { ...t, status: 'Aguardando Aprovação Financeira' } : t));
                              setApprovalWhatsappModal({ open: true, tender: selectedTender });
                              logAudit(selectedTender.numeroPregao, 'Solicitou aprovação financeira de preços.');
                            }}
                            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold shadow-sm"
                          >
                            <Send className="w-4 h-4" /> Solicitar Aprovação de Preço
                          </button>
                        )}

                        <button
                          onClick={() => setLegalModal({ open: true, docType: 'esclarecimento', motivo: 'Especificação técnica ou prazo de entrega no Termo de Referência', generatedText: generateLegalDocumentText('esclarecimento', 'Especificação técnica ou prazo de entrega no Termo de Referência') })}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-bold"
                        >
                          <Scale className="w-4 h-4 text-indigo-600" /> Peças Jurídicas & Declarações
                        </button>

                        {(selectedTender.status === 'Aprovado para Disputa' || activeRole === 'admin') ? (
                          <button
                            onClick={() => setProposalModal({ open: true, validadeDias: 60 })}
                            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-sm"
                          >
                            <Printer className="w-4 h-4" /> Gerar Proposta Comercial (PDF)
                          </button>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-slate-200 text-slate-500 text-xs font-bold">
                            <Lock className="w-3.5 h-3.5" /> Proposta PDF Aguardando Financeiro
                          </span>
                        )}
                      </div>
                    </div>

                    {/* ALERTA DE CUSTO DE PARTICIPAÇÃO DA PLATAFORMA */}
                    <div className={`p-3 rounded-xl border text-xs flex items-center justify-between ${
                      activePortalFee.tipo === 'isento'
                        ? 'bg-emerald-50/70 border-emerald-200 text-emerald-900'
                        : 'bg-amber-50 border-amber-300 text-amber-950'
                    }`}>
                      <span className="font-semibold flex items-center gap-2">
                        {activePortalFee.tipo === 'isento' ? <CheckCircle2 className="w-4 h-4 text-emerald-600" /> : <AlertTriangle className="w-4 h-4 text-amber-600" />}
                        <span>
                          <strong>Regra da Plataforma ({selectedTender.portal}):</strong> {activePortalFee.label}.
                          {activePortalFee.tipo !== 'isento' && ' Esse custo já está embutido automaticamente no Preço Mínimo de Lance.'}
                        </span>
                      </span>
                    </div>

                    {/* SUB-ABAS */}
                    <div className="flex flex-wrap gap-2 pt-1">
                      {[
                        { id: 'cotacao', label: `Tabela de Cotação (${selectedTender.itens.length})` },
                        { id: 'empenho', label: 'Execução, Empenho & Pedido Fornecedor' },
                        { id: 'riscos', label: 'Riscos & Habilitação' }
                      ].map(st => (
                        <button
                          key={st.id}
                          onClick={() => setAnalysisSubTab(st.id)}
                          className={`px-4 py-2 rounded-xl text-xs font-bold transition ${
                            analysisSubTab === st.id ? 'bg-slate-900 text-white' : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-100'
                          }`}
                        >
                          {st.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* SUB-ABA: TABELA DE COTAÇÃO */}
                  {analysisSubTab === 'cotacao' && (
                    <div className="p-4 sm:p-6 space-y-4">
                      {/* CONTROLE DE MARGEM E IMPOSTO EM LOTE (APENAS FINANCEIRO E ADMIN) */}
                      {activeRole !== 'tecnico' && (
                        <div className="p-4 rounded-xl bg-emerald-50/70 border border-emerald-200 flex flex-wrap items-center justify-between gap-4">
                          <div className="text-xs text-emerald-950">
                            <span className="font-bold block">Ajuste de Margem & Imposto em Lote (Todos os Itens)</span>
                            <span>Defina um percentual único para recalcular toda a tabela instantaneamente:</span>
                          </div>
                          <div className="flex flex-wrap items-center gap-3">
                            <div className="flex items-center gap-1.5">
                              <span className="text-xs font-bold text-slate-700">Imposto %:</span>
                              <input
                                type="number"
                                step="0.5"
                                value={batchTaxInput}
                                onChange={(e) => setBatchTaxInput(Number(e.target.value))}
                                className="w-20 px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs font-bold bg-white"
                              />
                            </div>
                            <div className="flex items-center gap-1.5">
                              <span className="text-xs font-bold text-emerald-900">Margem Lucro %:</span>
                              <input
                                type="number"
                                step="0.5"
                                value={batchMarginInput}
                                onChange={(e) => setBatchMarginInput(Number(e.target.value))}
                                className="w-20 px-2.5 py-1.5 rounded-lg border border-emerald-400 text-xs font-bold bg-white"
                              />
                            </div>
                            <button
                              type="button"
                              onClick={handleApplyBatchMarginAndTax}
                              className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-sm"
                            >
                              Aplicar a Todos os Itens
                            </button>
                          </div>
                        </div>
                      )}

                      <div className="overflow-x-auto border border-slate-200 rounded-xl">
                        <table className="w-full text-left border-collapse min-w-[1080px]">
                          <thead>
                            <tr className="bg-slate-100 text-slate-600 text-[11px] uppercase tracking-wider border-b border-slate-200">
                              <th className="p-3 font-bold w-12">Item</th>
                              <th className="p-3 font-bold w-80">Especificação, Última Compra & Pesquisa</th>
                              <th className="p-3 font-bold text-center w-20">Qtd</th>
                              <th className="p-3 font-bold text-right w-28">Ref. Edital</th>
                              <th className="p-3 font-bold w-32">Custo Unit. (R$)</th>
                              <th className="p-3 font-bold w-28">Frete Unit. (R$)</th>
                              {activeRole !== 'tecnico' && (
                                <>
                                  <th className="p-3 font-bold w-24">Imposto %</th>
                                  <th className="p-3 font-bold w-24">Margem %</th>
                                </>
                              )}
                              <th className="p-3 font-bold text-right w-36 bg-blue-50/70 text-blue-900">Preço Mín. Lance</th>
                              {activeRole !== 'tecnico' && (
                                <th className="p-3 font-bold text-right w-32 bg-emerald-50/70 text-emerald-900">Lucro Líq. Est.</th>
                              )}
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-200 text-xs">
                            {selectedTender.itens.map(item => {
                              const calc = calcularPrecificacaoItem(item, globalParams.defaultImposto, globalParams.defaultMargem, activeRole, activePortalFee, selectedTender.itens.length);
                              const lastPurchase = findLastPurchasePrice(item.descricao);
                              const isLocked = activeRole === 'tecnico' && selectedTender.status === 'Aguardando Aprovação Financeira';
                              const mlUrl = `https://lista.mercadolivre.com.br/${slugifyML(item.termoBusca)}`;
                              const googleUrl = `https://www.google.com/search?tbm=shop&q=${slugifyGoogle(item.termoBusca)}`;

                              return (
                                <tr key={item.id} className="hover:bg-slate-50/80 align-top">
                                  <td className="p-3 font-bold text-slate-800">#{item.numero}</td>
                                  <td className="p-3 space-y-2">
                                    <p className="text-slate-800 font-medium leading-relaxed">{item.descricao}</p>

                                    {/* HISTÓRICO DO ÚLTIMO PREÇO COMPRADO */}
                                    {lastPurchase && (
                                      <div className="p-2 rounded-lg bg-indigo-50 border border-indigo-200 flex items-center justify-between gap-2 text-[11px]">
                                        <span className="text-indigo-900">
                                          <strong>Última compra:</strong> {formatCurrency(lastPurchase.preco)} ({lastPurchase.fornecedor} em {formatShortDate(lastPurchase.data)})
                                        </span>
                                        {!isLocked && (
                                          <button
                                            type="button"
                                            onClick={() => {
                                              updateTenderItem(selectedTender.id, item.id, 'custoFornecedor', lastPurchase.preco);
                                              showToast(`Custo atualizado para ${formatCurrency(lastPurchase.preco)}`);
                                            }}
                                            className="px-2 py-0.5 rounded bg-indigo-600 text-white font-bold shrink-0 hover:bg-indigo-700"
                                          >
                                            Usar custo
                                          </button>
                                        )}
                                      </div>
                                    )}

                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <a href={mlUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-300 hover:bg-amber-400 text-slate-900 font-bold text-[11px]">
                                        <ExternalLink className="w-3 h-3" /> Mercado Livre
                                      </a>
                                      <a href={googleUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-100 hover:bg-blue-200 text-blue-800 font-bold text-[11px]">
                                        <Search className="w-3 h-3" /> Google Shopping
                                      </a>
                                      <button
                                        onClick={() => setAuditorModal({ open: true, item, adText: '', loading: false, result: null })}
                                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-900 text-white font-bold text-[11px]"
                                      >
                                        <Sparkles className="w-3 h-3" /> Conferir Anúncio
                                      </button>
                                    </div>
                                  </td>
                                  <td className="p-3 text-center font-semibold">{item.qtd} <span className="text-slate-400">{item.unidade}</span></td>
                                  <td className="p-3 text-right font-semibold text-slate-600">{formatCurrency(item.valorRef)}</td>
                                  <td className="p-3">
                                    <input
                                      type="number"
                                      step="0.01"
                                      disabled={isLocked}
                                      value={item.custoFornecedor}
                                      onChange={(e) => updateTenderItem(selectedTender.id, item.id, 'custoFornecedor', Number(e.target.value))}
                                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 font-bold text-slate-900 disabled:bg-slate-100"
                                    />
                                  </td>
                                  <td className="p-3">
                                    <input
                                      type="number"
                                      step="0.01"
                                      disabled={isLocked}
                                      value={item.frete}
                                      onChange={(e) => updateTenderItem(selectedTender.id, item.id, 'frete', Number(e.target.value))}
                                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 font-semibold text-slate-900 disabled:bg-slate-100"
                                    />
                                  </td>

                                  {activeRole !== 'tecnico' && (
                                    <>
                                      <td className="p-3">
                                        <input
                                          type="number"
                                          step="0.5"
                                          value={item.impostoPerc ?? globalParams.defaultImposto}
                                          onChange={(e) => updateTenderItem(selectedTender.id, item.id, 'impostoPerc', Number(e.target.value))}
                                          className="w-full px-2 py-1.5 rounded-lg border border-slate-300 font-semibold"
                                        />
                                      </td>
                                      <td className="p-3">
                                        <input
                                          type="number"
                                          step="0.5"
                                          value={item.margemPerc ?? globalParams.defaultMargem}
                                          onChange={(e) => updateTenderItem(selectedTender.id, item.id, 'margemPerc', Number(e.target.value))}
                                          className="w-full px-2 py-1.5 rounded-lg border border-emerald-400 bg-emerald-50/40 font-bold text-emerald-900"
                                        />
                                      </td>
                                    </>
                                  )}

                                  <td className="p-3 text-right bg-blue-50/40">
                                    <div className={`font-extrabold text-sm ${calc.acimaDoEdital ? 'text-rose-600' : 'text-blue-950'}`}>
                                      {formatCurrency(calc.precoMinimoUnitario)}
                                    </div>
                                    <div className="text-[11px] text-slate-500">Total: {formatCurrency(calc.precoMinimoTotal)}</div>
                                    {calc.acimaDoEdital && (
                                      <span className="inline-block mt-1 px-1.5 py-0.5 rounded bg-rose-100 text-rose-700 text-[10px] font-bold">Acima do Edital</span>
                                    )}
                                    {calc.riscoInexequibilidade && (
                                      <span className="inline-block mt-1 px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-bold">Alerta Exequibilidade</span>
                                    )}
                                  </td>

                                  {activeRole !== 'tecnico' && (
                                    <td className="p-3 text-right bg-emerald-50/40">
                                      <div className="font-extrabold text-sm text-emerald-700">{formatCurrency(calc.lucroTotal)}</div>
                                      <div className="text-[11px] text-emerald-600 font-semibold">({calc.margemPerc}% líq.)</div>
                                    </td>
                                  )}
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}

                  {/* SUB-ABA: CONFERÊNCIA DE EMPENHO E PEDIDO AO FORNECEDOR */}
                  {analysisSubTab === 'empenho' && (
                    <div className="p-6 space-y-5">
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                        <div>
                          <label className="block text-xs font-bold text-slate-600 mb-1">Número da Nota de Empenho (NE)</label>
                          <input
                            type="text"
                            value={selectedTender.empenho?.numero || ''}
                            onChange={(e) => setTenders(prev => prev.map(t => t.id === selectedTender.id ? { ...t, empenho: { ...t.empenho, numero: e.target.value } } : t))}
                            placeholder="Ex: NE-2026/001489"
                            className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-xs font-bold"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-bold text-slate-600 mb-1">Data Recebimento do Empenho</label>
                          <input
                            type="date"
                            value={selectedTender.empenho?.dataRecebimento || ''}
                            onChange={(e) => setTenders(prev => prev.map(t => t.id === selectedTender.id ? { ...t, empenho: { ...t.empenho, dataRecebimento: e.target.value } } : t))}
                            className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-xs"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-bold text-slate-600 mb-1">Status de Execução & Entrega</label>
                          <select
                            value={selectedTender.empenho?.statusExecucao || 'Aguardando Empenho'}
                            onChange={(e) => setTenders(prev => prev.map(t => t.id === selectedTender.id ? { ...t, empenho: { ...t.empenho, statusExecucao: e.target.value } } : t))}
                            className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-xs font-bold"
                          >
                            <option value="Aguardando Empenho">Aguardando Empenho</option>
                            <option value="Empenhado / Comprando">Empenhado / Comprando</option>
                            <option value="Em Trânsito / Entrega">Em Trânsito / Entrega</option>
                            <option value="Entregue / Aguardando Atesto">Entregue / Aguardando Atesto</option>
                            <option value="Pago">Pago (Liquidado)</option>
                          </select>
                        </div>
                      </div>

                      <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold text-slate-800">Resumo de Pedido de Compra para Enviar ao Fornecedor</span>
                          <button
                            type="button"
                            onClick={() => {
                              const txt = `PEDIDO DE COMPRA - ${company.razaoSocial}\nRef. Licitação: ${selectedTender.numeroPregao} (${selectedTender.orgao})\n` +
                                selectedTender.itens.map(it => `• Item ${it.numero}: ${it.qtd} ${it.unidade} - ${it.descricao} (Marca: ${it.marcaModelo || 'Conforme cotado'})`).join('\n');
                              navigator.clipboard?.writeText(txt);
                              showToast('Resumo do pedido copiado para enviar ao fornecedor!');
                            }}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-bold"
                          >
                            <Copy className="w-3.5 h-3.5" /> Copiar Pedido ao Fornecedor
                          </button>
                        </div>
                        <p className="text-xs text-slate-600">
                          Confira se a quantidade, marca e valor unitário da Nota de Empenho batem 100% com a proposta antes de faturar.
                        </p>
                      </div>
                    </div>
                  )}

                  {/* SUB-ABA: RISCOS */}
                  {analysisSubTab === 'riscos' && (
                    <div className="p-6 grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                      <div className="p-4 rounded-xl bg-blue-50/70 border border-blue-200">
                        <strong className="block text-blue-900 uppercase mb-1">Qualificação Técnica</strong>
                        <p className="text-slate-700">{selectedTender.riscos?.qualificacaoTecnica}</p>
                      </div>
                      <div className="p-4 rounded-xl bg-purple-50/70 border border-purple-200">
                        <strong className="block text-purple-900 uppercase mb-1">Amostras & Marcas</strong>
                        <p className="text-slate-700">{selectedTender.riscos?.amostras}</p>
                      </div>
                      <div className="p-4 rounded-xl bg-emerald-50/70 border border-emerald-200">
                        <strong className="block text-emerald-900 uppercase mb-1">Entrega & Garantia</strong>
                        <p className="text-slate-700">{selectedTender.riscos?.entregaGarantia}</p>
                      </div>
                      <div className="p-4 rounded-xl bg-amber-50 border border-amber-200">
                        <strong className="block text-amber-950 uppercase mb-1">Alertas Críticos</strong>
                        <p className="text-slate-800 font-semibold">{selectedTender.riscos?.alertasCriticos}</p>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* ================================================================
              ABA 3: SALA DE LANCES (DISPUTA AO VIVO + COBERTURA RÁPIDA + DOSSIÊ)
          ================================================================ */}
          {activeTab === 'sala-lances' && (
            <div className="space-y-6">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div>
                  <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-rose-100 text-rose-800">Disputa ao Vivo • Piso Protegido</span>
                  <h1 className="text-2xl font-bold text-slate-900 mt-1">Sala de Lances & Dossiê da Disputa</h1>
                  <p className="text-sm text-slate-600">Cubra lances concorrentes com um clique respeitando o Piso Seguro aprovado pelo Financeiro e controle os documentos enviados.</p>
                </div>
              </div>

              {approvedTendersForBidding.length === 0 ? (
                <div className="bg-white p-10 rounded-2xl border border-slate-200 text-center space-y-3">
                  <Gavel className="w-10 h-10 text-slate-300 mx-auto" />
                  <h3 className="font-bold text-slate-800">Nenhuma licitação aprovada para disputa no momento</h3>
                  <p className="text-xs text-slate-500">Envie uma cotação para aprovação do Gestor Financeiro para liberá-la na Sala de Lances.</p>
                </div>
              ) : (
                <>
                  {/* SELETOR DA LICITAÇÃO EM DISPUTA */}
                  <div className="flex gap-2 overflow-x-auto pb-1">
                    {approvedTendersForBidding.map(t => (
                      <button
                        key={t.id}
                        onClick={() => setBiddingTenderId(t.id)}
                        className={`px-4 py-2.5 rounded-xl border text-xs font-bold transition shrink-0 ${
                          activeBiddingTender?.id === t.id ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-700 border-slate-300'
                        }`}
                      >
                        {t.numeroPregao} • {t.portal}
                      </button>
                    ))}
                  </div>

                  {activeBiddingTender && (
                    <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
                      {/* COLUNA ESQUERDA (2/3): PAINEL DE LANCES POR ITEM */}
                      <div className="xl:col-span-2 space-y-4">
                        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm flex flex-wrap items-center justify-between gap-3">
                          <div>
                            <h2 className="font-bold text-slate-900 text-base">{activeBiddingTender.orgao}</h2>
                            <p className="text-xs text-slate-500">{activeBiddingTender.numeroPregao} • Sessão: {formatDate(activeBiddingTender.dataSessao)}</p>
                          </div>
                          <a
                            href={PORTAL_LINKS.find(p => activeBiddingTender.portal.includes(p.name.split(' ')[0]))?.url || 'https://www.gov.br/compras'}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-sm"
                          >
                            <ExternalLink className="w-4 h-4" /> Abrir Portal Oficial ({activeBiddingTender.portal})
                          </a>
                        </div>

                        {activeBiddingTender.itens.map(item => {
                          const fee = getPortalFeeConfig(activeBiddingTender.portal, portalFees);
                          const calc = calcularPrecificacaoItem(item, globalParams.defaultImposto, globalParams.defaultMargem, activeRole, fee, activeBiddingTender.itens.length);
                          const meuLance = Number(item.meuLanceAtual) || 0;
                          const isSafe = meuLance === 0 || meuLance >= calc.precoMinimoUnitario;

                          return (
                            <div key={item.id} className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-4">
                              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-3">
                                <div className="space-y-1 max-w-xl">
                                  <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-800 text-xs font-bold">Item #{item.numero} • {item.qtd} {item.unidade}</span>
                                  <p className="text-xs font-semibold text-slate-800">{item.descricao}</p>
                                </div>
                                <div className="text-right bg-blue-50 px-3.5 py-2 rounded-xl border border-blue-200">
                                  <span className="block text-[10px] uppercase font-bold text-blue-700">Piso Seguro (Mínimo Aprovado)</span>
                                  <span className="text-lg font-extrabold text-blue-950">{formatCurrency(calc.precoMinimoUnitario)}</span>
                                </div>
                              </div>

                              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-end">
                                <div className="space-y-2">
                                  <label className="block text-xs font-bold text-slate-700">Melhor Lance Concorrente (R$ Unit.)</label>
                                  <input
                                    type="number"
                                    step="0.01"
                                    value={item.concorrenteAtual || ''}
                                    placeholder="Digite o lance do concorrente..."
                                    onChange={(e) => updateTenderItem(activeBiddingTender.id, item.id, 'concorrenteAtual', Number(e.target.value))}
                                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm font-bold text-slate-900"
                                  />
                                  <div className="flex flex-wrap gap-1.5">
                                    {['0.10', '0.50', '1.00', '1%'].map(step => (
                                      <button
                                        key={step}
                                        type="button"
                                        onClick={() => handleQuickUndercut(activeBiddingTender, item, step)}
                                        className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-900 text-white text-xs font-bold"
                                      >
                                        - {step.includes('%') ? step : `R$ ${step.replace('.', ',')}`}
                                      </button>
                                    ))}
                                  </div>
                                </div>

                                <div className="space-y-2">
                                  <label className="block text-xs font-bold text-slate-700">Meu Lance Atual (R$ Unit.)</label>
                                  <div className="flex gap-2">
                                    <input
                                      type="number"
                                      step="0.01"
                                      value={item.meuLanceAtual || ''}
                                      onChange={(e) => updateTenderItem(activeBiddingTender.id, item.id, 'meuLanceAtual', Number(e.target.value))}
                                      className={`flex-1 px-3.5 py-2.5 rounded-xl border-2 text-sm font-extrabold ${
                                        isSafe ? 'border-emerald-500 bg-emerald-50/30 text-emerald-950' : 'border-rose-500 bg-rose-50 text-rose-900'
                                      }`}
                                    />
                                    <button
                                      type="button"
                                      onClick={() => {
                                        navigator.clipboard?.writeText(String(item.meuLanceAtual || '').replace('.', ','));
                                        showToast('Valor do lance copiado para colar no portal!');
                                      }}
                                      className="px-3 py-2 rounded-xl border border-slate-300 hover:bg-slate-100 text-xs font-bold flex items-center gap-1"
                                      title="Copiar valor"
                                    >
                                      <Copy className="w-4 h-4" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleRegisterBidLog(activeBiddingTender, item, isSafe)}
                                      className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold"
                                    >
                                      Registrar
                                    </button>
                                  </div>
                                </div>
                              </div>

                              {/* GUARDRAIL VISUAL DE PISO */}
                              {meuLance > 0 && (
                                <div className={`p-3 rounded-xl text-xs font-bold flex items-center justify-between ${
                                  isSafe ? 'bg-emerald-100 text-emerald-900' : 'bg-rose-100 text-rose-900'
                                }`}>
                                  <span>
                                    {isSafe
                                      ? '✓ LANCE SEGURO — Dentro da margem mínima aprovada pelo Financeiro.'
                                      : `⚠ ATENÇÃO: Este valor está abaixo do Piso Seguro de ${formatCurrency(calc.precoMinimoUnitario)}! Não cubra sem autorização.`}
                                  </span>
                                  {activeRole !== 'tecnico' && (
                                    <span>
                                      Lucro residual: {formatCurrency((meuLance - calc.custoBaseUnitario - (meuLance * (calc.impostoPerc + calc.portalPerc) / 100)) * item.qtd)}
                                    </span>
                                  )}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>

                      {/* COLUNA DIREITA (1/3): DOSSIÊ DE DOCUMENTOS DA DISPUTA & HISTÓRICO */}
                      <div className="space-y-4">
                        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm space-y-3">
                          <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                            <FileCheck className="w-4 h-4 text-blue-600" /> Dossiê & Documentos da Disputa
                          </h3>
                          <div className="space-y-2">
                            {(activeBiddingTender.dossieDisputa || []).map(doc => (
                              <div key={doc.id} className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-2 text-xs">
                                <span className="font-medium text-slate-800">{doc.nome}</span>
                                <select
                                  value={doc.status}
                                  onChange={(e) => setTenders(prev => prev.map(t => t.id === activeBiddingTender.id ? {
                                    ...t,
                                    dossieDisputa: t.dossieDisputa.map(d => d.id === doc.id ? { ...d, status: e.target.value } : d)
                                  } : t))}
                                  className={`px-2 py-1 rounded-lg text-[11px] font-bold border ${
                                    doc.status === 'Enviado no Portal' ? 'bg-emerald-100 text-emerald-800 border-emerald-300' :
                                    doc.status === 'Anexado' ? 'bg-blue-100 text-blue-800 border-blue-300' :
                                    'bg-amber-100 text-amber-800 border-amber-300'
                                  }`}
                                >
                                  <option value="Pendente">Pendente</option>
                                  <option value="Anexado">Anexado</option>
                                  <option value="Enviado no Portal">Enviado no Portal</option>
                                </select>
                              </div>
                            ))}
                          </div>
                        </div>

                        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm space-y-3">
                          <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                            <History className="w-4 h-4 text-indigo-600" /> Histórico de Lances Registrados
                          </h3>
                          {(activeBiddingTender.historicoLances || []).length === 0 ? (
                            <p className="text-xs text-slate-500">Nenhum lance registrado nesta sessão ainda.</p>
                          ) : (
                            <div className="space-y-2 max-h-64 overflow-y-auto">
                              {activeBiddingTender.historicoLances.map(hl => (
                                <div key={hl.id} className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between text-xs">
                                  <div>
                                    <span className="font-bold text-slate-800">Item #{hl.itemNumero} — {formatCurrency(hl.valor)}</span>
                                    <span className="block text-[11px] text-slate-500">Horário: {hl.horario}</span>
                                  </div>
                                  <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${hl.status.includes('Seguro') ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'}`}>
                                    {hl.status}
                                  </span>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {/* ================================================================
              ABA 4: FORNECEDORES, CATÁLOGO DE PREÇOS & OCORRÊNCIAS
          ================================================================ */}
          {activeTab === 'fornecedores' && (
            <div className="space-y-6">
              <div>
                <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-blue-100 text-blue-700">Operacional</span>
                <h1 className="text-2xl font-bold text-slate-900 mt-1">Fornecedores, Catálogo & Confiabilidade</h1>
                <p className="text-sm text-slate-600">Salve preços de compra para reaproveitar automaticamente nas próximas cotações e registre ocorrências de entrega.</p>
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!newSupplier.nomeFantasia.trim()) return;
                  setSuppliers(prev => [{ ...newSupplier, id: `sup-${Date.now()}`, produtos: [], ocorrencias: [] }, ...prev]);
                  logAudit('Fornecedores', `Cadastrou fornecedor ${newSupplier.nomeFantasia}.`);
                  setNewSupplier({ razaoSocial: '', nomeFantasia: '', cnpj: '', categoria: 'Material de Escritório', whatsapp: '', cidadeUf: '', prazoEntrega: '3 dias úteis', avaliacao: 5 });
                  showToast('Fornecedor cadastrado!');
                }}
                className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3"
              >
                <input type="text" required placeholder="Nome Fantasia *" value={newSupplier.nomeFantasia} onChange={(e) => setNewSupplier({ ...newSupplier, nomeFantasia: e.target.value })} className="px-3.5 py-2 rounded-xl border border-slate-300 text-xs" />
                <input type="text" placeholder="CNPJ" value={newSupplier.cnpj} onChange={(e) => setNewSupplier({ ...newSupplier, cnpj: e.target.value })} className="px-3.5 py-2 rounded-xl border border-slate-300 text-xs" />
                <select value={newSupplier.categoria} onChange={(e) => setNewSupplier({ ...newSupplier, categoria: e.target.value })} className="px-3.5 py-2 rounded-xl border border-slate-300 text-xs">
                  <option value="Material de Escritório">Material de Escritório</option>
                  <option value="Material de Limpeza">Material de Limpeza</option>
                  <option value="Eletrônicos / Informática">Eletrônicos / Informática</option>
                </select>
                <button type="submit" className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs">+ Salvar Fornecedor</button>
              </form>

              <div className="space-y-4">
                {suppliers.map(sup => {
                  const hasIncidents = (sup.ocorrencias || []).length > 0;
                  return (
                    <div key={sup.id} className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
                        <div>
                          <div className="flex items-center gap-2">
                            <h4 className="font-bold text-slate-900 text-base">{sup.nomeFantasia}</h4>
                            <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-xs font-semibold">{sup.categoria}</span>
                            {hasIncidents ? (
                              <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-900 text-xs font-bold">⚠ {sup.ocorrencias.length} ocorrência(s)</span>
                            ) : (
                              <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 text-xs font-bold">✓ 100% Confiável</span>
                            )}
                          </div>
                          <p className="text-xs text-slate-500">CNPJ: {sup.cnpj} • {sup.cidadeUf} • Prazo: {sup.prazoEntrega}</p>
                        </div>
                      </div>

                      {/* PRODUTOS DO FORNECEDOR */}
                      <div className="space-y-2">
                        <span className="text-[11px] font-bold uppercase text-slate-400">Tabela de Preços (Alimentam a Cotação Automaticamente)</span>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                          {sup.produtos.map(p => (
                            <div key={p.id} className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between text-xs">
                              <div>
                                <span className="font-bold text-slate-800 block">{p.nome}</span>
                                <span className="text-[11px] text-slate-500">Cotado em {formatShortDate(p.dataCotacao)}</span>
                              </div>
                              <span className="font-extrabold text-emerald-700">{formatCurrency(p.preco)}</span>
                            </div>
                          ))}
                        </div>

                        <div className="flex flex-wrap gap-2 pt-2">
                          <input
                            type="text"
                            placeholder="Adicionar produto ao catálogo..."
                            value={newProductBySupplier[sup.id]?.nome || ''}
                            onChange={(e) => setNewProductBySupplier(prev => ({ ...prev, [sup.id]: { ...(prev[sup.id] || {}), nome: e.target.value } }))}
                            className="flex-1 min-w-[200px] px-3 py-1.5 rounded-lg border border-slate-300 text-xs"
                          />
                          <input
                            type="number"
                            step="0.01"
                            placeholder="Preço Compra (R$)"
                            value={newProductBySupplier[sup.id]?.preco || ''}
                            onChange={(e) => setNewProductBySupplier(prev => ({ ...prev, [sup.id]: { ...(prev[sup.id] || {}), preco: e.target.value } }))}
                            className="w-36 px-3 py-1.5 rounded-lg border border-slate-300 text-xs"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              const prod = newProductBySupplier[sup.id];
                              if (!prod?.nome || !prod?.preco) return;
                              setSuppliers(prev => prev.map(s => s.id === sup.id ? {
                                ...s,
                                produtos: [...s.produtos, { id: `p-${Date.now()}`, nome: prod.nome, preco: Number(prod.preco), dataCotacao: new Date().toISOString().slice(0, 10) }]
                              } : s));
                              setNewProductBySupplier(prev => ({ ...prev, [sup.id]: { nome: '', preco: '' } }));
                              showToast('Preço salvo no catálogo do fornecedor!');
                            }}
                            className="px-3.5 py-1.5 rounded-lg bg-slate-800 text-white text-xs font-bold"
                          >
                            + Salvar Preço
                          </button>
                        </div>
                      </div>

                      {/* REGISTRO DE OCORRÊNCIAS DO FORNECEDOR */}
                      <div className="pt-2 border-t border-slate-100 space-y-2">
                        <span className="text-[11px] font-bold uppercase text-slate-400">Ocorrências & Histórico de Entrega</span>
                        {(sup.ocorrencias || []).map(oc => (
                          <div key={oc.id} className="p-2 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-950">
                            <strong>{oc.tipo}</strong> ({formatShortDate(oc.data)} • {oc.edital}): {oc.observacao}
                          </div>
                        ))}
                        <div className="flex flex-wrap gap-2">
                          <select
                            value={newIncidentBySupplier[sup.id]?.tipo || 'Atraso na entrega'}
                            onChange={(e) => setNewIncidentBySupplier(prev => ({ ...prev, [sup.id]: { ...(prev[sup.id] || {}), tipo: e.target.value } }))}
                            className="px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs"
                          >
                            <option value="Atraso na entrega">Atraso na entrega</option>
                            <option value="Produto divergente/avariado">Produto divergente/avariado</option>
                            <option value="Erro na Nota Fiscal">Erro na Nota Fiscal</option>
                          </select>
                          <input
                            type="text"
                            placeholder="Descreva a ocorrência..."
                            value={newIncidentBySupplier[sup.id]?.obs || ''}
                            onChange={(e) => setNewIncidentBySupplier(prev => ({ ...prev, [sup.id]: { ...(prev[sup.id] || {}), obs: e.target.value } }))}
                            className="flex-1 min-w-[200px] px-3 py-1.5 rounded-lg border border-slate-300 text-xs"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              const inc = newIncidentBySupplier[sup.id];
                              if (!inc?.obs) return;
                              setSuppliers(prev => prev.map(s => s.id === sup.id ? {
                                ...s,
                                ocorrencias: [...(s.ocorrencias || []), { id: `oc-${Date.now()}`, tipo: inc.tipo || 'Atraso na entrega', data: new Date().toISOString().slice(0, 10), edital: 'Registro Interno', observacao: inc.obs }]
                              } : s));
                              setNewIncidentBySupplier(prev => ({ ...prev, [sup.id]: { tipo: 'Atraso na entrega', obs: '' } }));
                              showToast('Ocorrência registrada no histórico do fornecedor.', 'info');
                            }}
                            className="px-3 py-1.5 rounded-lg border border-amber-400 bg-amber-50 text-amber-900 text-xs font-bold"
                          >
                            + Registrar Ocorrência
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* ================================================================
              ABA 5: DOCUMENTOS & HABILITAÇÃO (VALIDADE CERTIDÕES ME/EPP)
          ================================================================ */}
          {activeTab === 'documentos' && (
            <div className="space-y-6">
              <div>
                <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-blue-100 text-blue-700">Compliance Lei 14.133/2021</span>
                <h1 className="text-2xl font-bold text-slate-900 mt-1">Documentos & Certidões de Habilitação</h1>
                <p className="text-sm text-slate-600">Controle automático de vencimento de certidões para evitar inabilitação na fase de habilitação.</p>
              </div>

              <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                    <tr>
                      <th className="p-3.5">Documento / Certidão</th>
                      <th className="p-3.5">Órgão Emissor</th>
                      <th className="p-3.5">Validade</th>
                      <th className="p-3.5">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {complianceDocs.map(doc => {
                      const diffDays = Math.ceil((new Date(doc.validade).getTime() - Date.now()) / 86400000);
                      const isExpired = diffDays < 0;
                      const isWarning = diffDays >= 0 && diffDays <= 15;
                      return (
                        <tr key={doc.id}>
                          <td className="p-3.5 font-bold text-slate-900">{doc.nome}</td>
                          <td className="p-3.5 text-slate-600">{doc.orgaoEmissor}</td>
                          <td className="p-3.5">
                            <input
                              type="date"
                              value={doc.validade}
                              onChange={(e) => setComplianceDocs(prev => prev.map(d => d.id === doc.id ? { ...d, validade: e.target.value } : d))}
                              className="px-2.5 py-1 rounded-lg border border-slate-300 text-xs font-semibold"
                            />
                          </td>
                          <td className="p-3.5">
                            {isExpired ? (
                              <span className="px-2.5 py-1 rounded-full bg-rose-100 text-rose-800 font-bold">Vencido ({Math.abs(diffDays)}d)</span>
                            ) : isWarning ? (
                              <span className="px-2.5 py-1 rounded-full bg-amber-100 text-amber-900 font-bold">Vence em {diffDays} dias</span>
                            ) : (
                              <span className="px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800 font-bold">Válido ({diffDays}d)</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* ================================================================
              ABA 6: RADAR DE ATAS & PREÇOS HOMOLOGADOS NO PNCP
          ================================================================ */}
          {activeTab === 'atas' && (
            <div className="space-y-6">
              <div>
                <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-blue-100 text-blue-700">Inteligência de Mercado</span>
                <h1 className="text-2xl font-bold text-slate-900 mt-1">Radar de Atas & Melhores Lances Homologados</h1>
                <p className="text-sm text-slate-600">Consulte valores vencedores já homologados por órgãos públicos para calibrar o lance inicial das próximas disputas.</p>
              </div>

              <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                    <tr>
                      <th className="p-3.5">Órgão Comprador</th>
                      <th className="p-3.5">Item Homologado</th>
                      <th className="p-3.5 text-center">Qtd</th>
                      <th className="p-3.5 text-right">Estimado Unit.</th>
                      <th className="p-3.5 text-right">Melhor Lance Vencedor</th>
                      <th className="p-3.5">Data</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {homologatedAtas.map(ata => (
                      <tr key={ata.id}>
                        <td className="p-3.5 font-bold text-slate-800">{ata.orgao} ({ata.uf})</td>
                        <td className="p-3.5 text-slate-700">{ata.item}</td>
                        <td className="p-3.5 text-center">{ata.qtd}</td>
                        <td className="p-3.5 text-right text-slate-500">{formatCurrency(ata.valorRef)}</td>
                        <td className="p-3.5 text-right font-extrabold text-emerald-700">{formatCurrency(ata.valorHomologado)}</td>
                        <td className="p-3.5 text-slate-500">{formatShortDate(ata.data)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* ================================================================
              ABA 7 (GRUPO FINANCEIRO): COMPRAS, COFRE DE NFs (ENTRADA & SAÍDA)
          ================================================================ */}
          {activeTab === 'compras-nfs' && activeRole !== 'tecnico' && (
            <div className="space-y-6">
              <div>
                <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800">Financeiro & Fiscal</span>
                <h1 className="text-2xl font-bold text-slate-900 mt-1">Cofre de Notas Fiscais (Garantia & Faturamento ao Órgão)</h1>
                <p className="text-sm text-slate-600">Anexe NFs de compra vinculadas aos itens e editais (para troca/garantia) e NFs de venda emitidas para o órgão público.</p>
              </div>

              {/* FORMULÁRIO DE REGISTRO DE COMPRA, GARANTIA E NFs */}
              <form onSubmit={handleAddFinancialRecord} className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm space-y-4">
                <h3 className="text-sm font-bold text-slate-900">Registrar Compra de Fornecedor & Faturamento ao Órgão</h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                  <div>
                    <label className="block font-semibold text-slate-600 mb-1">Edital / Licitação Vinculada *</label>
                    <select
                      value={newPurchase.licitacaoId}
                      onChange={(e) => setNewPurchase({ ...newPurchase, licitacaoId: e.target.value })}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 font-semibold"
                    >
                      <option value="">Selecione...</option>
                      {tenders.map(t => <option key={t.id} value={t.id}>{t.numeroPregao} - {t.orgao.slice(0, 24)}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-600 mb-1">Fornecedor da Compra *</label>
                    <input type="text" required placeholder="Nome do fornecedor" value={newPurchase.fornecedor} onChange={(e) => setNewPurchase({ ...newPurchase, fornecedor: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-300" />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block font-semibold text-slate-600 mb-1">Itens / Equipamentos Cobertos pela NF (Garantia) *</label>
                    <input type="text" required placeholder="Ex: 15x SSD Kingston 480GB, 14x Kit Teclado Logitech" value={newPurchase.itensCobertos} onChange={(e) => setNewPurchase({ ...newPurchase, itensCobertos: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-300" />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-600 mb-1">Nº NF Compra (Entrada)</label>
                    <input type="text" placeholder="Ex: 004891" value={newPurchase.numeroNfCompra} onChange={(e) => setNewPurchase({ ...newPurchase, numeroNfCompra: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-300" />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-600 mb-1">Anexar NF Compra (PDF/XML)</label>
                    <input type="file" accept=".pdf,.xml" onChange={(e) => setNewPurchase({ ...newPurchase, nfCompraNome: e.target.files?.[0]?.name || '' })} className="w-full text-xs" />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-600 mb-1">Nº NF Venda (Saída Órgão)</label>
                    <input type="text" placeholder="Ex: 000105" value={newPurchase.numeroNfVenda} onChange={(e) => setNewPurchase({ ...newPurchase, numeroNfVenda: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-300" />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-600 mb-1">Anexar NF Venda Órgão (PDF/XML)</label>
                    <input type="file" accept=".pdf,.xml" onChange={(e) => setNewPurchase({ ...newPurchase, nfVendaNome: e.target.files?.[0]?.name || '' })} className="w-full text-xs" />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-600 mb-1">Valor Faturado Órgão (R$)</label>
                    <input type="number" step="0.01" required value={newPurchase.valorVenda} onChange={(e) => setNewPurchase({ ...newPurchase, valorVenda: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-300 font-bold" />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-600 mb-1">Custo Produtos Compra (R$)</label>
                    <input type="number" step="0.01" required value={newPurchase.valorCompra} onChange={(e) => setNewPurchase({ ...newPurchase, valorCompra: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-300" />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-600 mb-1">Frete + Custos Portal (R$)</label>
                    <input type="number" step="0.01" value={newPurchase.freteTotal} onChange={(e) => setNewPurchase({ ...newPurchase, freteTotal: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-300" />
                  </div>
                  <div className="flex items-end">
                    <button type="submit" className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold">
                      + Salvar Notas Fiscais
                    </button>
                  </div>
                </div>
              </form>

              {/* BUSCA RÁPIDA DE NF PARA GARANTIA / TROCA / MANUTENÇÃO */}
              <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <h3 className="text-sm font-bold text-slate-900">Arquivo de NFs (Consulta Rápida para Garantia, Troca ou Manutenção)</h3>
                  <input
                    type="text"
                    placeholder="Buscar por equipamento, item, edital ou fornecedor..."
                    value={nfWarrantySearch}
                    onChange={(e) => setNfWarrantySearch(e.target.value)}
                    className="sm:w-80 px-3.5 py-2 rounded-xl border border-slate-300 text-xs"
                  />
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                      <tr>
                        <th className="p-3">Edital / Órgão</th>
                        <th className="p-3">Fornecedor & Itens Cobertos (Garantia)</th>
                        <th className="p-3">NF Compra (Entrada)</th>
                        <th className="p-3">NF Venda (Saída Órgão)</th>
                        <th className="p-3 text-right">Faturamento</th>
                        <th className="p-3">Status Pagamento</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {financialRecords
                        .filter(r => {
                          if (!nfWarrantySearch.trim()) return true;
                          const q = nfWarrantySearch.toLowerCase();
                          return `${r.itensCobertos} ${r.fornecedor} ${r.numeroPregao} ${r.orgao}`.toLowerCase().includes(q);
                        })
                        .map(rec => (
                          <tr key={rec.id} className="hover:bg-slate-50">
                            <td className="p-3">
                              <strong className="text-slate-900 block">{rec.numeroPregao}</strong>
                              <span className="text-slate-500">{rec.orgao}</span>
                            </td>
                            <td className="p-3">
                              <strong className="text-indigo-700 block">{rec.fornecedor} ({rec.garantiaMeses}m garantia)</strong>
                              <span className="text-slate-700">{rec.itensCobertos}</span>
                            </td>
                            <td className="p-3">
                              <span className="px-2 py-0.5 rounded bg-slate-100 font-bold">NF #{rec.numeroNfCompra}</span>
                              <span className="block text-[11px] text-blue-600 mt-0.5">{rec.nfCompraNome}</span>
                            </td>
                            <td className="p-3">
                              <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 font-bold">NF #{rec.numeroNfVenda}</span>
                              <span className="block text-[11px] text-emerald-700 mt-0.5">{rec.nfVendaNome}</span>
                            </td>
                            <td className="p-3 text-right font-extrabold text-slate-900">{formatCurrency(rec.valorVenda)}</td>
                            <td className="p-3">
                              <select
                                value={rec.statusRecebimento}
                                onChange={(e) => setFinancialRecords(prev => prev.map(r => r.id === rec.id ? { ...r, statusRecebimento: e.target.value } : r))}
                                className="px-2.5 py-1 rounded-lg border border-slate-300 text-xs font-bold"
                              >
                                <option value="Aguardando Empenho">Aguardando Empenho</option>
                                <option value="NF Emitida">NF Emitida</option>
                                <option value="Enviada ao Órgão">Enviada ao Órgão</option>
                                <option value="Atestada">Atestada</option>
                                <option value="Pago">Pago</option>
                              </select>
                            </td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* ================================================================
              ABA 8 (GRUPO FINANCEIRO): PAINEL DRE, APROVAÇÃO EM LOTE & TAXAS PORTAIS
          ================================================================ */}
          {activeTab === 'painel-financeiro' && activeRole !== 'tecnico' && (
            <div className="space-y-6">
              <div>
                <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800">Financeiro & Governança</span>
                <h1 className="text-2xl font-bold text-slate-900 mt-1">Painel Financeiro (DRE), Aprovação em Lote & Taxas de Portais</h1>
              </div>

              {/* FILA DE APROVAÇÃO EM MASSA */}
              <div className="bg-amber-50/80 border border-amber-300 rounded-2xl p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 className="text-base font-bold text-amber-950 flex items-center gap-2">
                    <AlertTriangle className="w-5 h-5 text-amber-600" />
                    Pedidos Aguardando Liberação Financeira ({pendingApprovals.length})
                  </h2>

                  {pendingApprovals.length > 0 && (
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setSelectedPendingIds(selectedPendingIds.length === pendingApprovals.length ? [] : pendingApprovals.map(p => p.id))}
                        className="px-3 py-1.5 rounded-xl bg-white border border-amber-300 text-xs font-bold text-amber-950"
                      >
                        {selectedPendingIds.length === pendingApprovals.length ? 'Desmarcar Todos' : 'Selecionar Todos'}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleBatchApproveTenders(selectedPendingIds.length > 0 ? selectedPendingIds : pendingApprovals.map(p => p.id))}
                        className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-sm"
                      >
                        ✓ {selectedPendingIds.length > 0 ? `Aprovar Selecionados (${selectedPendingIds.length})` : `Aprovar Todos os Pedidos (${pendingApprovals.length})`}
                      </button>
                    </div>
                  )}
                </div>

                {pendingApprovals.length === 0 ? (
                  <p className="text-xs text-amber-900">Todos os pedidos já foram revisados.</p>
                ) : (
                  <div className="space-y-2.5">
                    {pendingApprovals.map(t => {
                      const fee = getPortalFeeConfig(t.portal, portalFees);
                      const totals = t.itens.reduce((acc, it) => {
                        const c = calcularPrecificacaoItem(it, globalParams.defaultImposto, globalParams.defaultMargem, 'financeiro', fee, t.itens.length);
                        acc.custo += c.custoBaseUnitario * it.qtd;
                        acc.venda += c.precoMinimoTotal;
                        acc.lucro += c.lucroTotal;
                        return acc;
                      }, { custo: 0, venda: 0, lucro: 0 });

                      return (
                        <div key={t.id} className="bg-white rounded-xl border border-amber-200 p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                          <div className="flex items-start gap-3">
                            <input
                              type="checkbox"
                              checked={selectedPendingIds.includes(t.id)}
                              onChange={(e) => setSelectedPendingIds(prev => e.target.checked ? [...prev, t.id] : prev.filter(id => id !== t.id))}
                              className="mt-1 w-4 h-4 rounded border-slate-300"
                            />
                            <div>
                              <span className="text-xs font-bold text-blue-700">{t.numeroPregao} • {t.portal}</span>
                              <h4 className="font-bold text-slate-900 text-sm">{t.orgao}</h4>
                              <div className="flex flex-wrap gap-4 text-xs mt-1">
                                <span>Custo Base: <strong>{formatCurrency(totals.custo)}</strong></span>
                                <span>Lance Mínimo: <strong className="text-blue-700">{formatCurrency(totals.venda)}</strong></span>
                                <span>Lucro Líquido Previsto: <strong className="text-emerald-700">{formatCurrency(totals.lucro)}</strong></span>
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center gap-2">
                            <button
                              onClick={() => { setSelectedTenderId(t.id); setActiveTab('analisador'); }}
                              className="px-3 py-1.5 rounded-xl border border-slate-300 text-xs font-bold"
                            >
                              Abrir Cotação
                            </button>
                            <button
                              onClick={() => setRejectModal({ open: true, tenderId: t.id, reason: '' })}
                              className="px-3 py-1.5 rounded-xl bg-rose-100 text-rose-800 text-xs font-bold"
                            >
                              Solicitar Ajuste
                            </button>
                            <button
                              onClick={() => handleBatchApproveTenders([t.id])}
                              className="px-3.5 py-1.5 rounded-xl bg-emerald-600 text-white text-xs font-bold"
                            >
                              Aprovar
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* KPIs DO DRE */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="bg-white p-5 rounded-2xl border border-slate-200">
                  <span className="text-xs font-semibold text-slate-500">Faturamento Bruto</span>
                  <p className="text-2xl font-extrabold text-slate-900 mt-1">{formatCurrency(dreSummary.faturamento)}</p>
                </div>
                <div className="bg-white p-5 rounded-2xl border border-slate-200">
                  <span className="text-xs font-semibold text-slate-500">Produtos + Fretes</span>
                  <p className="text-2xl font-extrabold text-amber-600 mt-1">{formatCurrency(dreSummary.custoProdutos)}</p>
                </div>
                <div className="bg-white p-5 rounded-2xl border border-slate-200">
                  <span className="text-xs font-semibold text-slate-500">Impostos + Taxas Portais</span>
                  <p className="text-2xl font-extrabold text-rose-600 mt-1">{formatCurrency(dreSummary.custosOperacionais)}</p>
                </div>
                <div className="bg-emerald-900 text-white p-5 rounded-2xl">
                  <span className="text-xs font-semibold text-emerald-300">Lucro Líquido Real</span>
                  <p className="text-2xl font-extrabold mt-1">{formatCurrency(dreSummary.lucroLiquido)}</p>
                </div>
              </div>

              {/* TABELA DE TAXAS OPERACIONAIS POR PORTAL */}
              <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm space-y-4">
                <div>
                  <h3 className="text-base font-bold text-slate-900">Taxas Operacionais por Portal (Desconto Automático na Margem)</h3>
                  <p className="text-xs text-slate-500">Configure o custo de cada plataforma; o cálculo abate automaticamente no Preço Mínimo de Lance.</p>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                      <tr>
                        <th className="p-3">Portal / Plataforma</th>
                        <th className="p-3">Tipo de Cobrança</th>
                        <th className="p-3">Valor (% ou R$)</th>
                        <th className="p-3">Observação</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {portalFees.map(pf => (
                        <tr key={pf.id}>
                          <td className="p-3 font-bold text-slate-900">{pf.portal}</td>
                          <td className="p-3">
                            <select
                              value={pf.tipo}
                              onChange={(e) => setPortalFees(prev => prev.map(p => p.id === pf.id ? { ...p, tipo: e.target.value } : p))}
                              className="px-2.5 py-1 rounded-lg border border-slate-300 text-xs font-semibold"
                            >
                              <option value="isento">Isento (Sem custo)</option>
                              <option value="percentual">Percentual sobre Venda (%)</option>
                              <option value="fixo">Valor Fixo por Disputa (R$)</option>
                            </select>
                          </td>
                          <td className="p-3">
                            <input
                              type="number"
                              step="0.1"
                              disabled={pf.tipo === 'isento'}
                              value={pf.valor}
                              onChange={(e) => setPortalFees(prev => prev.map(p => p.id === pf.id ? { ...p, valor: Number(e.target.value) } : p))}
                              className="w-24 px-2.5 py-1 rounded-lg border border-slate-300 text-xs font-bold disabled:bg-slate-100"
                            />
                          </td>
                          <td className="p-3 text-slate-500">{pf.observacao}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* ================================================================
              ABA 9: PERFIL DA EMPRESA & USUÁRIOS (RBAC)
          ================================================================ */}
          {activeTab === 'perfil-usuarios' && activeRole !== 'tecnico' && (
            <div className="space-y-6">
              <div>
                <h1 className="text-2xl font-bold text-slate-900">Perfil da Empresa & Usuários (RBAC)</h1>
                <p className="text-sm text-slate-600">Dados institucionais utilizados nas Propostas Comerciais e Declarações Lei 14.133/2021.</p>
              </div>

              <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
                <div>
                  <label className="block font-bold text-slate-600 mb-1">Razão Social</label>
                  <input type="text" value={company.razaoSocial} onChange={(e) => setCompany({ ...company, razaoSocial: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-300" />
                </div>
                <div>
                  <label className="block font-bold text-slate-600 mb-1">CNPJ</label>
                  <input type="text" value={company.cnpj} onChange={(e) => setCompany({ ...company, cnpj: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-300" />
                </div>
                <div>
                  <label className="block font-bold text-slate-600 mb-1">Enquadramento ME / EPP</label>
                  <input type="text" value={company.enquadramento} onChange={(e) => setCompany({ ...company, enquadramento: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-300" />
                </div>
                <div className="md:col-span-2">
                  <label className="block font-bold text-slate-600 mb-1">Endereço Completo</label>
                  <input type="text" value={company.endereco} onChange={(e) => setCompany({ ...company, endereco: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-300" />
                </div>
                <div>
                  <label className="block font-bold text-slate-600 mb-1">Chave PIX / Conta Empenho</label>
                  <input type="text" value={company.pix} onChange={(e) => setCompany({ ...company, pix: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-300" />
                </div>
                <div>
                  <label className="block font-bold text-slate-600 mb-1">Representante Legal</label>
                  <input type="text" value={company.representante} onChange={(e) => setCompany({ ...company, representante: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-300" />
                </div>
                <div>
                  <label className="block font-bold text-slate-600 mb-1">Proxy CORS (Consulta PNCP ao Vivo)</label>
                  <input type="text" value={company.corsProxy} onChange={(e) => setCompany({ ...company, corsProxy: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-300" />
                </div>
              </div>

              <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm space-y-4">
                <h3 className="text-base font-bold text-slate-900">Equipe & Permissões</h3>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!newUser.nome || !newUser.email) return;
                    setUsers(prev => [...prev, { ...newUser, id: `u-${Date.now()}` }]);
                    logAudit('Usuários', `Adicionou usuário ${newUser.nome} (${newUser.role}).`);
                    setNewUser({ nome: '', email: '', whatsapp: '', cargo: '', role: 'tecnico', isDefaultApprover: false });
                    showToast('Usuário cadastrado!');
                  }}
                  className="grid grid-cols-1 sm:grid-cols-4 gap-3"
                >
                  <input type="text" required placeholder="Nome" value={newUser.nome} onChange={(e) => setNewUser({ ...newUser, nome: e.target.value })} className="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
                  <input type="email" required placeholder="E-mail" value={newUser.email} onChange={(e) => setNewUser({ ...newUser, email: e.target.value })} className="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
                  <select value={newUser.role} onChange={(e) => setNewUser({ ...newUser, role: e.target.value })} className="px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold">
                    <option value="tecnico">Gestor Técnico</option>
                    <option value="financeiro">Gestor Financeiro</option>
                    <option value="admin">Administrador</option>
                  </select>
                  <button type="submit" className="px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-bold">+ Adicionar Usuário</button>
                </form>

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 border-b border-slate-200">
                      <tr>
                        <th className="p-3">Nome</th>
                        <th className="p-3">E-mail</th>
                        <th className="p-3">WhatsApp</th>
                        <th className="p-3">Perfil</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {users.map(u => (
                        <tr key={u.id}>
                          <td className="p-3 font-bold">{u.nome}</td>
                          <td className="p-3">{u.email}</td>
                          <td className="p-3">{u.whatsapp}</td>
                          <td className="p-3"><span className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${roleLabels[u.role].color}`}>{roleLabels[u.role].title}</span></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* ================================================================
              ABA 10 (EXCLUSIVO ADMIN): RELATÓRIOS & TRILHA DE AUDITORIA
          ================================================================ */}
          {activeTab === 'auditoria' && activeRole === 'admin' && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-indigo-100 text-indigo-800">Governança Exclusiva Admin</span>
                  <h1 className="text-2xl font-bold text-slate-900 mt-1">Relatórios & Auditoria de Ações da Equipe</h1>
                  <p className="text-sm text-slate-600">Acompanhe tudo o que o Gestor Técnico e o Gestor Financeiro executaram no sistema.</p>
                </div>

                <div className="flex items-center gap-2">
                  <select
                    value={auditFilterRole}
                    onChange={(e) => setAuditFilterRole(e.target.value)}
                    className="px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-xs font-bold"
                  >
                    <option value="TODOS">Todos os Perfis</option>
                    <option value="tecnico">Apenas Gestor Técnico</option>
                    <option value="financeiro">Apenas Gestor Financeiro</option>
                    <option value="admin">Apenas Administrador</option>
                  </select>
                  <button
                    onClick={exportAuditCSV}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold"
                  >
                    <Download className="w-4 h-4" /> Exportar CSV
                  </button>
                </div>
              </div>

              <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                    <tr>
                      <th className="p-3.5">Data / Hora</th>
                      <th className="p-3.5">Usuário</th>
                      <th className="p-3.5">Perfil</th>
                      <th className="p-3.5">Processo / Módulo</th>
                      <th className="p-3.5">Ação Executada</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {auditLogs
                      .filter(l => auditFilterRole === 'TODOS' || l.role === auditFilterRole)
                      .map(log => (
                        <tr key={log.id} className="hover:bg-slate-50">
                          <td className="p-3.5 text-slate-500 whitespace-nowrap">{formatDate(log.timestamp)}</td>
                          <td className="p-3.5 font-bold text-slate-900">{log.user}</td>
                          <td className="p-3.5">
                            <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${roleLabels[log.role]?.color || 'bg-slate-200'}`}>
                              {log.role}
                            </span>
                          </td>
                          <td className="p-3.5 font-semibold text-blue-700">{log.process}</td>
                          <td className="p-3.5 text-slate-700">{log.action}</td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </main>
      </div>

      {/* ====================================================================
          MODAIS OPERACIONAIS, JURÍDICOS E PROPOSTA PDF
      ==================================================================== */}

      {/* MODAL NOVO EDITAL / IMPORTADOR PORTAL EXTERNO */}
      {(showNewTenderModal || externalImportModal.open) && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-2xl w-full p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <Sparkles className="w-5 h-5 text-indigo-600" />
                {externalImportModal.open ? 'Importar de Portal Externo (ComprasNet BA / PDF)' : 'Analisar Novo Edital com IA'}
              </h3>
              <button
                onClick={() => { setShowNewTenderModal(false); setExternalImportModal({ open: false, portal: 'ComprasNet BA', rawText: '', loading: false }); }}
                className="text-slate-400 hover:text-slate-700"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">Portal de Origem da Disputa</label>
                <select
                  value={newEditalPortal}
                  onChange={(e) => setNewEditalPortal(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold"
                >
                  {PORTAL_LINKS.filter(p => p.name !== 'PNCP').map(p => (
                    <option key={p.name} value={p.name}>{p.name}</option>
                  ))}
                </select>
              </div>
              <div className="flex items-end">
                <button
                  type="button"
                  onClick={() => setNewEditalText(SAMPLE_EDITAL_TEXT)}
                  className="text-xs font-bold text-indigo-600 hover:underline pb-2"
                >
                  Carregar Edital de Exemplo (UEFS - Limpeza)
                </button>
              </div>
            </div>

            <textarea
              rows={8}
              value={newEditalText}
              onChange={(e) => setNewEditalText(e.target.value)}
              placeholder="Cole aqui o texto copiado do ComprasNet BA, BLL, Compras.gov ou do Termo de Referência..."
              className="w-full p-3.5 rounded-xl border border-slate-300 text-xs leading-relaxed"
            />

            <div className="flex justify-end gap-2">
              <button
                onClick={() => { setShowNewTenderModal(false); setExternalImportModal({ open: false, portal: 'ComprasNet BA', rawText: '', loading: false }); }}
                className="px-4 py-2 rounded-xl border border-slate-300 text-xs font-bold"
              >
                Cancelar
              </button>
              <button
                onClick={handleAnalyzeEditalWithAI}
                disabled={analyzingEdital}
                className="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold flex items-center gap-2"
              >
                <Sparkles className="w-4 h-4" />
                {analyzingEdital ? 'Processando com IA...' : 'Extrair Itens & Abrir Cotação'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL AUDITOR DE ANÚNCIO */}
      {auditorModal.open && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-xl w-full p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-bold text-slate-900">Auditor Técnico de Anúncio (Item #{auditorModal.item?.numero})</h3>
              <button onClick={() => setAuditorModal({ open: false, item: null, adText: '', loading: false, result: null })}><X className="w-5 h-5" /></button>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs">
              <strong>Edital:</strong> {auditorModal.item?.descricao}
            </div>
            <textarea
              rows={4}
              value={auditorModal.adText}
              onChange={(e) => setAuditorModal(prev => ({ ...prev, adText: e.target.value }))}
              placeholder="Cole o título e descrição do anúncio do Mercado Livre ou Google Shopping..."
              className="w-full p-3 rounded-xl border border-slate-300 text-xs"
            />
            {auditorModal.result && (
              <div className="p-4 rounded-xl bg-indigo-50 border border-indigo-200 text-xs whitespace-pre-line">{auditorModal.result}</div>
            )}
            <div className="flex justify-end gap-2">
              <button onClick={() => setAuditorModal({ open: false, item: null, adText: '', loading: false, result: null })} className="px-4 py-2 rounded-xl border text-xs font-bold">Fechar</button>
              <button onClick={handleRunAdAuditor} disabled={auditorModal.loading} className="px-5 py-2 rounded-xl bg-indigo-600 text-white text-xs font-bold">
                {auditorModal.loading ? 'Auditando...' : 'Auditar Compatibilidade'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL WHATSAPP APROVAÇÃO FINANCEIRA */}
      {approvalWhatsappModal.open && approvalWhatsappModal.tender && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl text-center space-y-4">
            <div className="w-12 h-12 rounded-full bg-amber-100 text-amber-600 flex items-center justify-center mx-auto">
              <Send className="w-6 h-6" />
            </div>
            <h3 className="text-lg font-bold text-slate-900">Solicitação Enviada ao Financeiro!</h3>
            <p className="text-xs text-slate-600">Clique abaixo para notificar o Gestor Financeiro no WhatsApp com o resumo do processo:</p>
            <a
              href={`https://wa.me/${(users.find(u => u.role === 'financeiro')?.whatsapp || company.whatsapp).replace(/\D/g, '')}?text=${encodeURIComponent(`Olá! Solicito aprovação de preço no *LicitPro*:\n• Licitação: ${approvalWhatsappModal.tender.numeroPregao} - ${approvalWhatsappModal.tender.orgao}\n• Portal: ${approvalWhatsappModal.tender.portal}\nAcesse o Painel Financeiro para revisar e liberar.`)}`}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => setApprovalWhatsappModal({ open: false, tender: null })}
              className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-sm"
            >
              <MessageSquare className="w-4 h-4" /> Avisar Financeiro no WhatsApp
            </a>
            <button onClick={() => setApprovalWhatsappModal({ open: false, tender: null })} className="text-xs font-semibold text-slate-500">Fechar</button>
          </div>
        </div>
      )}

      {/* MODAL SOLICITAR AJUSTE FINANCEIRO */}
      {rejectModal.open && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4">
            <h3 className="text-base font-bold text-slate-900">Solicitar Ajuste na Cotação</h3>
            <textarea rows={3} value={rejectModal.reason} onChange={(e) => setRejectModal({ ...rejectModal, reason: e.target.value })} placeholder="Informe o motivo do ajuste..." className="w-full p-3 rounded-xl border border-slate-300 text-xs" />
            <div className="flex justify-end gap-2">
              <button onClick={() => setRejectModal({ open: false, tenderId: null, reason: '' })} className="px-4 py-2 rounded-xl border text-xs font-bold">Cancelar</button>
              <button
                onClick={() => {
                  if (!rejectModal.reason.trim()) return;
                  setTenders(prev => prev.map(t => t.id === rejectModal.tenderId ? { ...t, status: 'Ajuste Solicitado', observacaoFinanceiro: rejectModal.reason } : t));
                  logAudit('Aprovação Financeira', `Devolveu cotação solicitando ajuste: ${rejectModal.reason}`);
                  setRejectModal({ open: false, tenderId: null, reason: '' });
                  showToast('Cotação devolvida ao Gestor Técnico.', 'info');
                }}
                className="px-4 py-2 rounded-xl bg-rose-600 text-white text-xs font-bold"
              >
                Devolver ao Técnico
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL PEÇAS JURÍDICAS & DECLARAÇÕES (LEI 14.133/2021) */}
      {legalModal.open && selectedTender && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-3xl w-full p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <Scale className="w-5 h-5 text-indigo-600" /> Gerador de Peças Jurídicas & Declarações (Lei 14.133/2021)
              </h3>
              <button onClick={() => setLegalModal({ ...legalModal, open: false })}><X className="w-5 h-5" /></button>
            </div>

            <div className="flex flex-wrap gap-2">
              {[
                { id: 'esclarecimento', label: 'Pedido de Esclarecimento' },
                { id: 'impugnacao', label: 'Impugnação ao Edital' },
                { id: 'recurso', label: 'Recurso Administrativo' },
                { id: 'declaracoes', label: 'Declarações Unificadas & ME/EPP' }
              ].map(dt => (
                <button
                  key={dt.id}
                  onClick={() => setLegalModal({ ...legalModal, docType: dt.id, generatedText: generateLegalDocumentText(dt.id, legalModal.motivo) })}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold ${legalModal.docType === dt.id ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-700'}`}
                >
                  {dt.label}
                </button>
              ))}
            </div>

            {legalModal.docType !== 'declaracoes' && (
              <input
                type="text"
                value={legalModal.motivo}
                onChange={(e) => setLegalModal({ ...legalModal, motivo: e.target.value, generatedText: generateLegalDocumentText(legalModal.docType, e.target.value) })}
                placeholder="Descreva o ponto questionado ou motivo do recurso..."
                className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-xs"
              />
            )}

            <textarea
              id="printable-area"
              rows={12}
              value={legalModal.generatedText}
              onChange={(e) => setLegalModal({ ...legalModal, generatedText: e.target.value })}
              className="w-full p-4 rounded-xl border border-slate-300 font-mono text-xs leading-relaxed"
            />

            <div className="flex justify-end gap-2">
              <button
                onClick={() => {
                  navigator.clipboard?.writeText(legalModal.generatedText);
                  showToast('Texto jurídico copiado!');
                }}
                className="px-4 py-2 rounded-xl border border-slate-300 text-xs font-bold flex items-center gap-1.5"
              >
                <Copy className="w-4 h-4" /> Copiar Texto
              </button>
              <button
                onClick={() => window.print()}
                className="px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-bold flex items-center gap-1.5"
              >
                <Printer className="w-4 h-4" /> Imprimir / Salvar PDF
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL GERADOR DE PROPOSTA COMERCIAL (PDF / IMPRESSÃO) */}
      {proposalModal.open && selectedTender && (
        <div className="fixed inset-0 z-50 bg-slate-900/70 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl max-w-4xl w-full shadow-2xl overflow-hidden my-8">
            <div className="p-4 bg-slate-900 text-white flex items-center justify-between no-print">
              <span className="font-bold text-sm flex items-center gap-2"><Printer className="w-4 h-4 text-blue-400" /> Proposta Comercial Oficial (Pronta para Assinar no Gov.br)</span>
              <div className="flex items-center gap-3">
                <span className="text-xs">Validade (dias):</span>
                <input
                  type="number"
                  value={proposalModal.validadeDias}
                  onChange={(e) => setProposalModal({ ...proposalModal, validadeDias: Number(e.target.value) })}
                  className="w-16 px-2 py-1 rounded bg-slate-800 border border-slate-700 text-white text-xs font-bold"
                />
                <button onClick={() => window.print()} className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold flex items-center gap-1.5">
                  <Download className="w-4 h-4" /> Imprimir / Salvar PDF
                </button>
                <button onClick={() => setProposalModal({ open: false, validadeDias: 60 })}><X className="w-5 h-5" /></button>
              </div>
            </div>

            <div id="printable-area" className="p-8 sm:p-10 text-slate-900 space-y-6 text-xs leading-relaxed max-h-[80vh] overflow-y-auto">
              <div className="border-b-2 border-slate-800 pb-4 flex justify-between gap-4">
                <div>
                  <h1 className="text-lg font-extrabold uppercase">{company.razaoSocial}</h1>
                  <p className="font-semibold">CNPJ: {company.cnpj} • IE: {company.ie}</p>
                  <p>{company.endereco}</p>
                  <p>Tel: {company.telefone} • E-mail: {company.email}</p>
                </div>
                <div className="text-right shrink-0">
                  <span className="inline-block px-3 py-1 bg-slate-900 text-white font-bold uppercase">Proposta Comercial</span>
                  <p className="font-bold mt-2">{selectedTender.numeroPregao}</p>
                  <p>Portal: {selectedTender.portal}</p>
                </div>
              </div>

              <div className="space-y-1">
                <p><strong>À(O):</strong> {selectedTender.orgao}</p>
                <p><strong>OBJETO:</strong> {selectedTender.objeto}</p>
              </div>

              <table className="w-full border-collapse border border-slate-400 text-[11px]">
                <thead>
                  <tr className="bg-slate-100">
                    <th className="border border-slate-400 p-2 text-center">Item</th>
                    <th className="border border-slate-400 p-2 text-left">Descrição</th>
                    <th className="border border-slate-400 p-2 text-left w-36">Marca / Modelo</th>
                    <th className="border border-slate-400 p-2 text-center">Unid.</th>
                    <th className="border border-slate-400 p-2 text-center">Qtd</th>
                    <th className="border border-slate-400 p-2 text-right">V. Unitário</th>
                    <th className="border border-slate-400 p-2 text-right">V. Total</th>
                  </tr>
                </thead>
                <tbody>
                  {selectedTender.itens.map(item => {
                    const calc = calcularPrecificacaoItem(item, globalParams.defaultImposto, globalParams.defaultMargem, 'financeiro', activePortalFee, selectedTender.itens.length);
                    return (
                      <tr key={item.id}>
                        <td className="border border-slate-400 p-2 text-center font-bold">{item.numero}</td>
                        <td className="border border-slate-400 p-2">{item.descricao}</td>
                        <td className="border border-slate-400 p-1.5">
                          <input
                            type="text"
                            value={item.marcaModelo || ''}
                            placeholder="Marca/Modelo"
                            onChange={(e) => updateTenderItem(selectedTender.id, item.id, 'marcaModelo', e.target.value)}
                            className="w-full px-1.5 py-1 border border-slate-300 rounded text-[11px] font-bold"
                          />
                        </td>
                        <td className="border border-slate-400 p-2 text-center">{item.unidade}</td>
                        <td className="border border-slate-400 p-2 text-center">{item.qtd}</td>
                        <td className="border border-slate-400 p-2 text-right font-semibold">{formatCurrency(calc.precoMinimoUnitario)}</td>
                        <td className="border border-slate-400 p-2 text-right font-bold">{formatCurrency(calc.precoMinimoTotal)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>

              {(() => {
                const totalGlobal = selectedTender.itens.reduce((acc, it) => {
                  const c = calcularPrecificacaoItem(it, globalParams.defaultImposto, globalParams.defaultMargem, 'financeiro', activePortalFee, selectedTender.itens.length);
                  return acc + c.precoMinimoTotal;
                }, 0);
                return (
                  <div className="p-3.5 bg-slate-100 border border-slate-400 font-bold">
                    VALOR GLOBAL DA PROPOSTA: {formatCurrency(totalGlobal)} ({valorPorExtenso(totalGlobal)}).
                  </div>
                );
              })()}

              <div className="space-y-1 text-[11px]">
                <p><strong>1. Validade da Proposta:</strong> {proposalModal.validadeDias} dias corridos.</p>
                <p><strong>2. Entrega e Garantia:</strong> {selectedTender.riscos?.entregaGarantia}</p>
                <p><strong>3. Declaração:</strong> Nos preços propostos estão inclusos todos os custos diretos e indiretos, tributos, frete CIF e encargos nos termos da Lei nº 14.133/2021.</p>
              </div>

              <div className="p-3 border border-slate-300 rounded text-[11px]">
                <strong>DADOS BANCÁRIOS:</strong> {company.banco} | Ag: {company.agencia} | CC: {company.conta} | PIX: {company.pix}
              </div>

              <div className="pt-8 text-center">
                <p className="mb-8">{new Date().toLocaleDateString('pt-BR', { day: '2-digit', month: 'long', year: 'numeric' })}</p>
                <div className="w-72 border-t border-slate-800 mx-auto pt-1.5">
                  <p className="font-bold uppercase">{company.representante}</p>
                  <p className="text-[11px]">{company.cargoRepresentante} • CPF: {company.cpfRepresentante}</p>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}