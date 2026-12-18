/**
 * Exportación del panel de Consumo IA → informe para análisis.
 *
 * Genera, a partir de los rollups que YA muestra `ConsumoIATab` (sin red), dos
 * formatos:
 *  - **Markdown**: informe legible + un "brief" de optimización listo para
 *    pegar en una IA (Claude/ChatGPT) y pedirle un plan de reducción de costo.
 *    El brief incluye la economía de tokens correcta (caching, visión) para que
 *    el análisis no caiga en mitos (p. ej. "comprimir bytes baja tokens").
 *  - **JSON**: volcado completo y estructurado (machine-readable).
 *
 * Los rollups `app` (scope `app`, autogenerado) y `usuarios` (suma de scope
 * `user`) son DISJUNTOS, por lo que su suma es el consumo total sin doble conteo.
 */

import type {
  AiUsageRollup,
  ModelGroup,
  AiUsageUserRow,
  AiUsageBucketStat,
  Usuario,
} from '@app-types';
import { fmtAiUsd, totalRows, roundUsd } from './aiCostReview';
import { MODEL_CHANGELOG } from './modelConfig';

export interface ExportConsumoIAInput {
  mes: string;
  groups?: ModelGroup[];
  /** Rollup del aplicativo (scope `app`, autogenerado). */
  app: AiUsageRollup | null;
  /** Rollup agregado de usuarios (suma de scope `user`). */
  usuarios: AiUsageRollup | null;
  /** Filas por usuario (para el top y el detalle por usuario). */
  topUsers: AiUsageUserRow[];
  /** Nombres/emails resueltos por userId. */
  names: Record<string, Usuario>;
  /** Marca temporal de generación (ISO). */
  generadoEn: string;
}

function currentModels(groups: ModelGroup[] = []) {
  return Object.fromEntries(groups.flatMap(g => g.features.map(f => [f,{
    proveedor:g.provider, modelo:g.modelo, tipo:g.grupo, canal:g.channel,
    repo:g.channel === 'whatsapp' ? 'functions' : 'backend', tarifas:g.rates, aviso:g.warning,
  }] as const)));
}

const EMPTY_BUCKET: AiUsageBucketStat = { tokens: 0, calls: 0, costUsd: 0 };

function mergeBuckets(
  maps: Array<Record<string, AiUsageBucketStat> | undefined>,
): Record<string, AiUsageBucketStat> {
  const out: Record<string, AiUsageBucketStat> = {};
  for (const map of maps) {
    if (!map) continue;
    for (const [k, v] of Object.entries(map)) {
      const cur = out[k] ?? { ...EMPTY_BUCKET };
      out[k] = {
        tokens: cur.tokens + (v?.tokens ?? 0),
        calls: cur.calls + (v?.calls ?? 0),
        costUsd: roundUsd(cur.costUsd + (v?.costUsd ?? 0)),
      };
    }
  }
  return out;
}

function fmtTok(n: number): string {
  return (n || 0).toLocaleString('es-PE');
}

function fmtUsd(n: number): string {
  return fmtAiUsd(n);
}

function perCall(tokens: number, calls: number): string {
  return calls > 0 ? Math.round(tokens / calls).toLocaleString('es-PE') : '—';
}

function share(part: number, total: number): string {
  return total > 0 ? `${((part / total) * 100).toFixed(1)}%` : '—';
}

interface Totales {
  totalTokens: number;
  inputTokens: number;
  outputTokens: number;
  estimatedCostUsd: number;
  calls: number;
}

function totalsOf(r: AiUsageRollup | null): Totales {
  return {
    totalTokens: r?.totalTokens ?? 0,
    inputTokens: r?.inputTokens ?? 0,
    outputTokens: r?.outputTokens ?? 0,
    estimatedCostUsd: r?.estimatedCostUsd ?? 0,
    calls: r?.calls ?? 0,
  };
}

function sumTotals(a: Totales, b: Totales): Totales {
  return {
    totalTokens: a.totalTokens + b.totalTokens,
    inputTokens: a.inputTokens + b.inputTokens,
    outputTokens: a.outputTokens + b.outputTokens,
    estimatedCostUsd: roundUsd(a.estimatedCostUsd + b.estimatedCostUsd),
    calls: a.calls + b.calls,
  };
}

