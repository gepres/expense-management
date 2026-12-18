import { useEffect, useState } from 'react';
import { doc, onSnapshot } from 'firebase/firestore';
import { AlertCircle, CheckCircle2 } from 'lucide-react';
import { db } from '@services/firebase';

type Cycle = {
  end: number;
  exitosa: number;
  saldo_insuficiente: number;
  reintento: number;
  pausada: number;
  errores: number;
};

function status(cycle: Cycle, now: number) {
  if (now - cycle.end >= 60 * 60 * 1000) {
    return 'Hace al menos una hora que no finaliza un ciclo. Revisa gastos-programados en Google Cloud Scheduler.';
  }
  if (cycle.errores || cycle.reintento || cycle.pausada) {
    return 'Revisa el último ciclo. Errores ' + cycle.errores + ' · Reintentos ' +
      cycle.reintento + ' · Pausas ' + cycle.pausada;
  }
  return '';
}

export default function ProgramadosStatus({ showDetails }: { showDetails: boolean }) {
  const [cycle, setCycle] = useState<Cycle | null>(null);
  const [now, setNow] = useState(Date.now);
  const [unavailable, setUnavailable] = useState(false);

  useEffect(() => {
    const stop = onSnapshot(doc(db, 'programadosControl', 'ultimoCiclo'), (snapshot) => {
      const data = snapshot.data();
      const end = data?.fin?.toMillis?.();
      const valid = data && Number.isFinite(end);
      setUnavailable(!valid);
      setCycle(valid ? {
        end, exitosa: data.exitosa, saldo_insuficiente: data.saldo_insuficiente,
        reintento: data.reintento, pausada: data.pausada, errores: data.errores,
      } : null);
      setNow(Date.now());
    }, () => { setUnavailable(true); setCycle(null); });
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => { stop(); window.clearInterval(timer); };
  }, []);

  const warning = unavailable ? 'No se pudo verificar el estado del programador.' : cycle && status(cycle, now);
  if (!warning && (!showDetails || !cycle)) return null;
  const Icon = warning ? AlertCircle : CheckCircle2;
  return (
    <section role={warning ? 'alert' : 'status'}
      className={'mb-5 flex items-start gap-3 rounded-xl border p-4 text-sm ' +
        (warning ? 'border-amber-400/60 bg-amber-500/10' : 'border-border bg-card')}>
      <Icon className={'mt-0.5 h-5 w-5 shrink-0 ' + (warning ? 'text-amber-600' : 'text-emerald-600')} aria-hidden />
      <div>
        <h2 className="font-semibold">Gastos y transferencias programadas</h2>
        {warning && <p className="mt-1">{warning}</p>}
        {cycle && <p className="mt-1 text-muted-foreground">
          Último ciclo el {new Date(cycle.end).toLocaleString('es-PE', {
            timeZone: 'America/Lima', dateStyle: 'short', timeStyle: 'short',
          })} (Lima) · Ejecutadas {cycle.exitosa} · Sin saldo {cycle.saldo_insuficiente}
        </p>}
      </div>
    </section>
  );
}
