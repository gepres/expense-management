// Solo Firestore Emulator. Ejecutar con las reglas locales de Gastos.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { initializeApp, deleteApp } from 'firebase/app';
import {
  connectFirestoreEmulator,
  deleteDoc,
  doc,
  getDoc,
  getFirestore,
  setDoc,
  updateDoc,
  terminate,
  setLogLevel,
} from 'firebase/firestore';

assert.equal(process.env.FIRESTORE_EMULATOR_HOST, '127.0.0.1:18862');
setLogLevel('silent');
const projectId = 'demo-gastos-reconcile';
const id = randomUUID();
const clients = [];
function client(uid) {
  const app = initializeApp({ projectId }, uid);
  const db = getFirestore(app);
  connectFirestoreEmulator(db, '127.0.0.1', 18862, { mockUserToken: { sub: uid } });
  clients.push({ app, db });
  return doc(db, 'accounts/' + id);
}
const denied = (req) => assert.rejects(req, { code: 'permission-denied' });
try {
  const owner = client('demo-owner');
  const other = client('demo-other');
  const data = { userId: 'demo-owner', name: 'Cuenta local', bankBalance: 150, cashBalance: 10 };
  const reference = { bankOffsetCents: 1000, cashOffsetCents: 0 };
  await denied(setDoc(owner, { ...data, reconciliation: reference }));
  await denied(setDoc(owner, { ...data, type: 'wallet', cardType: 'credit' }));
  await denied(setDoc(owner, { ...data, type: 'card', cardType: 'other' }));
  await setDoc(owner, data);
  await updateDoc(owner, { type: 'bank', cardType: 'debit' });
  await denied(updateDoc(owner, { creditLimit: 10 }));
  await denied(updateDoc(owner, { type: 'savings' }));
  await denied(updateDoc(owner, { cardType: 'credit', creditLimit: -1 }));
  await updateDoc(owner, { type: 'card', cardType: 'credit', creditLimit: 150 });
  await denied(updateDoc(other, { cardType: 'credit' }));
  console.log('OK · modalidad válida únicamente en Banco y Tarjeta y sin límite para débito.');
  await denied(updateDoc(owner, { reconciliation: reference }));
  const entry = doc(owner, 'reconciliations', '1');
  await denied(setDoc(entry, { sequence: 1, bank: 1 }));
  await denied(getDoc(entry));
  await denied(deleteDoc(entry));
  await denied(getDoc(doc(other, 'reconciliations', '1')));
  await updateDoc(owner, { name: 'Nuevo nombre' });
  assert.equal((await getDoc(owner)).data().name, 'Nuevo nombre');
  await denied(getDoc(other));
  await denied(updateDoc(other, { reconciliation: reference }));
  console.log('OK · las reglas protegen la referencia sin impedir la edición normal de la cuenta.');
} finally {
  await Promise.all(
    clients.map(async ({ db, app }) => {
      await terminate(db);
      await deleteApp(app);
    }),
  );
}
