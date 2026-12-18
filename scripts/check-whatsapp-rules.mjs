// Ejecutar con el emulador de Firestore y las reglas de este repositorio.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { initializeApp, deleteApp } from 'firebase/app';
import {
  collection, connectFirestoreEmulator, deleteDoc, doc, getDoc, getDocs,
  getFirestore, limit, orderBy, query, setDoc, terminate, updateDoc,
} from 'firebase/firestore';

const host = process.env.FIRESTORE_EMULATOR_HOST;
assert.match(host ?? '', /^127\.0\.0\.1:\d+$/, 'Solo se admite el emulador local');
const projectId = 'demo-gepres-flow';
const id = randomUUID();
const report = 'whatsapp_feedback/' + id;
const action = 'whatsapp_actions/' + id;
const apps = [];
const denied = (request) => assert.rejects(request, { code: 'permission-denied' });

async function seed(path, fields) {
  const api = 'http://' + host + '/v1/projects/' + projectId + '/databases/(default)/documents/';
  const response = await fetch(api + path, {
    method: 'PATCH',
    redirect: 'error',
    headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields }),
  });
  assert.equal(response.ok, true, 'Error preparando datos de prueba en ' + path);
}

async function client(role) {
  const uid = role + '-' + id;
  const app = initializeApp({ projectId }, uid);
  apps.push(app);
  const db = getFirestore(app);
  if (role !== 'anonymous') await seed('users/' + uid, { role: { stringValue: role } });
  connectFirestoreEmulator(db, '127.0.0.1', Number(host.split(':')[1]),
    role === 'anonymous' ? {} : { mockUserToken: { sub: uid } });
  return db;
}

try {
  await seed(report, {
    body: { stringValue: 'Filtrar por tienda' },
    status: { stringValue: 'open' },
    createdAt: { timestampValue: new Date().toISOString() },
  });
  await seed(action, { kind: { stringValue: 'feedback' } });
  for (const role of ['anonymous', 'standard', 'admin']) {
    const db = await client(role);
    const ref = doc(db, report);
    const inbox = query(collection(db, 'whatsapp_feedback'), orderBy('createdAt', 'desc'), limit(100));
    await denied(getDoc(doc(db, action)));
    await denied(setDoc(doc(db, action), { kind: 'expense' }));
    await denied(setDoc(doc(db, report + '-other'), { status: 'open' }));
    await denied(deleteDoc(ref));
    if (role === 'admin') {
      assert.equal((await getDocs(inbox)).docs.some((item) => item.id === id), true);
      await denied(updateDoc(ref, { status: 'reviewing', body: 'otro texto' }));
      await denied(updateDoc(ref, { status: 'invalid' }));
      for (const status of ['reviewing', 'resolved', 'open']) {
        await updateDoc(ref, { status });
        assert.equal((await getDoc(ref)).data().status, status);
      }
    } else {
      await denied(getDoc(ref));
      await denied(getDocs(inbox));
      await denied(updateDoc(ref, { status: 'reviewing' }));
    }
    console.log('OK · ' + role);
  }
} finally {
  for (const app of apps) {
    await terminate(getFirestore(app));
    await deleteApp(app);
  }
}
