# Backend: Programados — Contrato (IMPLEMENTADO ✅)

> **Estado:** implementado en producción (`gastos-backend/src/modules/programados/`).
> Este documento describe el contrato vigente para gastos y transferencias programadas.
> Actualizado el 16 de diciembre de 2026.

Cubre dos sub-módulos:
- **Gastos programados** (`/api/programados/gastos`) — generan un `expense` y debitan la cuenta origen.
- **Transferencias programadas** (`/api/programados/transferencias`) — mueven saldo entre cuentas distintas, en la misma moneda o con conversión PEN ↔ USD.

El frontend está en `src/components/programados/`, hooks `useGastosProgramados` + `useTransferenciasProgramadas`, services `programados.ts` + `transferencias-programadas.ts`. Apuntan a `VITE_API_BASE_URL` (default `http://localhost:3000/api`).

---

## 1. Modelo Firestore

### Colección: `gastosProgramados`

```typescript
interface GastoProgramadoFirestore {
  userId: string;                // dueño (regla Firestore filtra por esto)
  cuentaOrigenId: string;        // FK a accounts/{id}
  monto: number;                 // > 0
  moneda: 'PEN' | 'USD';
  descripcion: string;           // 3-200 chars
  categoria: string;             // CategoriaGasto
  subcategoria?: string;
  metodoPago: string;            // MetodoPago
  tags?: string[];

  // Schedule
  frecuencia: 'diaria' | 'semanal' | 'quincenal' | 'mensual' | 'personalizada' | 'unica';
  diaEjecucion?: number;         // 0-6 si semanal, 1-31 si mensual
  ultimoDiaDelMes?: boolean;     // solo mensual
  intervaloDias?: number;        // solo personalizada, >= 1
  fechaUnica?: Timestamp;        // solo unica
  hora: string;                  // 'HH:mm'
  zonaHoraria: string;           // IANA, ej 'America/Lima'
  fechaInicio: Timestamp;
  fechaFin?: Timestamp;

  // Estado
  activo: boolean;
  proximaEjecucion: Timestamp;   // recalculada al crear/actualizar/ejecutar
  ultimaEjecucion?: Timestamp;
  totalEjecuciones: number;      // contador

  createdAt: Timestamp;
  updatedAt: Timestamp;
}
```

### Colección: `ejecucionesProgramadas` (auditoría)

```typescript
interface EjecucionProgramadaFirestore {
  programadaId: string;          // FK a gastosProgramados/{id}
  userId: string;
  tipo: 'gasto' | 'transferencia';
  fechaProgramada: Timestamp;    // cuando debió correr
  fechaEjecutada: Timestamp;     // cuando el cron lo procesó
  estado: 'exitosa' | 'fallida' | 'saldo_insuficiente' | 'cancelada' | 'pending';
  intentos?: number;
  transferCreadoId?: string;
  gastoCreadoId?: string;        // si exitosa: ref al gasto generado
  errorMensaje?: string;
}
```

### Reglas Firestore

```javascript
match /gastosProgramados/{id} {
  allow read: if request.auth.uid == resource.data.userId;
  // Solo el backend (Admin SDK) puede escribir.
  allow write: if false;
}

match /ejecucionesProgramadas/{id} {
  allow read: if request.auth.uid == resource.data.userId;
  allow write: if false;
}
```

---

## 2. Endpoints REST

Base: `/api/programados/gastos`

| Método | Path | Body | Respuesta |
|---|---|---|---|
| `GET` | `/` | — | `GastoProgramado[]` |
| `POST` | `/` | `CreateGastoProgramadoDto` | `GastoProgramado` (201) |
| `GET` | `/:id` | — | `GastoProgramado` |
| `PATCH` | `/:id` | `UpdateGastoProgramadoDto` | `GastoProgramado` |
| `DELETE` | `/:id` | — | `{ success: true }` (204) |
| `POST` | `/:id/pause` | — | `GastoProgramado` (activo=false) |
| `POST` | `/:id/resume` | — | `GastoProgramado` (activo=true, recalcula próxima) |

### DTOs (alineados con `src/types/programados.ts`)

```typescript
interface CreateGastoProgramadoDto {
  cuentaOrigenId: string;
  monto: number;
  moneda: 'PEN' | 'USD';
  descripcion: string;
  categoria: string;
  subcategoria?: string;
  metodoPago: string;
  tags?: string[];

  frecuencia: 'diaria' | 'semanal' | 'quincenal' | 'mensual' | 'personalizada' | 'unica';
  diaEjecucion?: number;
  ultimoDiaDelMes?: boolean;
  intervaloDias?: number;
  fechaUnica?: string;       // ISO datetime
  hora: string;              // 'HH:mm'
  zonaHoraria: string;
  fechaInicio: string;       // ISO datetime
  fechaFin?: string;         // ISO datetime
}

type UpdateGastoProgramadoDto = Partial<CreateGastoProgramadoDto> & {
  activo?: boolean;
};
```

