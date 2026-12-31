// Ejecutar con el emulador de Firestore y las reglas de este repositorio.
// Reproduce lo que la web escribe en users/{uid} (services/firebase.ts) y lo que debe rechazarse.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { initializeApp, deleteApp } from 'firebase/app';
import {
  collection, connectFirestoreEmulator, deleteDoc, doc, getDoc, getDocs, getFirestore,
  query, serverTimestamp, setDoc, setLogLevel, terminate, Timestamp, updateDoc, where,
} from 'firebase/firestore';

const host = process.env.FIRESTORE_EMULATOR_HOST;
assert.match(host ?? '', /^127\.0\.0\.1:\d+$/, 'Solo se admite el emulador local');
setLogLevel('silent');
const projectId = 'demo-gastos-usuarios';
const apps = [];
const failures = [];
const inDays = (days) => Timestamp.fromMillis(Date.now() + days * 86400000);

async function check(label, request, allowed) {
  const result = await request.then(() => 'permitido', (error) => error.code);
  const ok = result === (allowed ? 'permitido' : 'permission-denied');
  if (!ok) failures.push(label);
  console.log((ok ? 'OK' : 'FALLA') + ' · ' + label + ' → ' + result);
}
const allows = (label, request) => check(label, request, true);
const denies = (label, request) => check(label, request, false);

// Sesión de un usuario. Con `fields`, su documento ya existe y se prepara sin pasar por las reglas.
async function session(fields) {
  const uid = randomUUID();
  if (fields) {
    const api = 'http://' + host + '/v1/projects/' + projectId + '/databases/(default)/documents/users/';
    const response = await fetch(api + uid, {
      method: 'PATCH',
      redirect: 'error',
      headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
      body: JSON.stringify({ fields: Object.fromEntries(Object.entries(fields).map(([key, value]) =>
        [key, value instanceof Timestamp ? { timestampValue: value.toDate().toISOString() } : { stringValue: value }])) }),
    });
    assert.ok(response.ok, 'Error preparando datos de prueba');
  }
  const app = initializeApp({ projectId }, uid);
  apps.push(app);
  const db = getFirestore(app);
  connectFirestoreEmulator(db, '127.0.0.1', Number(host.split(':')[1]), { mockUserToken: { sub: uid } });
  return { db, uid, me: doc(db, 'users', uid) };
}
const profile = (extra) => ({
  email: 'demo@example.test', nombre: 'Demo', role: 'promocional', promoExpiresAt: inDays(15),
  proRequestStatus: 'none', createdAt: serverTimestamp(), updatedAt: serverTimestamp(), ...extra,
});
const promo = (days) => ({ role: 'promocional', promoExpiresAt: inDays(days), proRequestStatus: 'none' });
const updatedAt = serverTimestamp();

try {
  console.log('\nLo que hace la web');
  const fresh = await session();
  await allows('registro con 15 días de promoción', setDoc(fresh.me, profile()));
  await allows('leer el propio perfil', getDoc(fresh.me));
  await allows('cambiar nombre y foto', updateDoc(fresh.me, { nombre: 'Otro', photoURL: 'x', updatedAt }));
  await allows('vincular y desvincular el número anterior',
    updateDoc(fresh.me, { whatsappPhone: null, whatsappLinkedAt: null, updatedAt }));
  await allows('solicitar PRO', updateDoc(fresh.me, { proRequestStatus: 'pending', updatedAt }));
  await allows('editar el perfil con la solicitud pendiente', updateDoc(fresh.me, { nombre: 'Demo', updatedAt }));
  await allows('escribir en una subcolección', setDoc(doc(fresh.me, 'categories/salud'), { nombre: 'Salud' }));
  await allows('escribir en una subcolección anidada',
    setDoc(doc(fresh.me, 'conversations/c1/messages/m1'), { content: 'hola' }));
  await allows('listar una subcolección', getDocs(collection(fresh.me, 'categories')));
  const ended = await session(promo(-1));
  await allows('pasar a standard al vencer la promoción',
    updateDoc(ended.me, { role: 'standard', promoExpiresAt: null, updatedAt }));
  const legacy = await session({ nombre: 'Cuenta antigua sin rol' });
  await allows('cuenta sin rol: editar el perfil', updateDoc(legacy.me, { nombre: 'Demo', updatedAt }));
  await allows('cuenta sin rol: solicitar PRO', updateDoc(legacy.me, { proRequestStatus: 'pending', updatedAt }));

  console.log('\nLo que hace el panel de administración');
  const admin = await session({ role: 'admin' });
  const target = doc(admin.db, 'users', fresh.uid);
  await allows('listar cuentas', getDocs(query(collection(admin.db, 'users'), where('role', 'in', ['pro', 'promocional']))));
  await allows('renovar la promoción', updateDoc(target, { ...promo(15), updatedAt }));
  await allows('rechazar una solicitud', updateDoc(target, { proRequestStatus: 'rejected', updatedAt }));
  await allows('dar PRO', updateDoc(target, { role: 'pro', proRequestStatus: 'approved', promoExpiresAt: null, updatedAt }));
  await allows('quitar PRO', updateDoc(target, { role: 'standard', proRequestStatus: 'none', promoExpiresAt: null, updatedAt }));

  console.log('\nLo que debe rechazarse');
  for (const role of ['pro', 'admin']) {
    const [free, trial, newcomer] = [await session({ role: 'standard' }), await session(promo(3)), await session()];
    await denies('standard se asigna ' + role, updateDoc(free.me, { role }));
    await denies('promocional se asigna ' + role, updateDoc(trial.me, { role }));
    await denies('registrarse como ' + role, setDoc(newcomer.me, profile({ role })));
  }
  const free = await session({ role: 'standard' });
  await denies('standard vuelve a promocional', updateDoc(free.me, { ...promo(15) }));
  await denies('cuenta sin rol se asigna pro', updateDoc(legacy.me, { role: 'pro' }));
  const trial = await session(promo(3));
  await denies('alargar la promoción', updateDoc(trial.me, { promoExpiresAt: inDays(3650) }));
  await denies('reemplazar el perfil con otra fecha', setDoc(trial.me, profile({ promoExpiresAt: inDays(3650) })));
  await denies('aprobarse la solicitud', updateDoc(trial.me, { proRequestStatus: 'approved' }));
  await denies('borrar el perfil para repetir la promoción', deleteDoc(trial.me));
  for (const [label, promoExpiresAt] of [
    ['a diez años', inDays(3650)], ['como texto', '2099-01-01'], ['como número', Date.now() + 1e12],
  ]) {
    const newcomer = await session();
    await denies('registrarse con una promoción ' + label, setDoc(newcomer.me, profile({ promoExpiresAt })));
  }
  await denies('leer el perfil de otra persona', getDoc(doc(free.db, 'users', trial.uid)));
  await denies('escribir en las categorías de otra persona',
    setDoc(doc(free.db, 'users', trial.uid, 'categories/x'), { nombre: 'x' }));
} finally {
  for (const app of apps) {
    await terminate(getFirestore(app));
    await deleteApp(app);
  }
}
assert.deepEqual(failures, []);
