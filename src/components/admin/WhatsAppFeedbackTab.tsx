import { useEffect, useState } from 'react';
import { collection, doc, limit, onSnapshot, orderBy, query, updateDoc } from 'firebase/firestore';
import { db } from '@services/firebase';
import toast from 'react-hot-toast';

type Report = { id: string; body: string; status: string; date: string };

export default function WhatsAppFeedbackTab() {
  const [items, setItems] = useState<Report[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const latest = query(collection(db, 'whatsapp_feedback'), orderBy('createdAt', 'desc'), limit(100));
    return onSnapshot(latest, (snapshot) => {
      setItems(snapshot.docs.map((item) => {
        const data = item.data();
        return {
          id: item.id, body: data.body, status: data.status,
          date: data.createdAt?.toDate().toLocaleString('es-PE', { timeZone: 'America/Lima' }) ?? '',
        };
      }));
    }, () => setFailed(true));
  }, []);

  async function changeStatus(id: string, status: string) {
    try {
      await updateDoc(doc(db, 'whatsapp_feedback', id), { status });
    } catch {
      toast.error('No se pudo guardar el estado. Vuelve a intentarlo.');
    }
  }

  return (
    <section className="space-y-4">
      <h2 className="text-lg font-semibold">Sugerencias de WhatsApp</h2>
      <p className="text-sm text-muted-foreground">Los 100 reportes más recientes de Gastos, ordenados por fecha.</p>
      {failed ? <p role="alert">No se pudieron cargar las sugerencias. Comprueba el acceso de administrador.</p> :
        !items ? <p role="status">Cargando sugerencias…</p> :
          !items.length ? <p>Aún no hay sugerencias.</p> :
            <ul className="divide-y divide-border">
              {items.map(({ id, body, date, status }) => {
                const code = id.slice(3, 11).toUpperCase();
                return (
                  <li key={id} className="flex flex-wrap gap-3 py-4 items-start justify-between">
                    <div className="min-w-0 flex-1 basis-56">
                      <p className="text-xs text-muted-foreground">{code} · {date}</p>
                      <p className="mt-1 whitespace-pre-wrap break-words">{body}</p>
                    </div>
                    <select className="border rounded-lg bg-background p-2 text-sm"
                      aria-label={'Estado de la sugerencia ' + code} value={status}
                      onChange={(event) => void changeStatus(id, event.target.value)}>
                      <option value="open">Nueva</option>
                      <option value="reviewing">En revisión</option>
                      <option value="resolved">Resuelta</option>
                    </select>
                  </li>
                );
              })}
            </ul>}
    </section>
  );
}
