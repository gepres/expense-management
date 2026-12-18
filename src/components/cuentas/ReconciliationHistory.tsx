import { useEffect, useState } from 'react';
import { ArrowRight, ChevronDown, History } from 'lucide-react';
import type { Account, ReconciliationEntry } from '@app-types';
import { AccountsService } from '@services/accounts';
import Button from '@components/common/Button';
import Modal, { ModalButton } from '@components/common/Modal';
import { money, toCents } from './reconciliationAmounts';

export default function ReconciliationHistory({ account }: { account: Account }) {
  const [open, setOpen] = useState(false);
  const count = account.reconciliation?.sequence ?? (account.reconciliation ? 1 : 0);
  return (
    <>
      <Button
        type="button"
        variant="secondary"
        icon={History}
        iconClassName="shrink-0"
        aria-haspopup="dialog"
        aria-label={
          count ? `Historial de conciliaciones (${count})` : 'Historial de conciliaciones'
        }
        onClick={() => setOpen(true)}
        className={`col-span-full min-h-11 !px-2 focus-visible:!ring-primary ${
          account.status === 'active' ? 'md:col-span-1' : ''
        }`}
      >
        <span>
          Historial
          <span className={account.status === 'active' ? 'md:hidden' : undefined}>
            {' '}
            de conciliaciones
          </span>
        </span>
        {count > 0 && (
          <span className="min-w-5 rounded-full bg-card px-1.5 py-0.5 text-xs tabular-nums">
            {count}
          </span>
        )}
      </Button>
      {open && (
        <Modal
          isOpen
          manageFocus
          onClose={() => setOpen(false)}
          title="Historial de conciliaciones"
          subtitle={account.name + ' · ' + account.currency}
          footer={
            <div className="flex">
              <ModalButton variant="secondary" onClick={() => setOpen(false)}>
                Cerrar historial
              </ModalButton>
            </div>
          }
        >
          <HistoryList key={account.id + ':' + count} accountId={account.id} />
        </Modal>
      )}
    </>
  );
}

function HistoryList({ accountId }: { accountId: string }) {
  const [request, setRequest] = useState<{ before?: number }>({});
  const [rows, setRows] = useState<ReconciliationEntry[]>([]);
  const [next, setNext] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    AccountsService.listReconciliations(accountId, request.before)
      .then((page) => {
        if (!active) return;
        setRows((prev) => [...prev, ...page.items]);
        setNext(page.nextBefore);
        setLoading(false);
      })
      .catch(() => {
        if (!active) return;
        setFailed(true);
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [accountId, request]);

  function load(before?: number) {
    setFailed(false);
    setLoading(true);
    setRequest({ before });
  }

  return (
    <div className="space-y-4 text-sm text-foreground" aria-busy={loading}>
      <p className="leading-5 text-muted-foreground">
        Cada registro muestra el saldo antes y después de confirmar. Estas correcciones quedan fuera
        de tus movimientos y estadísticas de gastos.
      </p>
      {rows.length > 0 && (
        <ol className="space-y-3">
          {rows.map((entry, i) => (
            <li key={entry.sequence}>
              <HistoryEntry entry={entry} latest={i === 0} />
            </li>
          ))}
        </ol>
      )}
      {loading ? (
        <p role="status">Cargando conciliaciones…</p>
      ) : failed ? (
        <div role="alert" className="text-center">
          <p>No se pudo cargar el historial.</p>
          <button
            type="button"
            className="p-2 font-semibold text-primary underline"
            onClick={() => load(request.before)}
          >
            Reintentar
          </button>
        </div>
      ) : rows.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border p-5 text-center">
          Aún no has conciliado esta cuenta.
        </p>
      ) : (
        next !== null && (
          <button
            type="button"
            className="w-full rounded-xl border border-border px-3 py-3 font-semibold hover:bg-muted"
            onClick={() => load(next)}
          >
            Ver conciliaciones anteriores
          </button>
        )
      )}
    </div>
  );
}

function HistoryEntry({ entry, latest }: { entry: ReconciliationEntry; latest: boolean }) {
  const bank = toCents(entry.bank);
  const cash = toCents(entry.cash);
  const previousBank = toCents(entry.previousBank);
  const previousCash = toCents(entry.previousCash);
  const previous = previousBank + previousCash;
  const current = bank + cash;
  const difference = current - previous;
  const format = (v: number) => money(v, entry.currency);
  const scope =
    bank === previousBank
      ? 'Solo bolsillo'
      : cash === previousCash
        ? 'Solo cuenta'
        : 'Cuenta y bolsillo';
  return (
    <details open={latest} className="group rounded-xl border border-border">
      <summary className="cursor-pointer list-none rounded-xl p-3 hover:bg-muted/40">
        <span className="flex items-center justify-between gap-1 text-xs text-muted-foreground">
          <time dateTime={entry.at}>
            {new Date(entry.at).toLocaleString('es-PE', {
              dateStyle: 'medium',
              timeStyle: 'short',
            })}
          </time>
          <span className="flex items-center gap-1">
            #{entry.sequence}
            <ChevronDown aria-hidden="true" className="h-4 w-4 group-open:rotate-180" />
          </span>
        </span>
        <span className="mt-2 block text-xs font-medium text-primary">{scope}</span>
        <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 tabular-nums [overflow-wrap:anywhere]">
          <span className="text-muted-foreground">
            <span className="sr-only">Total anterior </span>
            {format(previous)}
          </span>
          <ArrowRight aria-hidden="true" className="h-4 w-4 text-muted-foreground" />
          <strong>
            <span className="sr-only">Total nuevo </span>
            {format(current)}
          </strong>
        </span>
      </summary>
      <div className="mx-3 border-t border-border py-3">
        <table className="w-full table-fixed text-left text-xs tabular-nums [overflow-wrap:anywhere]">
          <thead className="text-muted-foreground">
            <tr>
              <th scope="col">Saldo</th>
              <th scope="col" className="text-right">
                Anterior
              </th>
              <th scope="col" className="text-right">
                Nuevo
              </th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <th scope="row" className="pt-2 font-medium">
                En cuenta
              </th>
              <td className="pt-2 text-right">{format(previousBank)}</td>
              <td className="pt-2 text-right">{format(bank)}</td>
            </tr>
            <tr>
              <th scope="row" className="pt-2 font-medium">
                Bolsillo
              </th>
              <td className="pt-2 text-right">{format(previousCash)}</td>
              <td className="pt-2 text-right">{format(cash)}</td>
            </tr>
          </tbody>
        </table>
        <p className="mt-3 rounded-lg bg-muted/60 p-2 text-xs font-medium tabular-nums [overflow-wrap:anywhere]">
          Diferencia total · {difference > 0 ? '+' : ''}
          {format(difference)}
        </p>
      </div>
    </details>
  );
}
