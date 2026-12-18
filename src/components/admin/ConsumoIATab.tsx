/**
 * Tab: Consumo IA — "consumos del aplicativo" (autogenerado) vs
 * "consumos de usuarios", top usuarios y desglose por feature/proveedor.
 *
 * Lee los rollups mensuales (top-level). Requiere las Firestore rules
 * desplegadas (`firebase deploy --only firestore`).
 */

import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  AiUsageAdminService,
  currentMonthKey,
  shiftMonthKey,
} from '@services/aiUsageAdmin';
import { authService } from '@services/firebase';
import type {
  AiUsageRollup,
  AiUsageUserRow,
  AiUsageBucketStat,
  AiUsageSortBy,
  ModelConfigResponse,
  QuotaConfig,
  Usuario,
} from '@app-types';
import {
  ChevronLeft,
  ChevronRight,
  Loader2,
  Cpu,
  Users,
  Bot,
  RefreshCw,
  AlertCircle,
  Download,
  FileText,
  FileJson,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import toast from 'react-hot-toast';
import { SegmentedControl } from '@components/common/SegmentedControl';
import { fmtAiUsd, totalRows } from '@utils/aiCostReview';
import { AiCostSummary, AiModelPanel } from './AiModelPanel';
import {
  buildConsumoIAMarkdown,
  buildConsumoIAJson,
  downloadConsumoIA,
  type ExportConsumoIAInput,
} from '@utils/exportConsumoIA';
import { MODEL_CHANGELOG } from '@utils/modelConfig';
import ConsumoIATrendChart, {
  type TrendPoint,
  type TrendGranularity,
} from './ConsumoIATrendChart';
import QuotaConfigEditor from './QuotaConfigEditor';
import QuotaAdjustModal from './QuotaAdjustModal';
import VendorCostPanel from './VendorCostPanel';


const TOP_SHOW = 15;
const TREND_MESES = 6;
const TREND_SEMANAS = 8;
const EVENTS_MAX = 5000;

function fmtTok(n: number): string {
  return (n || 0).toLocaleString('es-PE');
}

/** Lunes (00:00 UTC) de la semana de `d`. */
function startOfWeekMondayUTC(d: Date): Date {
  const x = new Date(
    Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()),
  );
  const day = x.getUTCDay(); // 0=domingo
  x.setUTCDate(x.getUTCDate() + (day === 0 ? -6 : 1 - day));
  return x;
}

/** Clave estable de semana (ISO del lunes, `YYYY-MM-DD`). */
function weekKeyUTC(d: Date): string {
  return startOfWeekMondayUTC(d).toISOString().slice(0, 10);
}

/** Etiqueta visible de semana (DD/MM del lunes). */
function weekLabelUTC(d: Date): string {
  const m = startOfWeekMondayUTC(d);
  const dd = String(m.getUTCDate()).padStart(2, '0');
  const mm = String(m.getUTCMonth() + 1).padStart(2, '0');
  return `${dd}/${mm}`;
}

/** Último instante (UTC) del mes `YYYY-MM`. */
function lastInstantOfMonthUTC(mes: string): Date {
  const [y, m] = mes.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0, 23, 59, 59, 999));
}