### Validación (recomendado: `class-validator`)

- `monto >= 0.01` con un máximo de dos decimales
- `descripcion` 3-200 chars
- `cuentaOrigenId` debe existir y pertenecer al `userId`
- `categoria` debe existir en config del usuario
- `hora` regex `/^([01]?\d|2[0-3]):[0-5]\d$/`
- `zonaHoraria`: validar con `Intl.supportedValuesOf('timeZone')`
- Refines condicionales por `frecuencia` (mismas reglas que `gastoProgramadoFormSchema` del frontend)

### Cálculo de `proximaEjecucion`

Usar la lógica de `src/utils/programados.ts` (frontend) **portada a backend con `date-fns-tz`** para respetar `zonaHoraria`. Esto debe correr:
1. Al crear (POST)
2. Al actualizar campos del schedule (PATCH)
3. Al reanudar (POST /resume)
4. Después de cada ejecución exitosa del cron

---

## 3. Cron de ejecución

### Procesamiento de cada ciclo

En producción, Google Cloud Scheduler invoca la API cada 15 minutos. El temporizador de NestJS funciona solo fuera de Vercel si se activa `PROGRAMADOS_CRON_LOCAL=true`, cada 30 minutos. Usar cuentas de prueba en un emulador para el desarrollo.

1. Consultar hasta 200 gastos y 200 transferencias activos con vencimiento igual o anterior al inicio del ciclo. Resolver las cotizaciones necesarias antes de la transacción.
2. Dentro de una transacción de Firestore, comprobar de nuevo la plantilla, la fecha, la versión y el historial `ejecucionesProgramadas/{programadaId}_{fechaISO}`. Omitir plantillas cambiadas, pausadas o ya procesadas. Se pueden recuperar intentos fallidos o bloqueos antiguos de al menos 15 minutos sin movimiento asociado.
3. Validar titular, estado y moneda de las cuentas. Para gastos en efectivo verificar `cashBalance`. Para el resto y para transferencias usar `bankBalance`. Si falta saldo, guardar `saldo_insuficiente`, avanzar al próximo vencimiento o finalizar la programación única y avisar al usuario. Si una cuenta es inválida, pausar y avisar.
4. Confirmar en la misma transacción el movimiento en `expenses` o `transfers`, los saldos calculados en céntimos, el historial y la siguiente fecha. La fecha del movimiento es la programada. Enviar los avisos después de confirmar los cambios.

### Supervisión

Cada ciclo, incluso vacío, guarda los contadores y las horas de inicio y fin en `programadosControl/ultimoCiclo`. En Administración → Diagnóstico se ve el último resultado. El panel de administración avisa ante pausas, reintentos, errores, problemas de lectura o una hora sin terminar un ciclo. Solo se permite la lectura individual del documento a administradores desde el cliente.

### Manejo de zona horaria

- `fechaProgramada` se almacena en UTC (Firestore Timestamp).
- El cálculo de "¿debe correr ahora?" hace: `proximaEjecucion <= ahoraUTC`.
- El cálculo de la próxima fecha **respeta `zonaHoraria` del programado** usando `date-fns-tz`.
  - Ej: programado `{frecuencia: 'mensual', diaEjecucion: 5, hora: '12:00', zonaHoraria: 'America/Lima'}` debe correr el 5 de cada mes a las 12:00 hora Lima, no UTC.

### Edge cases obligatorios

| Caso | Comportamiento |
|---|---|
| Día 31 en febrero | Usar último día del mes (28/29) |
| `fechaInicio` en el futuro | NO ejecutar antes; primer disparo cuando `ahora >= fechaInicio` |
| `fechaFin` alcanzada | Marcar `activo: false` después de la última ejecución |
| Frecuencia `unica` ya ejecutada | Marcar `activo: false`; no volver a programar |
| Interrupción del servicio | Se procesa como máximo un vencimiento por plantilla y ciclo. La próxima fecha respeta el calendario y omite los periodos intermedios ya pasados. |
| Pausa durante ejecución pendiente | Si la plantilla está inactiva cuando se comprueba de nuevo, se omite sin crear un movimiento. |

---

## 4. Historial de ejecuciones

Los dos tipos de programación ofrecen `GET /:id/ejecuciones`. Ver la sección 5.2.

---

## 5. Estado de implementación