function featureRows(
  buckets: Record<string, AiUsageBucketStat>,
  totalTokens: number,
  groups: ModelGroup[] = [],
): string[] {
  const metaByFeature = currentModels(groups);
  const entries = Object.entries(buckets).sort(
    (a, b) => b[1].tokens - a[1].tokens,
  );
  if (entries.length === 0) return ['| _(sin datos)_ |  |  |  |  |  |  |  |  |'];
  return entries.map(([label, v]) => {
    const m = metaByFeature[label];
    const meta = m
      ? `${m.proveedor} · ${m.modelo}`
      : '—';
    const tipo = m ? `${m.tipo} (${m.repo})` : '—';
    return `| \`${label}\` | ${meta} | ${tipo} | ${fmtTok(v.tokens)} | ${share(v.tokens, totalTokens)} | ${v.calls} | ${perCall(v.tokens, v.calls)} | ${fmtUsd(v.costUsd)} | ${v.calls > 0 ? fmtUsd(v.costUsd / v.calls) : '—'} |`;
  });
}

function providerRows(buckets: Record<string, AiUsageBucketStat>): string[] {
  const entries = Object.entries(buckets).sort(
    (a, b) => b[1].costUsd - a[1].costUsd,
  );
  if (entries.length === 0) return ['| _(sin datos)_ |  |  |  |'];
  return entries.map(
    ([label, v]) =>
      `| ${label} | ${fmtTok(v.tokens)} | ${v.calls} | ${fmtUsd(v.costUsd)} |`,
  );
}

const ANALYSIS_PROMPT = '## Revisión sugerida\nCompara el costo por llamada y el volumen por función. Distingue los modelos observados en el periodo de la configuración actual. Considera el costo por duración del audio y por imagen antes de sugerir optimizaciones.';

/** Construye el informe Markdown (legible + brief para IA). */
export function buildConsumoIAMarkdown(input: ExportConsumoIAInput): string {
  const { mes, app, usuarios, topUsers, names, generadoEn } = input;

  const appT = totalsOf(app);
  const userT = totalsOf(usuarios);
  const total = sumTotals(appT, userT);
  const review = totalRows(mes, [app, usuarios].filter((r): r is AiUsageRollup => !!r));

  const byFeature = mergeBuckets([app?.byFeature, usuarios?.byFeature]);
  const byProvider = mergeBuckets([app?.byProvider, usuarios?.byProvider]);

  const lines: string[] = [];
  lines.push(`# Informe de Consumo de IA — ${mes}`);
  lines.push('');
  lines.push(`> Generado: ${generadoEn}`);
  lines.push(
    '> Estimaciones en USD a partir de eventos históricos y resúmenes mensuales. La factura del proveedor se consulta por separado.',
  );
  lines.push('');

  lines.push('## Resumen');
  lines.push('');
  lines.push(
    '| Ámbito | Tokens | Entrada | Salida | Costo (USD) | Llamadas | Tok/llamada |',
  );
  lines.push('|---|---:|---:|---:|---:|---:|---:|');
  lines.push(
    `| Aplicativo (autogenerado) | ${fmtTok(appT.totalTokens)} | ${fmtTok(appT.inputTokens)} | ${fmtTok(appT.outputTokens)} | ${fmtUsd(appT.estimatedCostUsd)} | ${appT.calls} | ${perCall(appT.totalTokens, appT.calls)} |`,
  );
  lines.push(
    `| Usuarios (suma) | ${fmtTok(userT.totalTokens)} | ${fmtTok(userT.inputTokens)} | ${fmtTok(userT.outputTokens)} | ${fmtUsd(userT.estimatedCostUsd)} | ${userT.calls} | ${perCall(userT.totalTokens, userT.calls)} |`,
  );
  lines.push(
    `| **Total** | **${fmtTok(total.totalTokens)}** | ${fmtTok(total.inputTokens)} | ${fmtTok(total.outputTokens)} | **${fmtUsd(total.estimatedCostUsd)}** | ${total.calls} | ${perCall(total.totalTokens, total.calls)} |`,
  );
  lines.push('');

  lines.push('Estimación original de las llamadas ' + fmtUsd(review.originalCostUsd ?? 0) + '. Diferencia de llamadas frente al resumen anterior ' + (review.missingCalls ?? 0) + '.');
  lines.push('Llamadas con costo o duración aproximados ' + (review.approximateCalls ?? 0) + '. Sin tarifa verificada ' + (review.unpricedCalls ?? 0) + '.', '');
  lines.push('## Modelos observados en el mes', '', '| Modelo | Tokens | Llamadas | Costo USD |', '|---|---:|---:|---:|');
  lines.push(...providerRows(review.byModel ?? {}),'');
  lines.push('## Consolidado por feature (aplicativo + usuarios)');
  lines.push('');
  lines.push(
    '| Feature | Proveedor · Modelo configurado hoy | Función (servicio) | Tokens | % | Llamadas | Tok/llamada | Costo USD | USD/llamada |',
  );
  lines.push('|---|---|---|---:|---:|---:|---:|---:|---:|');
  for (const row of featureRows(byFeature, total.totalTokens,input.groups)) lines.push(row);
  lines.push('');

  lines.push('## Consolidado por proveedor');
  lines.push('');
  lines.push('| Proveedor | Tokens | Llamadas | Costo USD |');
  lines.push('|---|---:|---:|---:|');
  for (const row of providerRows(byProvider)) lines.push(row);
  lines.push('');

  lines.push(`## Top usuarios (${Math.min(topUsers.length, 15)})`);
  lines.push('');
  lines.push('| # | Usuario | Email | Tokens | Costo USD | Llamadas |');
  lines.push('|---:|---|---|---:|---:|---:|');
  topUsers.slice(0, 15).forEach((u, i) => {
    const meta = names[u.userId];
    const nombre = meta?.nombre ?? u.nombre ?? '—';
    const email = meta?.email ?? u.email ?? u.userId;
    lines.push(
      `| ${i + 1} | ${nombre} | ${email} | ${fmtTok(u.totalTokens)} | ${fmtUsd(u.estimatedCostUsd)} | ${u.calls} |`,
    );
  });
  if (topUsers.length === 0) lines.push('| — | _(sin datos)_ |  |  |  |  |');
  lines.push('');

  lines.push('## Contexto técnico (arquitectura del consumo de IA)');
  lines.push('');
  lines.push(
    '- **Backend NestJS** (`gastos-backend`): chat asistente, OCR web/compartidos, voz, métricas PRO, generación de imagen (OpenAI).',
  );
  lines.push(
    '- **Firebase Functions** (`gastos-firebase-functions`): bot de WhatsApp (OCR de recibos + parseo/clasificación), transcripción de audio (OpenAI).',
  );
  lines.push('- El costo usa los tokens de entrada y salida de cada modelo, o la duración del audio y el número de imágenes cuando corresponde. La estimación histórica conserva el registro original.', '');

  if (MODEL_CHANGELOG.length > 0) {
    lines.push('## Cambios de modelo recientes');
    lines.push('');
    for (const c of MODEL_CHANGELOG) {
      lines.push(`- **${c.fecha}** — ${c.titulo}`);
      if (c.detalle) lines.push(`  - ${c.detalle}`);
      lines.push(
        `  - Afecta: ${c.afecta.join(', ')} (todos los usuarios de esas funciones)`,
      );
    }
    lines.push('');
  }

  lines.push(ANALYSIS_PROMPT);
  lines.push('');

  return lines.join('\n');
}

