import { useRef, useState } from 'react';
import { Banknote, Building2, Check, Scale, Wallet, ArrowRight } from 'lucide-react';
import toast from 'react-hot-toast';
import type { Account } from '@app-types';
import { AccountsService } from '@services/accounts';
import Button, { type LucideIcon } from '@components/common/Button';
import Modal, { ModalButton } from '@components/common/Modal';

import { decimal, money, parseAmount, toCents } from './reconciliationAmounts';

function ReconcileTrigger({
  icon: Icon,
  label,
  accountName,
  grouped,
  onClick,
}: {
  icon: LucideIcon;
  label: string;
  accountName?: string;
  grouped: boolean;
  onClick: () => void;
}) {
  const accessibleName = accountName ? label + ' de ' + accountName : label;
  if (grouped) {
    return (
      <Button
        type="button"
        variant="secondary"
        icon={Icon}
        iconClassName="shrink-0"
        className="min-h-11 !px-2 max-[379px]:flex-col max-[379px]:gap-1 max-[379px]:text-xs focus-visible:!ring-primary"
        aria-label={accessibleName}
        aria-haspopup="dialog"
        onClick={onClick}
      >
        {label}
      </Button>
    );
  }
  return (
    <button
      type="button"
      aria-label={accessibleName}
      aria-haspopup="dialog"
      onClick={onClick}
      className="inline-flex items-center justify-center gap-1.5 rounded-lg px-2 py-2 text-sm font-semibold text-primary hover:bg-primary/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
    >
      <Icon className="h-4 w-4" aria-hidden="true" />
      {label}
    </button>
  );
}

/** El formulario se monta solo al abrirlo. Conserva la versión vista al empezar. */
export default function ReconcileBalance({
  account,
  grouped = false,
}: {
  account: Account;
  grouped?: boolean;
}) {
  const [open, setOpen] = useState(false);
  if (account.status !== 'active') return null;
  return (
    <>
      <ReconcileTrigger
        icon={Scale}
        label="Conciliar saldo"
        accountName={account.name}
        grouped={grouped}
        onClick={() => setOpen(true)}
      />
      {open && (
        <ReconcileDialog key={account.id} account={account} onClose={() => setOpen(false)} />
      )}
    </>
  );
}

/** En el inicio se muestra el efectivo agregado. Cada corrección pertenece a una sola cuenta. */
export function ReconcilePocket({
  accounts,
  grouped = false,
}: {
  accounts: Account[];
  grouped?: boolean;
}) {
  const [selection, setSelection] = useState<string | null>(null);
  const active = accounts.filter((a) => a.status === 'active');
  if (active.length === 0) return null;
  const selected = active.find((a) => a.id === selection);
  const others = selected
    ? active.filter((a) => a.currency === selected.currency && a.id !== selected.id)
    : [];
  const close = () => setSelection(null);
  return (
    <>
      <ReconcileTrigger
        icon={Banknote}
        label="Conciliar bolsillo"
        grouped={grouped}
        onClick={() => setSelection(active.length === 1 ? active[0].id : '')}
      />
      {selection !== null &&
        (selected ? (
          <ReconcileDialog
            key={selected.id}
            account={selected}
            cashOnly
            otherCash={
              others.length > 0
                ? others.reduce((sum, a) => sum + toCents(a.cashBalance), 0)
                : undefined
            }
            onClose={close}
          />
        ) : (
          <Modal isOpen manageFocus title="Conciliar bolsillo" onClose={close}>
            <p className="mb-4 text-sm">
              Elige la cuenta cuyo efectivo quieres corregir. Las demás conservarán su saldo.
            </p>
            <div className="space-y-2">
              {active.map((a) => (
                <button
                  type="button"
                  key={a.id}
                  className="flex w-full flex-wrap items-center justify-between gap-2 rounded-xl border border-border p-3 text-left text-sm hover:bg-muted"
                  onClick={() => setSelection(a.id)}
                >
                  <span className="break-all font-medium">{a.name}</span>
                  <span className="tabular-nums">{money(toCents(a.cashBalance), a.currency)}</span>
                </button>
              ))}
            </div>
          </Modal>
        ))}
    </>
  );
}

