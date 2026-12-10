import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import {execSync} from 'child_process';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';

interface BuildChangedFileMeta {
  path: string;
  module: string;
  targetTab?: string;
  status: 'NOVO' | 'ATUALIZADO';
  modifiedAt: string;
}

interface BuildManifestPayload {
  version: string;
  buildId: string;
  buildTimeIso: string;
  commitShort?: string;
  commitMessage?: string;
  detectionSource: 'git' | 'filesystem';
  totalChangedCount: number;
  modulesTouched: string[];
  primaryTab?: string;
  changedFiles: BuildChangedFileMeta[];
}

function formatBahiaBuildStamp(date: Date): string {
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Bahia',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });
  const parts: Record<string, string> = {};
  for (const p of fmt.formatToParts(date)) {
    if (p.type !== 'literal') parts[p.type] = p.value;
  }
  const hour = parts.hour === '24' ? '00' : parts.hour;
  return `${parts.year}${parts.month}${parts.day}-${hour}${parts.minute}${parts.second}`;
}

function classifyRepoFile(relPath: string): {module: string; targetTab: string} {
  const p = relPath.replace(/\\/g, '/').toLowerCase();
  if (p.includes('receita') || p.includes('cnpjanalysis') || p.includes('portaltransparencia')) {
    return {module: 'Análise de CNPJ & Receita', targetTab: 'analise-cnpj'};
  }
  if (p.includes('radar') || p.includes('pncp') || p.includes('uasg') || p.includes('dailydigest')) {
    return {module: 'Radar & PNCP', targetTab: 'radar'};
  }
  if (p.includes('biddingroom') || p.includes('routes/bidding')) {
    return {module: 'Sala de Disputa', targetTab: 'sala-lances'};
  }
  if (p.includes('offeranalyzer') || p.includes('editalask') || p.includes('routes/ai')) {
    return {module: 'Analisador & Copiloto IA', targetTab: 'analisador-oferta'};
  }
  if (p.includes('supplier') || p.includes('fornecedor')) {
    return {module: 'Fornecedores & Cotações', targetTab: 'fornecedores'};
  }
  if (p.includes('companyview') || p.includes('auth') || p.includes('tenant')) {
    return {module: 'Empresa, Auth & Multi-empresa', targetTab: 'perfil-usuarios'};
  }
  if (p.includes('finance') || p.includes('nfe') || p.includes('webhook') || p.includes('pix') || p.includes('tax')) {
    return {module: 'Financeiro & Tributário', targetTab: 'painel-financeiro'};
  }
  if (p.includes('robot')) {
    return {module: 'Robô de Monitoramento', targetTab: 'robo-monitoramento'};
  }
  if (p.includes('notification') || p.includes('externalalerts')) {
    return {module: 'Central de Alertas & E-mail', targetTab: 'tarefas-notificacoes'};
  }
  if (p.includes('systemcheck') || p.includes('health')) {
    return {module: 'Saúde & Diagnóstico', targetTab: 'verificacao-sistema'};
  }
  if (p.includes('updatesview') || p.includes('systemupdates') || p === 'vite.config.ts') {
    return {module: 'Sistema de Atualizações & Build', targetTab: 'atualizacoes'};
  }
  if (p.startsWith('server/') || p === 'server.ts') {
    return {module: 'Backend Express & APIs', targetTab: 'dashboard'};
  }
  if (p.startsWith('supabase/')) {
    return {module: 'Banco Supabase & Migrations', targetTab: 'perfil-usuarios'};
  }
  return {module: 'Interface & Núcleo NEXLIC', targetTab: 'dashboard'};
}

