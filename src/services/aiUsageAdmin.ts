/**
 * Lectura (solo admin) del consumo IA para el Panel de Administración.
 *
 * Las colecciones son top-level y solo el Admin SDK (backend/functions)
 * las escribe; las Firestore rules permiten READ a admin (y al dueño su
 * propio rollup). Requiere `firebase deploy --only firestore` desplegado.
 */

import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  where,
  orderBy,
  limit as fbLimit,
  Timestamp,
} from 'firebase/firestore';
import { db, auth } from './firebase';
import { reviewRollup, reviewUsers, type LegacyReview } from '@utils/aiCostReview';
import type {
  AiUsageRollup,
  AiUsageUserRow,
  AiUsageSortBy,
  AiUsageEventLite,
  ModelConfigResponse,
  QuotaConfig,
  QuotaConfigResponse,
  QuotaSnapshot,
  VendorCost,
} from '@app-types';

const API_BASE_URL =
  import.meta.env.VITE_API_BASE_URL || 'http://localhost:3000/api';

/** fetch autenticado (Firebase ID token) contra el backend admin. */
async function adminFetch<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const token = await auth.currentUser?.getIdToken();
  if (!token) throw new Error('No hay sesión activa');
  const res = await fetch(`${API_BASE_URL}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      ...options.headers,
    },
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    if (res.status === 403) throw new Error('Solo administradores.');
    throw new Error(err.message || 'Error en la petición admin');
  }
  return res.json() as Promise<T>;
}

/** Clave de mes en UTC, idéntica a la que usan backend/functions. */
export function currentMonthKey(d: Date = new Date()): string {
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  return `${d.getUTCFullYear()}-${m}`;
}

/** Navega meses sobre una clave `YYYY-MM` (UTC). */
export function shiftMonthKey(mes: string, delta: number): string {
  const [y, m] = mes.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return currentMonthKey(d);
}

// El historial anterior a la transición se valora una vez por sesión de administración.
let cache: { uid: string; expires: number; data: Promise<LegacyReview> } | undefined;
function legacyReview(mes: string): Promise<LegacyReview> {
  if (mes > '2026-12') return Promise.resolve({ rows: [], byEvent: {} });
  const uid = auth.currentUser?.uid;
  if (!uid) return Promise.reject(new Error('No hay sesión activa'));
  if (!cache || uid !== cache.uid || cache.expires < Date.now()) {
    const data = adminFetch<LegacyReview>('/ai-usage/legacy-review');
    cache = { uid, data, expires: Date.now() + 900_000 };
    void data.catch(() => { if (cache?.data === data) cache = undefined; });
  }
  return cache.data;
}

export const AiUsageAdminService = {
  /** Consumo autogenerado del aplicativo en el mes. */
  async getAppMonthly(mes: string): Promise<AiUsageRollup | null> {
    const [snap, review] = await Promise.all([
      getDoc(doc(db, 'aiUsageAppMonthly', mes)), legacyReview(mes),
    ]);
    return reviewRollup(snap.exists() ? (snap.data() as AiUsageRollup) : null, mes, review);
  },

  /** Rollup de un usuario en el mes. */
  async getUserMonthly(
    userId: string,
    mes: string,
  ): Promise<AiUsageRollup | null> {
    const snap = await getDoc(doc(db, 'aiUsageMonthly', `${userId}_${mes}`));
    return snap.exists() ? (snap.data() as AiUsageRollup) : null;
  },

  /** El orden y el límite se aplican después del recálculo del mes completo. */
  async getTopUsers(
    mes: string,
    max?: number,
    sortBy: AiUsageSortBy = 'totalTokens',
  ): Promise<AiUsageUserRow[]> {
    const q = query(
      collection(db, 'aiUsageMonthly'),
      where('mes', '==', mes),
    );
    const [snap, review] = await Promise.all([getDocs(q), legacyReview(mes)]);
    const users = snap.docs.map((d) => ({
      docId: d.id,
      ...(d.data() as Omit<AiUsageUserRow, 'docId'>),
    }));
    return reviewUsers(mes, users, review, sortBy).slice(0, max);
  },

  /** Límites de cuota IA por rol (efectivos + origen + defaults env). */
  async getQuotaConfig(): Promise<QuotaConfigResponse> {
    return adminFetch<QuotaConfigResponse>('/ai-usage/quota-config');
  },

  /** Guarda el override de límites (admin). Propaga en ≤60s. */
  async updateQuotaConfig(
    cfg: QuotaConfig,
  ): Promise<{ ok: boolean; config: QuotaConfig }> {
    return adminFetch('/ai-usage/quota-config', {
      method: 'PUT',
      body: JSON.stringify(cfg),
    });
  },

  /**
   * Resetea o amplía la cuota de un usuario para el mes en curso (admin).
   * No toca el rollup de tracking. Devuelve el snapshot actualizado.
   */
  async adjustUserQuota(payload: {
    userId: string;
    mode: 'reset' | 'bonus';
    tokens?: number;
    note?: string;
  }): Promise<QuotaSnapshot> {
    return adminFetch<QuotaSnapshot>('/ai-usage/quota-adjust', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  /** Costo REAL facturado por proveedor en el mes (no es saldo). */
  async getVendorCost(mes: string): Promise<VendorCost> {
    return adminFetch<VendorCost>(
      `/ai-usage/vendor-cost?mes=${encodeURIComponent(mes)}`,
    );
  },

  /** Modelos de IA en uso por grupo (data real resuelta desde env del backend). */
  async updateModel(change:{key:string;model:string;version:number}):Promise<ModelConfigResponse>{
    return adminFetch('/ai-usage/models',{method:'PUT',body:JSON.stringify(change)});
  },

  async getModelConfig(): Promise<ModelConfigResponse> {
    return adminFetch<ModelConfigResponse>('/ai-usage/models');
  },

  /**
   * Eventos crudos de consumo IA en un rango de fechas, para agregación
   * semanal/diaria en el cliente (los rollups solo existen por mes).
   * Filtra por `createdAt` (índice single-field automático → sin índice
   * compuesto). `max` acota la lectura; si se alcanza, el caller debería
   * avisar que los datos están truncados. Solo admin (Firestore rules).
   */
  async getEventsSince(
    desde: Date,
    hasta?: Date,
    max = 5000,
  ): Promise<AiUsageEventLite[]> {
    const filtros = [
      where('createdAt', '>=', Timestamp.fromDate(desde)),
      ...(hasta ? [where('createdAt', '<=', Timestamp.fromDate(hasta))] : []),
    ];
    const q = query(
      collection(db, 'aiUsageEvents'),
      ...filtros,
      orderBy('createdAt', 'desc'),
      fbLimit(max),
    );
    const [snap, review] = await Promise.all([getDocs(q), legacyReview(currentMonthKey(desde))]);
    return snap.docs.map((d) => {
      const x = d.data() as {
        createdAt?: Timestamp;
        totalTokens?: number;
        estimatedCostUsd?: number;
      };
      return {
        createdAt: x.createdAt?.toDate() ?? new Date(0),
        totalTokens: x.totalTokens ?? 0,
        estimatedCostUsd: review.byEvent[d.id] ?? x.estimatedCostUsd ?? 0,
      };
    });
  },
};