- [x] Módulo `programados/` con 2 services, 2 controllers, 1 cron
- [x] `calcularProximaEjecucion` con `date-fns-tz` (zona horaria del usuario)
- [x] Pruebas de calendario en Jest y Vitest
- [x] Temporizador local opcional y disparador externo en producción
- [x] Registro único por programación y fecha en `ejecucionesProgramadas`
- [x] Reglas Firestore para `gastosProgramados`, `transferenciasProgramadas`, `ejecucionesProgramadas`
- [x] 4 índices compuestos en `firestore.indexes.json`
- [x] Verificación de cuentas distintas y monedas en creación, edición y ejecución
- [x] Disparador HTTP con OIDC en Cloud Scheduler y configuración de respaldo en GitHub Actions
- [x] Endpoint auditoría `GET /:id/ejecuciones` (gastos + transferencias)
- [x] Notificaciones in-app de saldo insuficiente / fallos / FX error (colección `notificaciones`)
- [x] Cross-currency en transferencias programadas (tasa fija + flag `usarTasaActual` con Frankfurter API)
- [x] Pruebas de integración con NestJS y Firestore local en `test/programados.emulator.cjs` del backend
- [x] Control del último ciclo en Administración

---

## 5.1. Disparador en producción

Google Cloud Scheduler ejecuta el trabajo `gastos-programados` en `us-central1` cada 15 minutos en la zona `America/Lima`. El trabajo llama a `POST /api/programados/cron/run` en la API de producción de Vercel. Se usa un único disparador para gastos y transferencias.

### Autenticación y respuesta

- El trabajo envía un token OIDC emitido por Google para una cuenta de servicio dedicada, sin claves descargables. El controlador valida la firma, vigencia y audiencia con `google-auth-library`, además del identificador único de la cuenta y la verificación del correo. `PROGRAMADOS_OIDC_AUDIENCE` contiene la URL completa del destino y `PROGRAMADOS_OIDC_SUBJECT` identifica la cuenta.
- La ruta de recuperación manual utiliza `CRON_SECRET`. GitHub Actions conserva el archivo `.github/workflows/cron-programados.yml` desactivado. Solo debe habilitarse después de pausar el trabajo de Google y comprobar que el último ciclo terminó.
- HTTP 200 con `{ ok: true, startedAt, finishedAt, resumen }` si no se registraron errores, reintentos o pausas.
- HTTP 503 con `ok: false` y el resumen si hay errores, reintentos o pausas. Un ciclo puede contener movimientos ya confirmados aunque devuelva 503.
- Los contadores son `exitosa`, `omitida`, `saldo_insuficiente`, `reintento`, `pausada` y `errores`. El trabajo no configura reintentos inmediatos. La API gestiona los intentos de cotización en los siguientes ciclos.

### Recuperación tras una interrupción

Comprobar el último ciclo, los saldos, el historial y los movimientos equivalentes registrados a mano. Si se decide omitir los atrasos, mover las fechas vencidas a la siguiente fecha futura antes de reactivar el flujo y dejar constancia del ajuste. Verificar después que haya una ejecución por horario y que los saldos correspondan al historial.

---

## 5.2. Auditoría — historial de ejecuciones

### Endpoints

```
GET /api/programados/gastos/:id/ejecuciones
GET /api/programados/transferencias/:id/ejecuciones
```

Devuelven hasta 100 ejecuciones del programado, ordenadas por `fechaEjecutada`
descendente. Auth Firebase Bearer. 404 si no existe, 403 si no es del usuario.

Respuesta:
```typescript
Array<{
  id: string;
  programadaId: string;
  userId: string;
  tipo: 'gasto' | 'transferencia';
  fechaProgramada: string;     // ISO
  fechaEjecutada: string;      // ISO
  estado: 'exitosa' | 'fallida' | 'saldo_insuficiente' | 'cancelada' | 'pending';
  gastoCreadoId?: string;
  transferCreadoId?: string;
  errorMensaje?: string;
}>
```

Requiere índice compuesto: `ejecucionesProgramadas (programadaId ASC, userId ASC, fechaEjecutada DESC)`.

---

## 5.3. Notificaciones in-app

Nueva colección `notificaciones`. El cron escribe un doc cuando:
- `saldo_insuficiente`: no había fondos suficientes en la cuenta origen.
- `ejecucion_fallida`: la transacción Firestore falló por otro motivo (incluye errores genéricos del cron).
- `cuenta_destino_eliminada`: solo transferencias; pausa el programado.
- `fx_api_error`: solo transferencias cross-currency con `usarTasaActual: true` cuando Frankfurter no respondió.

### Schema

```typescript
interface NotificacionDocument {
  userId: string;
  tipo: 'saldo_insuficiente' | 'ejecucion_fallida' | 'cuenta_destino_eliminada' | 'fx_api_error';
  programadaId: string;
  programadaTipo: 'gasto' | 'transferencia';
  mensaje: string;                  // texto amigable listo para mostrar
  metadata?: { monto?, moneda?, saldoActual?, ... };
  leida: boolean;
  fechaEjecucionId?: string;        // ref a ejecucionesProgramadas/{id}
  createdAt: Timestamp;
}
```