/** Construye el volcado JSON estructurado (machine-readable). */
export function buildConsumoIAJson(input: ExportConsumoIAInput): string {
  const { mes, app, usuarios, topUsers, names, generadoEn } = input;
  const appT = totalsOf(app);
  const userT = totalsOf(usuarios);

  const review = totalRows(mes,[app,usuarios].filter((r): r is AiUsageRollup => !!r));
  const payload = {
    mes,
    generadoEn,
    fuente: {
      eventos: 'aiUsageEvents',
      app: 'aiUsageAppMonthly',
      usuarios: 'aiUsageMonthly',
      nota: 'Costos estimados con tarifas configuradas, no factura real del vendor.',
    },
    resumen: {
      aplicativo: appT,
      usuarios: userT,
      total: sumTotals(appT, userT),
    },
    consolidadoPorFeature: mergeBuckets([app?.byFeature, usuarios?.byFeature]),
    consolidadoPorProveedor: mergeBuckets([
      app?.byProvider,
      usuarios?.byProvider,
    ]),
    aplicativoPorFeature: app?.byFeature ?? {},
    usuariosPorFeature: usuarios?.byFeature ?? {},
    topUsuarios: topUsers.slice(0, 100).map((u) => ({
      userId: u.userId,
      nombre: names[u.userId]?.nombre ?? u.nombre ?? null,
      email: names[u.userId]?.email ?? u.email ?? null,
      totalTokens: u.totalTokens,
      inputTokens: u.inputTokens,
      outputTokens: u.outputTokens,
      estimatedCostUsd: u.estimatedCostUsd,
      calls: u.calls,
      byFeature: u.byFeature,
      byProvider: u.byProvider,
    })),
    modelosObservados: review.byModel,
    estimacionOriginalUsd: review.originalCostUsd,
    diferenciaLlamadas: review.missingCalls ?? 0,
    llamadasAproximadas: review.approximateCalls ?? 0,
    llamadasSinTarifa: review.unpricedCalls ?? 0,
    featureMeta: currentModels(input.groups),
    configuracionActual: input.groups ?? [],
    cambiosModelo: MODEL_CHANGELOG,
  };

  return JSON.stringify(payload, null, 2);
}

/** Descarga un archivo de texto en el navegador (patrón estándar del proyecto). */
export function downloadConsumoIA(
  filename: string,
  content: string,
  mime: string,
): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
