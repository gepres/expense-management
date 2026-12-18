import { useState } from 'react';
import { Bot, ChevronDown, Monitor, Smartphone } from 'lucide-react';
import type { AiUsageRollup, ModelGroup, ModelConfigResponse } from '@app-types';
import { fmtAiUsd, rateText, roundUsd } from '@utils/aiCostReview';
import { AiUsageAdminService } from '@services/aiUsageAdmin';
import { MODEL_CHANGELOG } from '@utils/modelConfig';

const count = (n: number) => n.toLocaleString('es-PE');

export function AiModelPanel({ groups, note, config, onUpdate }: {
  groups: ModelGroup[] | null; note: string; config?: ModelConfigResponse | null;
  onUpdate?: (next:ModelConfigResponse)=>void;
}) {
  const [draft,setDraft]=useState<{key:string;model:string;version:number}|null>(null);
  const [saving,setSaving]=useState(false);
  const [notice,setNotice]=useState('');
  const [error,setError]=useState('');
  const save=async()=>{
    if(!draft||saving||!onUpdate)return;
    setSaving(true); setError(''); setNotice('');
    try{
      const next=await AiUsageAdminService.updateModel(draft);
      onUpdate(next);
      setDraft(null);
      setNotice('Modelo actualizado. El cambio se aplicará a la siguiente solicitud.');
    }catch(e){
      setError(e instanceof Error?e.message:'No se pudo guardar. Actualiza el panel.');
    }finally{setSaving(false);}
  };
  const [channel, select] = useState<'whatsapp' | 'web'>('whatsapp');
  const channels = [
    { value: 'whatsapp', label: 'WhatsApp', icon: Smartphone },
    { value: 'web', label: 'Web y API', icon: Monitor },
  ] as const;
  const visible = groups?.filter((g) => g.channel === channel);
  return (
    <section className="rounded-xl border border-border bg-card p-4 sm:p-5">
      <h3 className="mb-4 flex items-center gap-2 text-sm font-bold text-foreground">
        <Bot className="h-4 w-4 text-primary" /> Modelos por feature y cambios recientes
      </h3>
      <div className="grid gap-6 lg:grid-cols-[1.2fr_1fr]">
        <div className="min-w-0">
          <div
            className="mb-3 flex gap-1 rounded-lg bg-muted p-1"
            aria-label="Canal"
            role="group"
          >
            {channels.map(({ value, label, icon: Icon }) => (
              <button
                type="button"
                key={value}
                aria-pressed={channel === value}
                disabled={saving}
                onClick={() => {select(value); setDraft(null); setNotice(''); setError('');}}
                className={
                  'flex flex-1 items-center justify-center gap-1 rounded-md px-2 py-2 text-xs font-semibold ' +
                  (channel === value
                    ? 'bg-card text-foreground shadow-sm'
                    : 'text-muted-foreground hover:text-foreground')
                }
              >
                <Icon className="h-4 w-4" />
                {label}
              </button>
            ))}
          </div>
          {error && <p role="alert" className="mb-2 text-xs text-red-600 dark:text-red-300">{error}</p>}
          {notice && <p role="status" className="mb-2 text-xs text-emerald-700 dark:text-emerald-300">{notice}</p>}
          {!groups ? (
            <p className="text-xs">Cargando modelos…</p>
          ) : !visible?.length ? (
            <p className="text-xs text-amber-700 dark:text-amber-300">
              Configuración sin confirmar para este canal.
            </p>
          ) : (
            <div className="divide-y divide-border">
              {visible.map((g) => (
                <details key={g.key} className="group py-2.5">
                  <summary className="flex cursor-pointer list-none items-center gap-2 text-xs">
                    <div className="flex min-w-0 flex-1 flex-wrap justify-between gap-x-2 gap-y-1">
                      <span className="font-medium">{g.grupo}</span>
                      <code className="break-all text-muted-foreground">{g.modelo}</code>
                      {g.warning && (
                        <span className="w-full text-amber-700 dark:text-amber-300">
                          {g.warning}
                        </span>
                      )}
                    </div>
                    <ChevronDown className="h-3.5 w-3.5 shrink-0 group-open:rotate-180" />
                  </summary>
                  <p className="mt-2 text-xs leading-5">{rateText(g)}</p>
                  <p className="mt-1 break-words text-[11px] text-muted-foreground">
                    {g.features.join(' · ')}
                  </p>
                  {g.options && g.backup && config?.version !== undefined && onUpdate && (
                    <div className="mt-3 rounded-lg bg-muted/50 p-3 text-xs">
                      <label className="block font-medium" htmlFor={'model-'+g.key}>Modelo principal</label>
                      <select id={'model-'+g.key} aria-label={'Modelo para '+g.grupo} disabled={saving}
                        className="my-2 min-h-10 w-full rounded-lg border border-border bg-card px-2"
                        value={draft?.key===g.key?draft.model:g.modelo}
                        onChange={e=>{setError('');setNotice('');setDraft(e.target.value===g.modelo?null:{key:g.key,model:e.target.value,version:config.version!});}}>
                        {g.options.map(o=><option key={o.model} value={o.model}>{o.model}</option>)}
                      </select>
                      <p>Respaldo automático · <span className="break-all">{draft?.key===g.key?g.modelo:g.backup}</span></p>
                      {draft?.key===g.key && (
                        <div className="mt-3 space-y-2">
                          <p className="leading-5">Nueva tarifa · {rateText({...g,modelo:draft.model,rates:g.options.find(o=>o.model===draft.model)!.rates})}</p>
                          <p>El cambio afecta a todos los usuarios de esta función en {channel==='web'?'la web':'WhatsApp'}.</p>
                          <div className="flex flex-wrap gap-2">
                            <button type="button" disabled={saving} onClick={()=>void save()} className="rounded-lg bg-primary px-3 py-2 font-semibold text-primary-foreground">{saving?'Guardando…':'Guardar cambio'}</button>
                            <button type="button" disabled={saving} onClick={()=>{setDraft(null);setError('');}} className="rounded-lg border border-border px-3 py-2">Cancelar</button>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </details>
              ))}
            </div>
          )}
          <p className="mt-2 text-[11px] leading-4 text-muted-foreground">{note}</p>
        </div>
        <div className="min-w-0">
          <h4 className="mb-3 text-xs font-semibold">Cambios de modelo</h4>
          {config?.changes?.map(change=>{
            const group=groups?.find(g=>g.key===change.key);
            return <div key={change.version} className="mb-3 border-l-2 border-primary pl-3 text-xs">
              <p className="font-medium">{group?.channel==='whatsapp'?'WhatsApp':'Web'} · {group?.grupo??change.key}</p>
              <p className="mt-1 break-words">{change.from} → {change.to}</p>
              <time className="text-muted-foreground" dateTime={change.at}>{new Date(change.at).toLocaleString('es-PE',{dateStyle:'short',timeStyle:'short'})} · v{change.version}</time>
            </div>;
          })}
          {MODEL_CHANGELOG.map((c, i) => (
            <details
              key={c.fecha + c.titulo}
              open={i < 2}
              className="mb-3 border-l-2 border-primary/40 pl-3 text-xs"
            >
              <summary className="cursor-pointer font-medium">
                <time className="mr-1 text-muted-foreground">
                  {c.fecha.split('-').reverse().join('/')}
                </time>{' '}
                {c.titulo}
              </summary>
              <p className="mt-1 leading-5 text-muted-foreground">{c.detalle}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}

export function AiCostSummary({ total }: { total: AiUsageRollup }) {
  const original = total.originalCostUsd ?? total.estimatedCostUsd;
  const diff = roundUsd(total.estimatedCostUsd - original);
  return (
    <section className="rounded-xl border border-border bg-card p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-bold">
          Consumo de IA · {total.mes}{' '}
          <span className="text-xs font-normal text-muted-foreground">UTC</span>
        </h3>
        <span className="text-xs text-muted-foreground">{count(total.calls)} llamadas</span>
      </div>
      <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {['Entrada', 'Salida', 'Total de tokens', 'Costo estimado'].map((name, i) => (
          <div key={name}>
            <p className="text-xs text-muted-foreground">{name}</p>
            <p className="break-words text-base font-bold tabular-nums">
              {
                [
                  count(total.inputTokens),
                  count(total.outputTokens),
                  count(total.totalTokens),
                  fmtAiUsd(total.estimatedCostUsd),
                ][i]
              }
            </p>
          </div>
        ))}
      </div>
      {diff !== 0 && (
        <p className="mt-3 text-xs text-muted-foreground">
          Estimación original de las llamadas {fmtAiUsd(original)} · Ajuste de tarifas{' '}
          {diff < 0 ? '−' : '+'}
          {fmtAiUsd(Math.abs(diff))}
        </p>
      )}
      {!!total.missingCalls && (
        <p className="mt-2 text-xs text-muted-foreground">
          Diferencia de llamadas entre eventos y resumen anterior · {total.missingCalls}. Las
          cuotas se conservan.
        </p>
      )}
      {!!total.unpricedCalls && (
        <p role="alert" className="mt-2 text-xs text-amber-700 dark:text-amber-300">
          Tarifa sin confirmar en {total.unpricedCalls} llamadas. El importe puede estar
          incompleto.
        </p>
      )}
      <details className="mt-3 border-t border-border pt-3 text-xs">
        <summary className="cursor-pointer font-medium">
          Modelos utilizados y cálculo del costo
        </summary>
        <div className="mt-2 overflow-x-auto">
          <table className="w-full whitespace-nowrap text-right tabular-nums">
            <thead>
              <tr className="text-muted-foreground">
                <th className="py-1 text-left">Modelo</th>
                <th className="pl-2">Llamadas</th>
                <th className="pl-2">Tokens</th>
                <th className="pl-2">Estimado</th>
              </tr>
            </thead>
            <tbody>
              {Object.entries(total.byModel ?? {})
                .sort((a, b) => b[1].costUsd - a[1].costUsd)
                .map(([id, row]) => (
                  <tr key={id}>
                    <td className="py-1 text-left">{id}</td>
                    <td>{row.calls}</td>
                    <td>{count(row.tokens)}</td>
                    <td>{fmtAiUsd(row.costUsd)}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
        <p className="mt-2 leading-5 text-muted-foreground">
          Se suman la entrada y la salida. Cada parte usa su tarifa por millón de tokens. La
          caché se cuenta una vez. GPT-Transcribe se estima por segundos de audio. La
          interpretación posterior es otra llamada. Las imágenes y el audio usan el desglose
          del proveedor cuando está disponible.
          {!!total.approximateCalls &&
            ' Llamadas con duración o costo por unidad aproximados · ' +
              total.approximateCalls +
              '.'}
        </p>
      </details>
    </section>
  );
}
