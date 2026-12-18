/** Hitos de despliegue. El historial editable se consulta en la API. */

export interface CambioModelo {
  /** Mes YYYY-MM (ubica el marcador en la vista mensual de la gráfica). */
  mes: string;
  /** Fecha exacta YYYY-MM-DD (ubica el marcador en la vista semanal). */
  fecha: string;
  titulo: string;
  /** Features afectadas (config global → todos los usuarios de esas features). */
  afecta: string[];
  detalle?: string;
}

/** Bitácora (más reciente primero). Añadir una entrada al cambiar un modelo. */
export const MODEL_CHANGELOG: CambioModelo[] = [
  {
    mes:'2026-12',fecha:'2026-12-16',
    titulo:'Web y WhatsApp · Modelos compartidos y respaldo automático',
    afecta:["receipt_ocr","shared-receipt-scan","whatsapp_legacy_receipt_ocr","voice_expense","category_classify","autocategorize","assistant_chat","chat","metrics_ask","expense_parse_text","shopping_parse","import_suggestions","enhance_description","analyze_expenses","metrics_insights","metrics_roast","voice_transcribe","metrics_image","whatsapp_expense_parse","whatsapp_receipt_ocr","whatsapp_date_parse","whatsapp_category_classify","whatsapp_payment_disambiguation","whatsapp_voice_transcription"],
    detalle:'La web pasa a Sonnet 5.5 para chat, texto y métricas, Haiku 5.5 para comprobantes y categorías, GPT-Transcribe para dictado y GPT Image 2.6 Flare para ilustraciones. Administración permite cambiar el modelo por función y consultar su tarifa y respaldo.',
  },
  {
    mes: '2026-12',
    fecha: '2026-12-16',
    titulo: 'Web · Chat y métricas con Sonnet 4.6',
    afecta: ['assistant_chat', 'metrics_ask', 'metrics_insights', 'metrics_roast', 'expense_parse_text', 'shopping_parse', 'autocategorize', 'import_suggestions'],
    detalle: 'Se sustituyó la referencia retirada de Sonnet 4. El informe ahora calcula los costos por modelo y conserva las estimaciones anteriores.',
  },
  {
    mes: '2026-12',
    fecha: '2026-12-15',
    titulo: 'WhatsApp · Texto, comprobantes y voz',
    afecta: ['whatsapp_expense_parse', 'whatsapp_receipt_ocr', 'whatsapp_date_parse', 'whatsapp_category_classify', 'whatsapp_payment_disambiguation', 'whatsapp_voice_transcription'],
    detalle: 'Sonnet 5.5 interpreta gastos. Haiku 5.5 lee comprobantes y clasifica. GPT-Transcribe transcribe el audio antes de interpretar el texto.',
  },
  {
    mes: '2026-06',
    fecha: '2026-06-20',
    titulo: 'OCR cambiado a Claude Haiku 4.5 (activado en prod)',
    afecta: ['whatsapp_receipt_ocr', 'receipt_ocr', 'shared-receipt-scan'],
    detalle:
      'ANTHROPIC_MODEL_VISION=claude-haiku-4-5 en prod. El OCR de comprobantes pasa de Sonnet 4.6 a Haiku 4.5 (~3× más barato en tokens de entrada/salida). No afecta el parse de texto ni el chat (siguen en Sonnet).',
  },
  {
    mes: '2026-06',
    fecha: '2026-06-19',
    titulo: 'Tier "vision" separado para OCR',
    afecta: ['whatsapp_receipt_ocr', 'receipt_ocr', 'shared-receipt-scan'],
    detalle:
      'El OCR pasa a usar un modelo propio (ANTHROPIC_MODEL_VISION), aislado del parse de texto y del chat, para poder ajustarlo sin afectarlos.',
  },
  {
    mes: '2026-06',
    fecha: '2026-06-19',
    titulo: 'Limpieza de IDs de modelo retirados → claude-sonnet-4-6',
    afecta: ['assistant_chat'],
    detalle:
      'Se reemplazaron IDs obsoletos (claude-sonnet-4-20250514 / claude-sonnet-4) por claude-sonnet-4-6. Sin cambio de comportamiento.',
  },
];

/** Cambios cuyo mes cae dentro de la ventana dada (para marcar la gráfica). */
export function cambiosEnVentana(meses: string[]): CambioModelo[] {
  const set = new Set(meses);
  return MODEL_CHANGELOG.filter((c) => set.has(c.mes));
}
