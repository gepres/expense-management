import type {
  AiUsageBucketStat,
  AiUsageRollup,
  AiUsageUserRow,
  AiUsageSortBy,
  ModelGroup,
} from '@app-types';

export interface LegacyReview {
  rows: (AiUsageBucketStat & {
    key: string;
    inputTokens: number;
    outputTokens: number;
    feature: string;
    model: string;
    provider: string;
    delta: number;
    approximateCalls: number;
    unpricedCalls: number;
  })[];
  byEvent: Record<string, number>;
}

export const roundUsd = (n: number) => Math.round(n * 1e10) / 1e10;
export const fmtAiUsd = (value: number) =>
  'US$' +
  value.toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 8 });

function addBucket(
  target: Record<string, AiUsageBucketStat>,
  name: string,
  r: AiUsageBucketStat,
) {
  const prev = target[name];
  target[name] = {
    ...((prev?.timedCalls || r.timedCalls) ? {
      latencyMs:(prev?.latencyMs??0)+(r.latencyMs??0),
      timedCalls:(prev?.timedCalls??0)+(r.timedCalls??0),
      backupCalls:(prev?.backupCalls??0)+(r.backupCalls??0),
    }:{}),
    tokens: (prev?.tokens ?? 0) + r.tokens,
    calls: (prev?.calls ?? 0) + r.calls,
    costUsd: roundUsd((prev?.costUsd ?? 0) + r.costUsd),
  };
}

export function reviewRollup(
  data: AiUsageRollup | null,
  key: string,
  review: LegacyReview,
): AiUsageRollup | null {
  if (data?.originalCostUsd !== undefined) return data;
  const rows = review.rows.filter((r) => r.key === key);
  if (!rows.length) return data;
  const fresh = data?.usageV2;
  const copy: AiUsageRollup = {
    mes: key.slice(-7),
    byFeature: { ...fresh?.byFeature },
    byProvider: { ...fresh?.byProvider },
    byModel: { ...fresh?.byModel },
    totalTokens: fresh?.totalTokens ?? 0,
    inputTokens: fresh?.inputTokens ?? 0,
    outputTokens: fresh?.outputTokens ?? 0,
    calls: fresh?.calls ?? 0,
    nonQuotaTokens: data?.nonQuotaTokens ?? 0,
    originalCostUsd: fresh?.estimatedCostUsd ?? 0,
    estimatedCostUsd: fresh?.estimatedCostUsd ?? 0,
    approximateCalls: fresh?.approximateCalls ?? 0,
    unpricedCalls: fresh?.unpricedCalls ?? 0,
    quotaUsed: Math.max(0, (data?.totalTokens ?? 0) - (data?.nonQuotaTokens ?? 0)),
    missingCalls: 0,
  };
  for (const r of rows) {
    copy.estimatedCostUsd = roundUsd(copy.estimatedCostUsd + r.costUsd);
    copy.originalCostUsd = roundUsd((copy.originalCostUsd ?? 0) + r.costUsd - r.delta);
    copy.approximateCalls = (copy.approximateCalls ?? 0) + r.approximateCalls;
    copy.unpricedCalls = (copy.unpricedCalls ?? 0) + r.unpricedCalls;
    copy.totalTokens += r.tokens;
    copy.inputTokens += r.inputTokens;
    copy.outputTokens += r.outputTokens;
    copy.calls += r.calls;
    addBucket(copy.byFeature, r.feature, r);
    addBucket(copy.byProvider, r.provider, r);
    addBucket(copy.byModel!, r.model, r);
  }
  copy.missingCalls = copy.calls - (data?.calls ?? 0);
  return copy;
}

export function reviewUsers(
  mes: string,
  users: AiUsageUserRow[],
  review: LegacyReview,
  sort: AiUsageSortBy,
) {
  const current = new Map(users.map((row) => [row.docId, row]));
  const ids = new Set(current.keys());
  for (const r of review.rows) if (r.key.endsWith('_' + mes)) ids.add(r.key);
  const rows: AiUsageUserRow[] = [];
  for (const docId of ids) {
    const stored = current.get(docId);
    const row = reviewRollup(stored ?? null, docId, review);
    if (row)
      rows.push({ ...stored, ...row, userId: stored?.userId ?? docId.slice(0, -8), docId });
  }
  return rows.sort((a, b) => b[sort] - a[sort] || a.docId.localeCompare(b.docId));
}

export function totalRows(mes: string, rows: AiUsageRollup[]): AiUsageRollup {
  const sum: AiUsageRollup = {
    mes,
    totalTokens: 0,
    inputTokens: 0,
    outputTokens: 0,
    calls: 0,
    byFeature: {},
    byModel: {},
    byProvider: {},
    estimatedCostUsd: 0,
  };
  for (const row of rows) {
    for (const k of [
      'totalTokens',
      'inputTokens',
      'outputTokens',
      'calls',
      'nonQuotaTokens',
      'approximateCalls',
      'unpricedCalls',
      'missingCalls',
    ] as const) {
      sum[k] = (sum[k] ?? 0) + (row[k] ?? 0);
    }
    sum.estimatedCostUsd = roundUsd(sum.estimatedCostUsd + row.estimatedCostUsd);
    sum.originalCostUsd = roundUsd(
      (sum.originalCostUsd ?? 0) + (row.originalCostUsd ?? row.estimatedCostUsd),
    );
    for (const k of ['byFeature', 'byProvider', 'byModel'] as const) {
      for (const [id, bucket] of Object.entries(row[k] ?? {})) addBucket(sum[k]!, id, bucket);
    }
  }
  return sum;
}

export function rateText(g: ModelGroup) {
  const r = g.rates;
  if (!r) return 'Tarifa no disponible';
  const parts: string[] = [];
  if (r.input != null && r.output != null) {
    parts.push(
      'Entrada ' +
        fmtAiUsd(r.input) +
        ' · salida ' +
        fmtAiUsd(r.output) +
        ' por millón de tokens',
    );
    if (r.audio != null) parts.push('Audio ' + fmtAiUsd(r.audio) + ' por millón');
    if (r.image != null) parts.push('Imagen entrante ' + fmtAiUsd(r.image) + ' por millón');
    if (r.read != null) parts.push('Lectura de caché ' + fmtAiUsd(r.read) + ' por millón');
    if (g.modelo === 'claude-haiku-5-5')
      parts.push('Más de 100.000 tokens de entrada · US$0,50 y US$2,50 por millón');
  }
  if (r.minute != null)
    parts.push((r.audio != null ? 'Aprox. ' : '') + fmtAiUsd(r.minute) + ' por minuto');
  if (r.perImage != null) parts.push('Aprox. ' + fmtAiUsd(r.perImage) + ' por imagen');
  return parts.join(' · ') || 'Tarifa no disponible';
}