function BreakdownList({
  titulo,
  data,
}: {
  titulo: string;
  data: Record<string, AiUsageBucketStat>;
}) {
  const entries = Object.entries(data).sort(
    (a, b) => b[1].tokens - a[1].tokens,
  );
  const max = entries[0]?.[1].tokens || 1;
  if (entries.length === 0) {
    return (
      <div>
        <p className="text-xs font-semibold text-muted-foreground mb-2">
          {titulo}
        </p>
        <p className="text-sm text-muted-foreground">Sin datos</p>
      </div>
    );
  }
  return (
    <div>
      <p className="text-xs font-semibold text-muted-foreground mb-2">
        {titulo}
      </p>
      <div className="space-y-2">
        {entries.map(([k, v]) => (
          <div key={k}>
            <div className="flex flex-wrap justify-between gap-x-2 text-xs mb-1">
              <span className="break-all text-foreground">{k}</span>
              <span className="text-muted-foreground">
                {v.calls} llam. · {fmtTok(v.tokens)} tok · {fmtAiUsd(v.costUsd)}
                {!!v.timedCalls && <span className="block text-right text-[11px]">
                  {((v.latencyMs ?? 0) / v.timedCalls / 1000).toLocaleString('es-PE',{maximumFractionDigits:2})} s de media en {v.timedCalls} · {v.backupCalls ?? 0} con respaldo
                </span>}
              </span>
            </div>
            <div className="w-full bg-muted rounded-full h-1.5">
              <div
                className="h-full rounded-full bg-primary"
                style={{ width: `${Math.min((v.tokens / max) * 100, 100)}%` }}
              />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function StatCard({
  icon: Icon,
  label,
  rollup,
  accent,
}: {
  icon: LucideIcon;
  label: string;
  rollup: AiUsageRollup | null;
  accent: string;
}) {
  return (
    <div className="bg-card border border-border rounded-xl p-4">
      <div className="flex items-center gap-2 mb-2">
        <div className="p-1.5 bg-muted rounded-lg">
          <Icon className={`h-4 w-4 ${accent}`} />
        </div>
        <p className="text-sm font-medium text-muted-foreground">{label}</p>
      </div>
      <p className="text-2xl font-bold text-foreground">
        {fmtTok(rollup?.totalTokens ?? 0)}{' '}
        <span className="text-sm font-normal text-muted-foreground">tok</span>
      </p>
      <p className="text-xs text-muted-foreground mt-1">
        {fmtAiUsd(rollup?.estimatedCostUsd ?? 0)} ·{' '}
        {(rollup?.calls ?? 0).toLocaleString('es-PE')} llamadas
      </p>
    </div>
  );
}

export default function ConsumoIATab() {
  const [mes, setMes] = useState(() => currentMonthKey());
  const [app, setApp] = useState<AiUsageRollup | null>(null);
  const [topUsers, setTopUsers] = useState<AiUsageUserRow[]>([]);
  const [names, setNames] = useState<Record<string, Usuario>>({});
  const [sortBy, setSortBy] = useState<AiUsageSortBy>('totalTokens');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [topError, setTopError] = useState<string | null>(null);
  const [expandido, setExpandido] = useState<string | null>(null);
  const [ajustar, setAjustar] = useState<{
    userId: string;
    nombre: string;
    used: number;
  } | null>(null);
  const [quotaCfg, setQuotaCfg] = useState<QuotaConfig | null>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [granularity, setGranularity] = useState<TrendGranularity>('mes');
  const [trend, setTrend] = useState<TrendPoint[]>([]);
  const [trendLoading, setTrendLoading] = useState(true);
  const [markerLabels, setMarkerLabels] = useState<string[]>([]);
  const [trendAviso, setTrendAviso] = useState<string | null>(null);
  const [modelConfig, setModelConfig] = useState<ModelConfigResponse | null>(null);
  const modelGroups = modelConfig?.groups ?? null;
  const [modelNota, setModelNota] = useState<string>('');

  const [revision, refresh] = useState(0);
  const request = useRef(0);
  const cancelLoad = useCallback(() => { request.current += 1; }, []);
  const load = useCallback(async () => {
    const seq = ++request.current;
    setApp(null);
    setTopUsers([]);
    setNames({});

    setLoading(true);
    setError(null);
    setTopError(null);
    try {
      // 1) App rollup: lectura de UN doc, no necesita índice. Si esto
      //    falla es un problema real (rules sin desplegar / permisos).
      try {
        const a = await AiUsageAdminService.getAppMonthly(mes);
        if (seq !== request.current) return;
        setApp(a);
      } catch (err) {
        if (seq !== request.current) return;
        const msg = err instanceof Error ? err.message : '';
        setError(
          /permission|insufficient/i.test(msg)
            ? 'Se requiere acceso de administración para consultar el consumo.'
            : `No se pudo cargar el consumo del aplicativo: ${msg}`,
        );
      }

      try {
        const top = await AiUsageAdminService.getTopUsers(mes, undefined, sortBy);
        if (seq !== request.current) return;
        setTopUsers(top);
        const ids = top.slice(0, TOP_SHOW).map((r) => r.userId);
        const users = ids.length ? await authService.getUsersByIds(ids).catch(() => ({})) : {};
        if (seq !== request.current) return;
        setNames(users);
      } catch {
        if (seq !== request.current) return;
        setTopError('No se pudo cargar el consumo de los usuarios. Vuelve a intentarlo.');
      }
      // 3) Límites de cuota (para % y alertas por usuario). Best-effort:
      //    si falla, simplemente no se muestran los indicadores.
      try {
        const q = await AiUsageAdminService.getQuotaConfig();
        if (seq === request.current) setQuotaCfg(q.config);
      } catch {
        /* sin config → sin indicadores de cuota */
      }
    } finally {
      if (seq === request.current) setLoading(false);
    }
  }, [mes, sortBy]);

  useEffect(() => {
    void load();
    return cancelLoad;
  }, [load, revision, cancelLoad]);

  const usuariosAgg = useMemo(() => totalRows(mes, topUsers), [mes, topUsers]);
  const summary = useMemo(() => totalRows(mes, app ? [app, usuariosAgg] : [usuariosAgg]), [app, usuariosAgg, mes]);

  const hoyMes = currentMonthKey();
  const esMesActual = mes === hoyMes;

  // Métrica de la gráfica: reusa el toggle "Por tokens / Por costo".
  const metric: 'tokens' | 'cost' =
    sortBy === 'estimatedCostUsd' ? 'cost' : 'tokens';

  // Tendencia. Mes: rollups mensuales (1 doc/mes + top usuarios). Semana:
  // los rollups solo existen por mes, así que se leen los eventos crudos
  // (aiUsageEvents) de la ventana y se agregan por semana en el cliente.
  // Best-effort: si algo falla, degrada sin tumbar la gráfica.
  useEffect(() => {
    let cancel = false;
    setTrendLoading(true);
    setTrendAviso(null);
    void (async () => {
      try {
        if (granularity === 'mes') {
          const meses = Array.from({ length: TREND_MESES }, (_, i) =>
            shiftMonthKey(mes, -(TREND_MESES - 1 - i)),
          );
          const pts = await Promise.all(
            meses.map(async (m) => {
              const [appM, usersM] = await Promise.all([
                AiUsageAdminService.getAppMonthly(m),
                AiUsageAdminService.getTopUsers(m),
              ]);
              const uTok = usersM.reduce((s, r) => s + (r.totalTokens || 0), 0);
              const uCost = usersM.reduce(
                (s, r) => s + (r.estimatedCostUsd || 0),
                0,
              );
              return {
                label: m,
                tokens: (appM?.totalTokens || 0) + uTok,
                costUsd: (appM?.estimatedCostUsd || 0) + uCost,
              };
            }),
          );
          if (cancel) return;
          setTrend(pts);
          const setMeses = new Set(meses);
          setMarkerLabels(
            Array.from(
              new Set(
                MODEL_CHANGELOG.filter((c) => setMeses.has(c.mes)).map(
                  (c) => c.mes,
                ),
              ),
            ),
          );
        } else {
          // Semana: ventana de N semanas terminando en el mes seleccionado
          // (o en hoy si es el mes en curso).
          const fin = esMesActual ? new Date() : lastInstantOfMonthUTC(mes);
          const finLunes = startOfWeekMondayUTC(fin);
          const desde = new Date(finLunes);
          desde.setUTCDate(desde.getUTCDate() - 7 * (TREND_SEMANAS - 1));
          const lunes = Array.from({ length: TREND_SEMANAS }, (_, i) => {
            const d = new Date(desde);
            d.setUTCDate(d.getUTCDate() + 7 * i);
            return d;
          });
          const eventos = await AiUsageAdminService.getEventsSince(
            desde,
            fin,
            EVENTS_MAX,
          );
          if (cancel) return;
          const acc = new Map<string, { tokens: number; costUsd: number }>();
          for (const ev of eventos) {
            const k = weekKeyUTC(ev.createdAt);
            const cur = acc.get(k) ?? { tokens: 0, costUsd: 0 };
            cur.tokens += ev.totalTokens || 0;
            cur.costUsd += ev.estimatedCostUsd || 0;
            acc.set(k, cur);
          }
          setTrend(
            lunes.map((d) => {
              const b = acc.get(d.toISOString().slice(0, 10)) ?? {
                tokens: 0,
                costUsd: 0,
              };
              return { label: weekLabelUTC(d), tokens: b.tokens, costUsd: b.costUsd };
            }),
          );
          const lunesKeys = new Set(lunes.map((d) => d.toISOString().slice(0, 10)));
          setMarkerLabels(
            Array.from(
              new Set(
                MODEL_CHANGELOG.map((c) => {
                  const f = new Date(`${c.fecha}T12:00:00Z`);
                  return lunesKeys.has(weekKeyUTC(f)) ? weekLabelUTC(f) : null;
                }).filter((x): x is string => x !== null),
              ),
            ),
          );
          if (eventos.length >= EVENTS_MAX) {
            setTrendAviso(
              'Vista semanal limitada a los eventos más recientes; el total del periodo puede estar incompleto.',
            );
          }
        }
      } catch {
        if (!cancel) {
          setTrend([]);
          setTrendAviso('No se pudo completar la tendencia para este periodo.');
        }
      } finally {
        if (!cancel) setTrendLoading(false);
      }
    })();
    return () => {
      cancel = true;
    };
  }, [granularity, mes, esMesActual, revision]);

  // Configuración compartida y cambios del panel.
  useEffect(() => {
    let cancel = false;
    void (async () => {
      try {
        const res = await AiUsageAdminService.getModelConfig();
        if (cancel) return;
        setModelConfig(res);
        setModelNota(res.nota);
      } catch {
        if (!cancel) { setModelConfig({groups:[],nota:''}); setModelNota('Vuelve a cargar el panel para consultar los modelos.'); }
      }
    })();
    return () => {
      cancel = true;
    };
  }, [revision]);
  const warnPct = quotaCfg?.warnPct ?? 80;

  // % de cuota usada por usuario, según su rol y los límites de config.
  // Aproximación liviana: NO refleja bonus/reset por-usuario (ADM-3) ni
  // tiene sentido en meses pasados (la cuota es mensual).
  const cuotaInfo = (
    uid: string,
    used: number,
  ):
    | { kind: 'unlimited' }
    | { kind: 'pct'; pct: number; blocked: boolean; warn: boolean }
    | null => {
    if (!esMesActual || !quotaCfg) return null;
    const role = names[uid]?.role;
    if (!role) return null;
    if (role === 'admin') return { kind: 'unlimited' };
    const limit =
      role === 'pro' ? quotaCfg.proTokens : role === 'promocional' ? quotaCfg.promocionalTokens : quotaCfg.standardTokens;
    if (!limit || limit <= 0) return null;
    const pct = Math.min(100, Math.round((used / limit) * 100));
    return {
      kind: 'pct',
      pct,
      blocked: used >= limit,
      warn: pct >= warnPct && pct < 100,
    };
  };

  // Exporta el consumo del mes a un archivo descargable: Markdown (informe +
  // "brief" listo para que una IA proponga optimizaciones) o JSON (volcado).
  const handleExport = (formato: 'md' | 'json'): void => {
    setExportOpen(false);
    if (!app && topUsers.length === 0) {
      toast('No hay datos de consumo para exportar este mes', { icon: 'ℹ️' });
      return;
    }
    try {
      const input: ExportConsumoIAInput = {
        mes,
        app,
        usuarios: usuariosAgg,
        groups: modelGroups ?? [],
        topUsers,
        names,
        generadoEn: new Date().toISOString(),
      };
      const archivo =
        formato === 'md'
          ? {
              name: `consumo-ia-${mes}.md`,
              content: buildConsumoIAMarkdown(input),
              mime: 'text/markdown;charset=utf-8;',
            }
          : {
              name: `consumo-ia-${mes}.json`,
              content: buildConsumoIAJson(input),
              mime: 'application/json;charset=utf-8;',
            };
      downloadConsumoIA(archivo.name, archivo.content, archivo.mime);
      toast.success(`Consumo exportado (${formato.toUpperCase()})`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'No se pudo exportar');
    }
  };

  return (
    <div className="space-y-5">
      <QuotaConfigEditor />

      {/* Controles */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center gap-1">
          <button
            onClick={() => setMes((m) => shiftMonthKey(m, -1))}
            className="p-2 rounded-lg hover:bg-accent text-muted-foreground"
            aria-label="Mes anterior"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <span className="text-sm font-bold text-foreground min-w-[80px] text-center">
            {mes}
          </span>
          <button
            onClick={() => setMes((m) => shiftMonthKey(m, 1))}
            disabled={mes >= hoyMes}
            className="p-2 rounded-lg hover:bg-accent text-muted-foreground disabled:opacity-40"
            aria-label="Mes siguiente"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
          <button
            onClick={() => refresh(v => v + 1)}
            className="p-2 rounded-lg hover:bg-accent text-muted-foreground ml-1"
            aria-label="Refrescar"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
        <div className="flex items-center gap-2">
          <SegmentedControl
            size="sm"
            value={sortBy}
            onChange={(v) => setSortBy(v as AiUsageSortBy)}
            options={[
              { value: 'totalTokens', label: 'Por tokens' },
              { value: 'estimatedCostUsd', label: 'Por costo' },
            ]}
          />
          <div className="relative">
            <button
              onClick={() => setExportOpen((v) => !v)}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-border text-sm text-foreground hover:bg-accent"
              disabled={loading || !!error || !!topError}
              aria-haspopup="menu"
              aria-expanded={exportOpen}
              title="Exportar consumo IA para análisis"
            >
              <Download className="h-4 w-4" />
              <span className="hidden sm:inline">Exportar</span>
            </button>
            {exportOpen && (
              <>
                <div
                  className="fixed inset-0 z-10"
                  onClick={() => setExportOpen(false)}
                  aria-hidden="true"
                />
                <div className="absolute right-0 mt-2 w-60 bg-card border border-border rounded-lg shadow-lg z-20 overflow-hidden py-1">
                  <button
                    onClick={() => handleExport('md')}
                    className="w-full flex items-start gap-2 px-3 py-2 text-sm text-foreground hover:bg-accent text-left"
                  >
                    <FileText className="h-4 w-4 text-primary mt-0.5 flex-shrink-0" />
                    <span>
                      Informe Markdown
                      <span className="block text-[11px] text-muted-foreground">
                        Listo para analizar con IA
                      </span>
                    </span>
                  </button>
                  <button
                    onClick={() => handleExport('json')}
                    className="w-full flex items-start gap-2 px-3 py-2 text-sm text-foreground hover:bg-accent text-left"
                  >
                    <FileJson className="h-4 w-4 text-indigo-500 mt-0.5 flex-shrink-0" />
                    <span>
                      Datos JSON
                      <span className="block text-[11px] text-muted-foreground">
                        Volcado estructurado completo
                      </span>
                    </span>
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      </div>


      {!loading && !error && !topError && <AiCostSummary total={summary} />}
      <ConsumoIATrendChart
        data={trend}
        metric={metric}
        markerLabels={markerLabels}
        granularity={granularity}
        onGranularityChange={setGranularity}
        loading={trendLoading}
        aviso={trendAviso}
      />

      <AiModelPanel groups={modelGroups} note={modelConfig?.nota || modelNota} config={modelConfig} onUpdate={setModelConfig} />
      <VendorCostPanel key={mes + revision} mes={mes} />

      {error && (
        <div className="rounded-lg p-3 bg-amber-50 dark:bg-amber-900/20 border border-amber-300 dark:border-amber-700 text-amber-800 dark:text-amber-200 text-sm flex items-start gap-2">
          <AlertCircle className="h-4 w-4 flex-shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {topError && <p role="alert" className="text-sm text-amber-700 dark:text-amber-300">{topError}</p>}
      {loading ? (
        <div className="flex justify-center py-12">
          <Loader2 className="w-8 h-8 animate-spin text-primary" />
        </div>
      ) : (
        <div hidden={!!topError || !!error}>
          {/* App vs Usuarios */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <StatCard
              icon={Bot}
              label="Consumo del aplicativo (autogenerado)"
              rollup={app}
              accent="text-amber-500"
            />
            <StatCard
              icon={Users}
              label={`Consumo de usuarios (${topUsers.length})`}
              rollup={usuariosAgg}
              accent="text-indigo-500"
            />
          </div>

          {/* Desglose */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mt-5 bg-card border border-border rounded-xl p-5">
            <BreakdownList
              titulo="Aplicativo · por feature"
              data={app?.byFeature ?? {}}
            />
            <BreakdownList
              titulo="Usuarios · por feature"
              data={usuariosAgg?.byFeature ?? {}}
            />
            <BreakdownList
              titulo="Aplicativo · por proveedor"
              data={app?.byProvider ?? {}}
            />
            <BreakdownList
              titulo="Usuarios · por proveedor"
              data={usuariosAgg?.byProvider ?? {}}
            />
          </div>

          {/* Top usuarios */}
          <div className="bg-card border border-border rounded-xl mt-5 overflow-hidden">
            <div className="p-4 border-b border-border">
              <h3 className="text-sm font-bold text-foreground flex items-center gap-2">
                <Cpu className="h-4 w-4 text-indigo-500" />
                Top usuarios del mes
              </h3>
            </div>
            {topUsers.length === 0 ? (
              <p className="p-6 text-sm text-muted-foreground text-center">
                Sin consumo de usuarios este mes.
              </p>
            ) : (
              <div className="divide-y divide-border">
                {topUsers.slice(0, TOP_SHOW).map((r, i) => {
                  const u = names[r.userId];
                  const abierto = expandido === r.userId;
                  const used = r.quotaUsed ?? Math.max(0, r.totalTokens - (r.nonQuotaTokens ?? 0));
                  const ci = cuotaInfo(r.userId, used);
                  return (
                    <div key={r.docId}>
                      <button
                        onClick={() =>
                          setExpandido(abierto ? null : r.userId)
                        }
                        className="w-full flex items-center gap-3 p-3 hover:bg-accent/50 transition-colors text-left"
                      >
                        <span className="h-6 w-6 rounded-full bg-muted flex items-center justify-center text-[10px] font-bold text-muted-foreground flex-shrink-0">
                          {i + 1}
                        </span>
                        <div className="flex-1 min-w-0">
                          <p className="text-sm text-foreground truncate flex items-center gap-2">
                            <span className="truncate">
                              {u?.nombre ?? u?.email ?? r.userId}
                            </span>
                            {ci?.kind === 'pct' && ci.blocked && (
                              <span className="flex-shrink-0 text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-red-100 dark:bg-red-900/40 text-red-700 dark:text-red-300">
                                100% · bloqueado
                              </span>
                            )}
                            {ci?.kind === 'pct' && !ci.blocked && ci.warn && (
                              <span className="flex-shrink-0 text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-amber-100 dark:bg-amber-900/40 text-amber-700 dark:text-amber-300">
                                ≥{warnPct}%
                              </span>
                            )}
                            {ci?.kind === 'unlimited' && (
                              <span className="flex-shrink-0 text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-muted text-muted-foreground">
                                ∞ admin
                              </span>
                            )}
                          </p>
                          <p className="text-[11px] text-muted-foreground truncate">
                            {u?.email ?? `uid: ${r.userId.slice(0, 12)}…`}
                          </p>
                          {ci?.kind === 'pct' && (
                            <div className="mt-1 flex items-center gap-2">
                              <div className="flex-1 max-w-[140px] bg-muted rounded-full h-1.5">
                                <div
                                  className={`h-full rounded-full ${
                                    ci.blocked
                                      ? 'bg-red-500'
                                      : ci.warn
                                        ? 'bg-amber-500'
                                        : 'bg-emerald-500'
                                  }`}
                                  style={{ width: `${ci.pct}%` }}
                                />
                              </div>
                              <span className="text-[10px] text-muted-foreground flex-shrink-0">
                                {ci.pct}% cuota
                              </span>
                            </div>
                          )}
                        </div>
                        <div className="text-right flex-shrink-0">
                          <p className="text-sm font-semibold text-foreground">
                            {fmtTok(r.totalTokens)} tok
                          </p>
                          <p className="text-[11px] text-muted-foreground">
                            {fmtAiUsd(r.estimatedCostUsd)} ·{' '}
                            {r.calls} llam.
                          </p>
                        </div>
                      </button>
                      {abierto && (
                        <div className="px-4 pb-4 pt-1 bg-muted/20">
                          <BreakdownList
                            titulo="Por feature"
                            data={r.byFeature ?? {}}
                          />
                          <button
                            onClick={() =>
                              setAjustar({
                                userId: r.userId,
                                nombre:
                                  u?.nombre ?? u?.email ?? r.userId,
                                used,
                              })
                            }
                            className="mt-3 text-xs font-medium text-primary hover:underline"
                          >
                            Ajustar cuota de este usuario →
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {ajustar && (
        <QuotaAdjustModal
          userId={ajustar.userId}
          nombre={ajustar.nombre}
          usedTokens={ajustar.used}
          onClose={() => setAjustar(null)}
          onApplied={() => void load()}
        />
      )}
    </div>
  );
}
