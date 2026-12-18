import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import { AiCostSummary, AiModelPanel } from '../AiModelPanel';
import { reviewUsers, reviewRollup, totalRows, type LegacyReview } from '@utils/aiCostReview';
import { buildConsumoIAJson, buildConsumoIAMarkdown } from '@utils/exportConsumoIA';
import type { ModelGroup, AiUsageRollup } from '@app-types';

import { AiUsageAdminService } from '@services/aiUsageAdmin';
vi.mock('@services/aiUsageAdmin',()=>({ AiUsageAdminService:{updateModel:vi.fn()} }));
const mes = '2026-12';
const groups: ModelGroup[] = [
  {
    key: 'wa_transcribe',
    grupo: 'Notas de voz',
    features: ['whatsapp_voice_transcription'],
    modelo: 'gpt-transcribe',
    channel: 'whatsapp',
    provider: 'openai',
    env: 'OPENAI_MODEL_TRANSCRIBE',
    rates: { minute: 0.0045 },
  },
  {
    key: 'transcribe',
    grupo: 'Dictado',
    features: ['voice_transcribe'],
    modelo: 'gpt-4o-mini-transcribe',
    channel: 'web',
    provider: 'openai',
    env: 'OPENAI_MODEL_TRANSCRIBE',
    rates: { audio: 3, input: 1.25, output: 5 },
  },
];
const legacy: LegacyReview = {
  rows: [
    {
      key: 'demo_' + mes,
      model: 'claude-haiku-4-5',
      feature: 'whatsapp_receipt_ocr',
      provider: 'anthropic',
      inputTokens: 51854,
      outputTokens: 3518,
      tokens: 55372,
      calls: 24,
      costUsd: 0.069444,
      delta: -0.138888,
      approximateCalls: 0,
      unpricedCalls: 0,
    },
  ],
  byEvent: {},
};
const fresh: AiUsageRollup = {
  mes,
  inputTokens: 0,
  outputTokens: 0,
  totalTokens: 0,
  calls: 1,
  estimatedCostUsd: 0.000375,
  byFeature: { whatsapp_voice_transcription: { tokens: 0, calls: 1, costUsd: 0.000375 } },
  byProvider: { openai: { tokens: 0, calls: 1, costUsd: 0.000375 } },
  byModel: { 'gpt-transcribe': { tokens: 0, calls: 1, costUsd: 0.000375 } },
};
describe('Consumo real por modelo y proyección de costos', () => {
  it('alterna las configuraciones y presenta el precio por duración', () => {
    render(<AiModelPanel groups={groups} note="Verificado" />);
    expect(screen.getByText('gpt-transcribe')).toBeInTheDocument();
    expect(screen.getByText(/por minuto/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Web y API' }));
    expect(screen.queryByText('gpt-transcribe')).toBeNull();
    expect(screen.getByText('gpt-4o-mini-transcribe')).toBeInTheDocument();
  });
  it('incluye los eventos sin resumen y conserva la cuota anterior', () => {
    const list = reviewUsers(mes, [], legacy, 'estimatedCostUsd');
    expect(list[0]).toMatchObject({
      userId: 'demo',
      missingCalls: 24,
      quotaUsed: 0,
      calls: 24,
      originalCostUsd: 0.208332,
    });
  });
  it('suma una sola vez el tramo de transición, preservando el original', () => {
    const raw = {
      ...fresh,
      usageV2: fresh,
      calls: 25,
      totalTokens: 55372,
      estimatedCostUsd: 0.208707,
    };
    const result = reviewRollup(raw, 'demo_' + mes, legacy)!;
    expect(result).toMatchObject({
      calls: 25,
      totalTokens: 55372,
      estimatedCostUsd: 0.069819,
      originalCostUsd: 0.208707,
      missingCalls: 0,
    });
    expect(result.byProvider.anthropic.costUsd).toBe(0.069444);
    expect(reviewRollup(result, 'demo_' + mes, legacy)).toEqual(result);
    expect(raw.estimatedCostUsd).toBe(0.208707);
    render(<AiCostSummary total={result} />);
    expect(screen.getByText(/0[.,]069819/)).toBeInTheDocument();
    expect(screen.getByText('claude-haiku-4-5')).toBeInTheDocument();
  });
  it('el ranking y la métrica no recortan los totales a cien usuarios', () => {
    const many = Array.from({ length: 105 }, (_, i) => ({
      ...fresh,
      userId: String(i),
      docId: i + '_' + mes,
      totalTokens: i,
      estimatedCostUsd: 105 - i,
    }));
    for (const sort of ['totalTokens', 'estimatedCostUsd'] as const) {
      const result = reviewUsers(mes, many, { rows: [], byEvent: {} }, sort);
      expect(result[0].userId).toBe(sort === 'totalTokens' ? '104' : '0');
      expect(totalRows(mes, result)).toMatchObject({
        totalTokens: 5460,
        calls: 105,
        estimatedCostUsd: 5565,
      });
    }
  });
  it('exporta el modelo observado y mantiene aparte la configuración actual', () => {
    const rows = reviewUsers(mes, [], legacy, 'totalTokens');
    const data = {
      mes,
      app: null,
      usuarios: totalRows(mes, rows),
      groups,
      topUsers: rows,
      names: {},
      generadoEn: mes,
    };
    const obj = JSON.parse(buildConsumoIAJson(data));
    expect(obj.resumen.total.estimatedCostUsd).toBe(0.069444);
    expect(obj.modelosObservados['claude-haiku-4-5'].calls).toBe(24);
    expect(obj.featureMeta.whatsapp_voice_transcription.modelo).toBe('gpt-transcribe');
    expect(buildConsumoIAMarkdown(data)).toContain('claude-haiku-4-5');
  });
});

it('presenta la tarifa antes de guardar y respeta la versión recibida',async()=>{
 const g={...groups[0],backup:'gpt-4o-mini-transcribe',options:groups.map(row=>({model:row.modelo,rates:row.rates}))};
 const config={version:8,groups:[g],nota:''};
 vi.mocked(AiUsageAdminService.updateModel).mockResolvedValueOnce({...config,version:9});
 const update=vi.fn();
 render(<AiModelPanel groups={[g]} config={config} note="" onUpdate={update}/>);
 fireEvent.click(screen.getByText('Notas de voz'));
 fireEvent.change(screen.getByRole('combobox'),{target:{value:g.backup}});
 expect(AiUsageAdminService.updateModel).not.toHaveBeenCalled();
 expect(screen.getByText(/Nueva tarifa/)).toBeInTheDocument();
 fireEvent.click(screen.getByRole('button',{name:'Guardar cambio'}));
 await waitFor(()=>expect(update).toHaveBeenCalledOnce());
 expect(AiUsageAdminService.updateModel).toHaveBeenCalledWith({key:g.key,model:g.backup,version:8});
});
it('promedia únicamente eventos con tiempo registrado',()=>{
 const row={...fresh,byFeature:{a:{calls:4,tokens:5,costUsd:0.1,timedCalls:2,latencyMs:500,backupCalls:1}}};
 const result=totalRows(mes,[row,row]);
 expect(result.byFeature.a).toMatchObject({timedCalls:4,latencyMs:1000,backupCalls:2});
});