### Endpoints

```
GET    /api/notificaciones?soloNoLeidas=true   → Notificacion[]
GET    /api/notificaciones/contar-no-leidas    → { count: number }
PATCH  /api/notificaciones/:id/leida           → Notificacion
POST   /api/notificaciones/marcar-todas-leidas → { actualizadas: number }
DELETE /api/notificaciones/:id                 → 204
```

### Reglas Firestore (en `gastos/firestore.rules`)

- Lectura: solo el dueño (`ownsResource()`).
- Update: SOLO el campo `leida` (regla con `affectedKeys().hasOnly(['leida'])`).
- Create: bloqueado al cliente (solo backend via Admin SDK).
- Delete: el dueño puede borrar.

El frontend puede leer con `onSnapshot` directo a Firestore (rápido) y mutar
`leida` o `delete` vía backend o directamente — ambos paths quedan permitidos
por las reglas.

---

## 5.4. Transferencias programadas cross-currency

Hasta esta versión, las transferencias programadas exigían misma moneda en
origen y destino. Ahora soportan **cross-currency** (PEN ↔ USD) con dos modos.

### Campos nuevos en `transferenciasProgramadas`

| Campo | Tipo | Descripción |
|---|---|---|
| `monedaDestino?` | `'PEN' \| 'USD'` | Moneda de la cuenta destino. Si difiere de `moneda` → cross-currency activo. |
| `exchangeRate?` | `number` | Tasa fija definida al crear (default). El cron multiplica `monto × exchangeRate` para acreditar al destino. |
| `usarTasaActual?` | `boolean` | Si `true`, el cron consulta Frankfurter al ejecutar e ignora `exchangeRate`. |

### Validación al crear/editar

- `cuenta_origen.currency === moneda` (sin cambios).
- `cuenta_destino.currency === monedaDestino ?? moneda`.
- Si `monedaDestino !== moneda`:
  - O `exchangeRate > 0`, O `usarTasaActual === true`. Sin uno de los dos → 400.

### Comportamiento del cron

1. Si se usa la tasa actual, consultar [Frankfurter v2](https://frankfurter.dev/) en `/v2/rate/{base}/{destino}`. El servicio valida el par, el valor y la fecha, limita la espera a cinco segundos y conserva la tasa válida en memoria una hora. Cada ciclo comparte una consulta por par.
2. Si falla la cotización, mantener los saldos y la fecha. Guardar los intentos en el mismo registro y avisar al primer fallo. Al tercer fallo, pausar y notificar. Una tasa fija inválida causa una pausa inmediata.
3. Calcular el abono en céntimos con la tasa elegida. Registrar el débito y el abono junto al movimiento, la tasa y las monedas de ambas cuentas. Si el abono se redondea a cero, pausar.

---

## 6. Coordinación frontend ↔ backend

End-to-end funcionando:
1. Usuario crea programación en `/programados` → `POST /api/programados/{gastos|transferencias}` → backend valida + persiste.
2. Google Cloud Scheduler invoca la API cada 15 minutos para procesar los vencimientos disponibles.
3. Frontend ve el documento generado vía `onSnapshot` existente de `useGastos`/`useTransfers` — sin código adicional.
4. Cada ejecución queda registrada en `ejecucionesProgramadas` (auditoría).

## 7. Endpoints completos

### Gastos programados (`/api/programados/gastos`)

| Método | Path | Body | Respuesta |
|---|---|---|---|
| `GET` | `/` | — | `GastoProgramado[]` |
| `POST` | `/` | `CreateGastoProgramadoDto` | `GastoProgramado` (201) |
| `GET` | `/:id` | — | `GastoProgramado` |
| `PATCH` | `/:id` | `UpdateGastoProgramadoDto` | `GastoProgramado` |
| `DELETE` | `/:id` | — | (204) |
| `POST` | `/:id/pause` | — | `GastoProgramado` (`activo: false`) |
| `POST` | `/:id/resume` | — | `GastoProgramado` (`activo: true`, recalcula próxima) |

### Transferencias programadas (`/api/programados/transferencias`)

Mismos endpoints pero con `cuentaDestinoId` en el DTO y sin `categoria`/`subcategoria`/`metodoPago`. Validación adicional:
- `cuentaOrigenId !== cuentaDestinoId`
- La cuenta de origen debe coincidir con `moneda` y la de destino con `monedaDestino ?? moneda`. Ver las secciones 5.2 y 5.4 para el historial y la conversión.