function ReconcileDialog({
  account,
  onClose,
  cashOnly = false,
  otherCash,
}: {
  account: Account;
  onClose: () => void;
  cashOnly?: boolean;
  otherCash?: number;
}) {
  const [original] = useState(account);
  const [bank, setBank] = useState(() => decimal(toCents(original.bankBalance)));
  const [cash, setCash] = useState(() => decimal(toCents(original.cashBalance)));
  const [review, setReview] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const lock = useRef(false);
  const beforeBank = toCents(original.bankBalance);
  const beforeCash = toCents(original.cashBalance);
  const newBank = parseAmount(bank);
  const newCash = parseAmount(cash);
  const negativeCash = newCash !== null && newCash < 0 && newCash !== beforeCash;
  const changed = newBank !== beforeBank || newCash !== beforeCash;
  const stale =
    account.updatedAt.getTime() !== original.updatedAt.getTime() ||
    toCents(account.bankBalance) !== beforeBank ||
    toCents(account.cashBalance) !== beforeCash;
  const valid = newBank !== null && newCash !== null && !negativeCash;
  const format = (n: number) => money(n, original.currency);
  const originalTotal = cashOnly ? beforeCash : beforeBank + beforeCash;
  const total = valid ? (cashOnly ? newCash : newBank + newCash) : null;
  const previous = original.reconciliation;
  const rows = [
    {
      pocket: false,
      title: 'En cuenta',
      icon: Building2,
      before: beforeBank,
      after: newBank,
      value: bank,
      set: setBank,
    },
    {
      pocket: true,
      title: 'Efectivo en bolsillo',
      icon: Banknote,
      before: beforeCash,
      after: newCash,
      value: cash,
      set: setCash,
    },
  ].filter((row) => !cashOnly || row.pocket);

  async function confirm() {
    if (!review || !valid || !changed || stale || lock.current) return;
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      if (cashOnly) {
        await AccountsService.reconcile(original, decimal(beforeBank), decimal(newCash), 'cash');
        toast.success('Bolsillo conciliado. El saldo bancario se conserva.');
      } else {
        await AccountsService.reconcile(original, decimal(newBank), decimal(newCash));
        toast.success('Saldo conciliado. Tus movimientos siguen intactos.');
      }
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo conciliar la cuenta.');
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  return (
    <Modal
      isOpen
      manageFocus
      onClose={() => {
        if (!lock.current) onClose();
      }}
      title={
        cashOnly
          ? review
            ? 'Confirmar efectivo'
            : 'Conciliar bolsillo'
          : review
            ? 'Confirmar saldo'
            : 'Conciliar saldo'
      }
      subtitle={original.name + ' · ' + original.currency}
      closeOnBackdrop={!busy}
      closeOnEscape={!busy}
      showCloseButton={!busy}
      footer={
        <div className="flex gap-3">
          <ModalButton
            variant="secondary"
            disabled={busy}
            onClick={() => {
              if (review && !stale) {
                setReview(false);
                setError('');
              } else onClose();
            }}
          >
            {stale ? 'Cerrar' : review ? 'Volver' : 'Cancelar'}
          </ModalButton>
          <ModalButton
            disabled={busy || stale || !valid || !changed}
            onClick={() => (review ? void confirm() : setReview(true))}
          >
            {busy
              ? 'Guardando…'
              : cashOnly
                ? review
                  ? 'Confirmar efectivo'
                  : 'Revisar efectivo'
                : review
                  ? 'Confirmar saldo'
                  : 'Revisar saldo'}
          </ModalButton>
        </div>
      }
    >
      <div className="space-y-4 text-sm text-foreground">
        {review ? (
          <>
            <p>
              {cashOnly ? 'Revisa el efectivo de ' : 'Revisa los importes de '}
              <strong>{original.name}</strong> antes de confirmar.
            </p>
            <table className="w-full table-fixed text-left text-xs sm:text-sm">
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
              <tbody className="divide-y divide-border tabular-nums [overflow-wrap:anywhere]">
                {rows.map((row) => (
                  <tr key={row.title}>
                    <th scope="row" className="py-3 font-medium">
                      {row.title}
                    </th>
                    <td className="text-right text-muted-foreground">{format(row.before)}</td>
                    <td className="text-right font-semibold">{format(row.after ?? row.before)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        ) : (
          <>
            <p className="leading-5">
              {cashOnly
                ? 'Indica cuánto efectivo tienes hoy en el bolsillo de esta cuenta.'
                : 'Escribe cuánto tienes hoy en cada lugar. Si un saldo ya coincide, déjalo como está.'}
            </p>
            {rows.map(({ title, icon: Icon, before, value, set, after, pocket }, i) => {
              const invalid = after === null || (pocket && negativeCash);
              return (
                <div key={title}>
                  <div className="mb-1.5 flex flex-wrap items-center justify-between gap-1">
                    <label
                      className="inline-flex items-center gap-1.5 font-medium"
                      htmlFor={'real-balance-' + i}
                    >
                      <Icon className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                      {title}
                    </label>
                    <span className="text-xs text-muted-foreground">
                      Registrado · {format(before)}
                    </span>
                  </div>
                  <div
                    className={
                      'flex items-center gap-2 rounded-xl border bg-background px-3 focus-within:ring-2 focus-within:ring-primary/40 ' +
                      (invalid ? 'border-destructive' : 'border-input')
                    }
                  >
                    <span className="text-xs font-semibold text-muted-foreground">
                      {original.currency}
                    </span>
                    <input
                      id={'real-balance-' + i}
                      value={value}
                      autoComplete="off"
                      onFocus={(e) => e.currentTarget.select()}
                      onChange={(e) => set(e.target.value)}
                      type="text"
                      inputMode="decimal"
                      placeholder="0,00"
                      aria-invalid={invalid}
                      aria-describedby={invalid ? 'balance-error-' + i : undefined}
                      className="min-w-0 flex-1 bg-transparent py-3 text-right text-lg font-semibold tabular-nums outline-none"
                    />
                  </div>
                  {invalid && (
                    <p id={'balance-error-' + i} className="mt-1 text-xs text-destructive">
                      {pocket && negativeCash
                        ? 'El efectivo no puede ser negativo.'
                        : 'Indica un importe con hasta dos decimales. Para dejarlo en cero, escribe 0.'}
                    </p>
                  )}
                </div>
              );
            })}
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <button
                type="button"
                className="rounded-md border border-border px-3 py-2 font-medium hover:bg-muted"
                onClick={() => {
                  if (!cashOnly) setBank('0.00');
                  setCash('0.00');
                }}
              >
                {cashOnly ? 'Dejar bolsillo en cero' : 'Dejar ambos en cero'}
              </button>
              {changed && (
                <button
                  type="button"
                  className="px-1 py-2 font-medium text-primary hover:underline"
                  onClick={() => {
                    setBank(decimal(beforeBank));
                    setCash(decimal(beforeCash));
                  }}
                >
                  Restablecer
                </button>
              )}
            </div>
          </>
        )}
        <div className="rounded-xl bg-muted/60 p-3" aria-live="polite">
          <span className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
            <Wallet className="h-4 w-4" aria-hidden="true" />
            {cashOnly ? 'Efectivo de esta cuenta' : 'Saldo total'}
          </span>
          <div className="mt-1 flex flex-wrap items-center gap-2 tabular-nums">
            <span className="break-all text-muted-foreground">{format(originalTotal)}</span>
            <ArrowRight className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
            <strong className="break-all text-lg">{total === null ? '—' : format(total)}</strong>
          </div>
          {total !== null && changed && (
            <p className="text-xs text-muted-foreground">
              Diferencia · {total > originalTotal ? '+' : ''}
              {format(total - originalTotal)}
            </p>
          )}
        </div>
        {cashOnly && (
          <div className="space-y-1 text-xs text-muted-foreground">
            <p>Saldo bancario sin cambios · {format(beforeBank)}</p>
            {otherCash !== undefined && newCash !== null && !negativeCash && (
              <p>
                Efectivo de todas tus cuentas en {original.currency} ·{' '}
                {format(otherCash + beforeCash)} → {format(otherCash + newCash)}
              </p>
            )}
          </div>
        )}
        <p className="flex items-start gap-2 text-xs leading-5 text-muted-foreground">
          <Check className="mt-0.5 h-4 w-4 shrink-0 text-success" aria-hidden="true" />
          <span>
            Solo se actualiza el saldo en Gastos
            {original.includeInTotal ? ' y tu patrimonio actual' : ''}. No se mueve dinero ni se
            registran ingresos, gastos, retiros o transferencias. Tus estadísticas de movimientos se
            conservan.
          </span>
        </p>
        {!cashOnly && !review && previous && (
          <details className="border-t border-border pt-3 text-xs text-muted-foreground">
            <summary className="cursor-pointer font-medium">
              Última conciliación ·{' '}
              {new Date(previous.at).toLocaleString('es-PE', {
                dateStyle: 'medium',
                timeStyle: 'short',
              })}
            </summary>
            <p className="mt-2">
              En cuenta · {format(toCents(previous.previousBank))} →{' '}
              {format(toCents(previous.bank))}
            </p>
            <p className="mt-1">
              En bolsillo · {format(toCents(previous.previousCash))} →{' '}
              {format(toCents(previous.cash))}
            </p>
          </details>
        )}
        {stale && !busy ? (
          <p role="alert" className="text-sm text-destructive">
            El saldo cambió mientras revisabas la cuenta. Cierra y vuelve a abrir la conciliación
            para ver los importes actuales.
          </p>
        ) : error ? (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        ) : null}
      </div>
    </Modal>
  );
}