function tryReadGitBuildInfo(rootDir: string): {
  available: boolean;
  commitShort?: string;
  commitMessage?: string;
  files: BuildChangedFileMeta[];
} {
  if (!fs.existsSync(path.join(rootDir, '.git'))) {
    return {available: false, files: []};
  }
  try {
    const runGit = (cmd: string) =>
      execSync(cmd, {cwd: rootDir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore']}).trim();

    const commitShort = runGit('git rev-parse --short HEAD');
    const commitMessage = runGit('git log -1 --format=%s');
    const statusRaw = runGit('git status --porcelain');
    const fileMap = new Map<string, BuildChangedFileMeta>();

    const addFile = (rel: string, status: 'NOVO' | 'ATUALIZADO') => {
      const cleanRel = rel.replace(/^"+|"+$/g, '').replace(/\\/g, '/').trim();
      if (!cleanRel || cleanRel.startsWith('dist/') || cleanRel.startsWith('node_modules/')) return;
      const abs = path.join(rootDir, cleanRel);
      let modifiedAt = new Date().toISOString();
      try {
        if (fs.existsSync(abs)) {
          modifiedAt = fs.statSync(abs).mtime.toISOString();
        }
      } catch {
        // ignore stat errors
      }
      const cls = classifyRepoFile(cleanRel);
      if (!fileMap.has(cleanRel)) {
        fileMap.set(cleanRel, {
          path: cleanRel,
          module: cls.module,
          targetTab: cls.targetTab,
          status,
          modifiedAt,
        });
      }
    };

    if (statusRaw) {
      for (const line of statusRaw.split(/\r?\n/)) {
        if (line.length < 4) continue;
        const code = line.slice(0, 2);
        const filePath = line.slice(3).split(' -> ').pop() || '';
        const status: 'NOVO' | 'ATUALIZADO' = code.includes('?') || code.includes('A') ? 'NOVO' : 'ATUALIZADO';
        addFile(filePath, status);
      }
    }

    if (fileMap.size === 0) {
      const diffRaw = runGit('git diff-tree --no-commit-id --name-status -r HEAD');
      for (const line of diffRaw.split(/\r?\n/)) {
        const parts = line.split(/\t+/);
        if (parts.length < 2) continue;
        const st = parts[0].startsWith('A') ? 'NOVO' : 'ATUALIZADO';
        addFile(parts[parts.length - 1], st);
      }
    }

    return {
      available: true,
      commitShort: commitShort || undefined,
      commitMessage: commitMessage || undefined,
      files: Array.from(fileMap.values()),
    };
  } catch {
    return {available: false, files: []};
  }
}

function collectRecentFilesystemChanges(rootDir: string): {
  files: BuildChangedFileMeta[];
  totalRecentCount: number;
} {
  const candidates: Array<{relPath: string; mtimeMs: number; birthtimeMs: number}> = [];
  const scanDirs = ['src', 'server', 'supabase/functions', 'supabase/migrations'];
  const rootFiles = [
    'server.ts',
    'vite.config.ts',
    'package.json',
    'Dockerfile',
    '.env.example',
    'index.html',
    'metadata.json',
  ];

  const walk = (absDir: string) => {
    if (!fs.existsSync(absDir)) return;
    const entries = fs.readdirSync(absDir, {withFileTypes: true});
    for (const entry of entries) {
      if (entry.name.startsWith('.') || entry.name === 'node_modules' || entry.name === 'dist') {
        continue;
      }
      const fullPath = path.join(absDir, entry.name);
      if (entry.isDirectory()) {
        walk(fullPath);
      } else if (/\.(ts|tsx|js|jsx|css|html|json|sql)$/i.test(entry.name)) {
        try {
          const st = fs.statSync(fullPath);
          candidates.push({
            relPath: path.relative(rootDir, fullPath).replace(/\\/g, '/'),
            mtimeMs: st.mtimeMs,
            birthtimeMs: st.birthtimeMs,
          });
        } catch {
          // ignore unreadable files
        }
      }
    }
  };

  for (const dir of scanDirs) {
    walk(path.join(rootDir, dir));
  }
  for (const rf of rootFiles) {
    const full = path.join(rootDir, rf);
    if (fs.existsSync(full)) {
      try {
        const st = fs.statSync(full);
        candidates.push({
          relPath: rf,
          mtimeMs: st.mtimeMs,
          birthtimeMs: st.birthtimeMs,
        });
      } catch {
        // ignore
      }
    }
  }

  candidates.sort((a, b) => b.mtimeMs - a.mtimeMs);
  if (candidates.length === 0) {
    return {files: [], totalRecentCount: 0};
  }

  const newestMs = candidates[0].mtimeMs;
  // Considera arquivos alterados na janela ativa recente (até 2h antes do último arquivo salvo), mínimo 8 e máximo 24 arquivos
  const windowCutoffMs = newestMs - 2 * 60 * 60 * 1000;
  let active = candidates.filter((c) => c.mtimeMs >= windowCutoffMs);
  if (active.length < 8) {
    active = candidates.slice(0, 12);
  }
  const totalRecentCount = active.length;
  const sliced = active.slice(0, 24);

  const files: BuildChangedFileMeta[] = sliced.map((item) => {
    const cls = classifyRepoFile(item.relPath);
    const isLikelyNew = Math.abs(item.mtimeMs - item.birthtimeMs) < 120_000 && item.mtimeMs >= windowCutoffMs;
    return {
      path: item.relPath,
      module: cls.module,
      targetTab: cls.targetTab,
      status: isLikelyNew ? 'NOVO' : 'ATUALIZADO',
      modifiedAt: new Date(item.mtimeMs).toISOString(),
    };
  });

  return {files, totalRecentCount};
}

function buildAutoManifest(rootDir: string, buildDate: Date, buildVersion: string): BuildManifestPayload {
  const buildTimeIso = buildDate.toISOString();
  const buildStamp = formatBahiaBuildStamp(buildDate);

  const gitInfo = tryReadGitBuildInfo(rootDir);
  let detectionSource: 'git' | 'filesystem' = 'filesystem';
  let changedFiles: BuildChangedFileMeta[] = [];
  let totalChangedCount = 0;

  if (gitInfo.available && gitInfo.files.length > 0) {
    detectionSource = 'git';
    totalChangedCount = gitInfo.files.length;
    changedFiles = gitInfo.files.slice(0, 24);
  } else {
    const fsInfo = collectRecentFilesystemChanges(rootDir);
    changedFiles = fsInfo.files;
    totalChangedCount = fsInfo.totalRecentCount;
  }

  const digestSource = changedFiles
    .slice(0, 15)
    .map((f) => `${f.path}:${f.modifiedAt}`)
    .join('|');
  const shortDigest = crypto
    .createHash('sha1')
    .update(digestSource || buildTimeIso)
    .digest('hex')
    .slice(0, 6);

  const idSuffix = gitInfo.commitShort ? `${gitInfo.commitShort}-${shortDigest}` : shortDigest;
  const buildId = `${buildVersion}+${buildStamp}-${idSuffix}`;

  const moduleCount = new Map<string, {count: number; tab?: string}>();
  for (const f of changedFiles) {
    const prev = moduleCount.get(f.module) || {count: 0, tab: f.targetTab};
    moduleCount.set(f.module, {count: prev.count + 1, tab: prev.tab || f.targetTab});
  }

  const modulesRanked = Array.from(moduleCount.entries()).sort((a, b) => b[1].count - a[1].count);
  const modulesTouched = modulesRanked.map(([mod]) => mod);
  const primaryNonUpdates = modulesRanked.find(
    ([mod, meta]) => meta.tab && meta.tab !== 'atualizacoes' && mod !== 'Sistema de Atualizações & Build'
  );
  const primaryTab = primaryNonUpdates?.[1].tab || modulesRanked[0]?.[1].tab || 'dashboard';

  return {
    version: buildVersion,
    buildId,
    buildTimeIso,
    ...(gitInfo.commitShort ? {commitShort: gitInfo.commitShort} : {}),
    ...(gitInfo.commitMessage ? {commitMessage: gitInfo.commitMessage} : {}),
    detectionSource,
    totalChangedCount,
    modulesTouched,
    primaryTab,
    changedFiles,
  };
}

export default defineConfig(() => {
  const buildDate = new Date();
  const buildVersion = (process.env.VITE_APP_VERSION || 'v5.1.0').trim() || 'v5.1.0';
  const manifest = buildAutoManifest(__dirname, buildDate, buildVersion);

  return {
    define: {
      __NEXLIC_BUILD_TIME__: JSON.stringify(manifest.buildTimeIso),
      __NEXLIC_BUILD_VERSION__: JSON.stringify(manifest.version),
      __NEXLIC_BUILD_ID__: JSON.stringify(manifest.buildId),
      __NEXLIC_BUILD_MANIFEST__: JSON.stringify(JSON.stringify(manifest)),
    },
    plugins: [
      react(),
      tailwindcss(),
      {
        name: 'nexlic-build-meta-and-no-cache',
        transformIndexHtml(html: string) {
          const metaTag = `    <meta name="nexlic-build" content="${manifest.buildId}" data-build-time="${manifest.buildTimeIso}" />\n`;
          return html.includes('</head>') ? html.replace('</head>', `${metaTag}  </head>`) : html;
        },
        configureServer(server) {
          server.middlewares.use((req, res, next) => {
            const url = req.url || '';
            if (url === '/' || url.endsWith('.html') || !url.includes('.')) {
              res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
              res.setHeader('Pragma', 'no-cache');
              res.setHeader('Expires', '0');
            }
            next();
          });
        },
      },
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      headers: {
        'Cache-Control': 'no-store, no-cache, must-revalidate',
      },
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
