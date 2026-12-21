'use client';
import { useDialog } from '@/lib/use-dialog';
import { Can, useAccess } from '@/components/session-access';
import { sessionFetch } from '@/lib/session-fetch';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Calculator,
  CircleDollarSign,
  LockKeyhole,
  Plus,
  Printer,
} from 'lucide-react';
import { usePagedList } from '@/lib/use-paged-list';
import { loadOptions } from '@/lib/pagination';
import { Pagination } from '@/components/ui/pagination';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { PendingCharges } from '@/features/service-tickets/pending-charges';
import { PAYMENT_LABEL } from '@/features/sales/types';
import { money } from '@/lib/utils';
import { CashReport } from './cash-report';
import { CommissionPayoutList } from './commission-payout';
import { methodTotal, ShiftSummary, useShiftSummary } from './shift-summary';
import { LoadError } from '@/components/ui/states';
type Session = {
  id: string;
  status: string;
  openedAt: string;
  closedAt: string | null;
  openedById: string;
  closedById: string | null;
  openingFloat: string;
  cashSales: string;
  /** Neto de gastos, retiros, devoluciones y entradas: ya está restado de lo esperado. */
  netMovements: string;
  expectedAmount: string;
  countedAmount: string | null;
  difference: string | null;
  currency: string;
  movements: { id: string; type: string; amount: string; concept: string; occurredAt: string }[];
};
async function call<T = Session>(resource: string, body?: Record<string, unknown>) {
  const r = await sessionFetch(
    `/api/cash?resource=${resource}`,
    body
      ? {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        }
      : undefined,
  );
  const p = (await r.json()) as { data?: T; detail?: string; message?: string };
  if (!r.ok) throw new Error(p.detail ?? p.message);
  return p.data ?? null;
}
export function CashDesk() {
  const qc = useQueryClient();
  const { can } = useAccess();
  const [page, setPage] = useState(1);
  const [action, setAction] = useState<'open' | 'movement' | 'close' | null>(null);
  const [report, setReport] = useState<Session | null>(null);
  const current = useQuery({ queryKey: ['cash'], queryFn: () => call('current') });
  const history = usePagedList<Session>(
    'cash-history',
    '/api/cash?resource=history&limit=20&page=' + page,
  );
  const users = useQuery({
    queryKey: ['cash-audit-users'],
    enabled: can('users.read'),
    queryFn: ({ signal }) =>
      loadOptions<{ id: string; firstName: string; lastName: string }>(
        '/api/admin?resource=users',
        signal,
      ),
  });
  const userName = (id: string | null) => {
    if (!id) return '—';
    const user = users.data?.find((item) => item.id === id);
    return user ? `${user.firstName} ${user.lastName}` : 'Usuario no disponible';
  };
  const session = current.data;
  const refresh = async (closed?: Session | null) => {
    setAction(null);
    // Al cerrar se ofrece el corte para imprimir: es el papel que acompaña al efectivo.
    if (closed) setReport(closed);
    await qc.invalidateQueries({ queryKey: ['cash'] });
    await qc.invalidateQueries({ queryKey: ['cash-history'] });
  };
  if (current.isPending) return <p role="status">Cargando caja…</p>;
  if (current.error)
    return <LoadError message="No se pudo consultar la caja." onRetry={() => current.refetch()} />;
  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <p className="text-sm font-medium text-primary">Control diario</p>
          <h1 className="mt-1 font-display text-4xl font-semibold">Caja</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Montos expresados en quetzales guatemaltecos.
          </p>
        </div>
        {session ? (
          <div className="flex gap-2">
            <Can permission="cash.movement">
              <Button variant="outline" onClick={() => setAction('movement')}>
                <Plus size={17} />
                Movimiento
              </Button>
            </Can>
            <Can permission="cash.close">
              <Button onClick={() => setAction('close')}>
                <LockKeyhole size={17} />
                Cerrar caja
              </Button>
            </Can>
          </div>
        ) : (
          <Can permission="cash.open">
            <Button onClick={() => setAction('open')}>
              <CircleDollarSign size={18} />
              Abrir caja
            </Button>
          </Can>
        )}
      </div>
      <Can permission="service-tickets.read">
        <PendingCharges cashOpen={!!session} />
      </Can>
      {session ? (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
            <Metric label="Fondo inicial" value={session.openingFloat} />
            <Metric label="Ventas en efectivo" value={session.cashSales} />
            {/* Visible aparte: si solo se refleja dentro de lo esperado, junto con el fondo,
                parece que el gasto no se descontó. */}
            <Metric
              label="Gastos y retiros"
              value={session.netMovements}
              signed
              hint="Ya restados de lo esperado"
            />
            <Metric
              label="Efectivo esperado"
              value={session.expectedAmount}
              hint="Fondo + ventas − gastos y retiros"
              strong
            />
            <Card className="p-5">
              <p className="text-sm text-muted-foreground">Estado</p>
              <p className="mt-3 flex items-center gap-2 text-xl font-bold text-success">
                <span className="size-2 rounded-full bg-success" />
                Abierta
              </p>
              <p className="mt-2 text-xs text-muted-foreground">
                Desde{' '}
                {new Date(session.openedAt).toLocaleTimeString('es-GT', {
                  hour: '2-digit',
                  minute: '2-digit',
                })}
              </p>
              {can('users.read') && (
                <p className="mt-1 text-xs text-muted-foreground">
                  Abierta por {userName(session.openedById)}
                </p>
              )}
            </Card>
          </div>
          <Can permission="invoices.read">
            <ShiftSummary shift={session} />
          </Can>
          <Card className="overflow-hidden">
            <div className="flex items-center justify-between gap-3 border-b p-5">
              <h2 className="font-display text-xl font-semibold">Movimientos de efectivo</h2>
              <Button variant="ghost" onClick={() => setReport(session)}>
                <Printer size={16} />
                Corte parcial
              </Button>
            </div>
            {session.movements.length ? (
              <div className="divide-y">
                {session.movements.map((m) => (
                  <div key={m.id} className="flex items-center gap-4 p-4">
                    <span
                      className={`grid size-10 place-items-center rounded-xl ${m.type === 'CASH_IN' ? 'bg-success/10 text-success' : 'bg-danger/10 text-danger'}`}
                    >
                      {m.type === 'CASH_IN' ? <ArrowDownLeft /> : <ArrowUpRight />}
                    </span>
                    <div className="flex-1">
                      <p className="font-semibold">
                        {m.concept}
                        {m.type === 'REFUND' && (
                          <span className="ml-2 rounded-full bg-warning/15 px-2 py-0.5 text-xs text-warning">
                            Devolución
                          </span>
                        )}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {new Date(m.occurredAt).toLocaleString('es-GT')}
                      </p>
                    </div>
                    <strong>
                      {m.type === 'CASH_IN' ? '+' : '−'} {money(m.amount)}
                    </strong>
                  </div>
                ))}
              </div>
            ) : (
              <p className="p-10 text-center text-sm text-muted-foreground">
                Aún no hay movimientos manuales.
              </p>
            )}
          </Card>
        </>
      ) : (
        <Card className="grid min-h-80 place-items-center p-8 text-center">
          <div>
            <span className="mx-auto grid size-16 place-items-center rounded-2xl bg-secondary text-primary">
              <Calculator size={28} />
            </span>
            <h2 className="mt-5 font-display text-2xl font-semibold">La caja está cerrada</h2>
            <p className="mt-2 text-sm text-muted-foreground">
              Abre un turno antes de aceptar pagos en efectivo.
            </p>
          </div>
        </Card>
      )}
      {history.error && <p role="alert">No se pudo cargar el historial.</p>}
      <Pagination meta={history.meta} pending={history.isFetching} onPage={setPage} />
      {action && (
        <CashForm
          action={action}
          session={session}
          onClose={() => setAction(null)}
          onSaved={refresh}
        />
      )}
      {report && <CashReport session={report} onClose={() => setReport(null)} />}
      <Card className="overflow-hidden">
        <div className="border-b p-5">
          <h2 className="font-display text-xl font-semibold">Historial de cajas</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Últimos turnos y diferencias de cuadre.
          </p>
        </div>
        {history.data?.length ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[680px] text-left text-sm">
              <thead className="bg-secondary/60 text-muted-foreground">
                <tr>
                  <th className="p-4 font-medium">Apertura</th>
                  <th className="p-4 font-medium">Estado</th>
                  {can('users.read') && <th className="p-4 font-medium">Abierta por</th>}
                  <th className="p-4 text-right font-medium">Esperado</th>
                  <th className="p-4 text-right font-medium">Contado</th>
                  <th className="p-4 text-right font-medium">Diferencia</th>
                  <th className="p-4 font-medium">
                    <span className="sr-only">Corte</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {history.data.map((item) => (
                  <tr key={item.id}>
                    <td className="p-4">{new Date(item.openedAt).toLocaleString('es-GT')}</td>
                    <td className="p-4">{item.status === 'OPEN' ? 'Abierta' : 'Cerrada'}</td>
                    {can('users.read') && <td className="p-4">{userName(item.openedById)}</td>}
                    <td className="p-4 text-right">{money(item.expectedAmount)}</td>
                    <td className="p-4 text-right">
                      {item.countedAmount ? money(item.countedAmount) : '—'}
                    </td>
                    <td
                      className={`p-4 text-right font-semibold ${Number(item.difference) < 0 ? 'text-danger' : Number(item.difference) > 0 ? 'text-warning' : ''}`}
                    >
                      {item.difference ? money(item.difference) : '—'}
                    </td>
                    <td className="p-2 text-right">
                      <Button
                        variant="ghost"
                        aria-label={`Imprimir corte del ${new Date(item.openedAt).toLocaleString('es-GT')}`}
                        onClick={() => setReport(item)}
                      >
                        <Printer size={16} />
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="p-8 text-center text-sm text-muted-foreground">
            Todavía no hay turnos registrados.
          </p>
        )}
      </Card>
    </div>
  );
}
function Metric({
  label,
  value,
  hint,
  signed = false,
  strong = false,
}: {
  label: string;
  value: string;
  hint?: string;
  /** Muestra el signo: «−» lo que salió del cajón, «+» lo que entró. */
  signed?: boolean;
  strong?: boolean;
}) {
  const amount = Number(value);
  return (
    <Card className={strong ? 'border-primary/40 p-5' : 'p-5'}>
      <p className="text-sm text-muted-foreground">{label}</p>
      <p
        className={`mt-3 text-3xl font-bold tabular-nums ${signed && amount < 0 ? 'text-danger' : ''}`}
      >
        {signed && amount !== 0
          ? `${amount < 0 ? '−' : '+'} ${money(Math.abs(amount))}`
          : money(value)}
      </p>
      {hint && <p className="mt-2 text-xs text-muted-foreground">{hint}</p>}
    </Card>
  );
}
function CashForm({
  action,
  session,
  onClose,
  onSaved,
}: {
  action: 'open' | 'movement' | 'close';
  session?: Session | null;
  onClose: () => void;
  onSaved: (closed?: Session | null) => void;
}) {
  const { can } = useAccess();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const shift = useShiftSummary(session, action === 'close' && can('invoices.read'));
  const expected = session?.expectedAmount;
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    try {
      const body =
        action === 'open'
          ? { openingFloat: Number(f.get('amount')), notes: f.get('notes') || undefined }
          : action === 'close'
            ? { countedAmount: Number(f.get('amount')), notes: f.get('notes') || undefined }
            : { type: f.get('type'), amount: Number(f.get('amount')), concept: f.get('concept') };
      const saved = await call(action, body);
      onSaved(action === 'close' ? saved : null);
    } catch (x) {
      setError(x instanceof Error ? x.message : 'No pudimos completar la operación.');
    } finally {
      setBusy(false);
    }
  }
  const dialogRef = useDialog(onClose);
  return (
    <div
      ref={dialogRef}
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      aria-label="Caja"
      className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4"
    >
      <form
        onSubmit={submit}
        className="max-h-[92dvh] w-full max-w-md space-y-4 overflow-y-auto rounded-2xl bg-card p-6"
      >
        <h2 className="font-display text-2xl font-semibold">
          {action === 'open'
            ? 'Abrir caja'
            : action === 'close'
              ? 'Cerrar y cuadrar'
              : 'Registrar movimiento'}
        </h2>
        {action === 'close' && (
          <div className="space-y-2 rounded-xl bg-secondary p-3 text-sm">
            {session && (
              // El desglose de lo esperado: así se ve que los gastos y retiros ya se restaron.
              <dl aria-label="Efectivo esperado" className="space-y-1">
                <div className="flex justify-between gap-3">
                  <dt>Fondo inicial</dt>
                  <dd className="tabular-nums">{money(session.openingFloat)}</dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt>Ventas en efectivo</dt>
                  <dd className="tabular-nums">+ {money(session.cashSales)}</dd>
                </div>
                {Number(session.netMovements) !== 0 && (
                  <div className="flex justify-between gap-3">
                    <dt>Gastos y retiros</dt>
                    <dd className="tabular-nums">
                      {Number(session.netMovements) < 0 ? '−' : '+'}{' '}
                      {money(Math.abs(Number(session.netMovements)))}
                    </dd>
                  </div>
                )}
                <div className="flex justify-between gap-3 border-t border-foreground/20 pt-1 font-semibold">
                  <dt>Efectivo esperado</dt>
                  <dd className="tabular-nums">{money(expected ?? 0)}</dd>
                </div>
              </dl>
            )}
            <p>
              Cuenta <strong>todo</strong> el efectivo del cajón, incluido el fondo inicial, antes
              de continuar.
            </p>
            {shift.data &&
              (['CARD', 'TRANSFER'] as const).map((method) => {
                const row = methodTotal(shift.data, method);
                return (
                  <p key={method} className="flex justify-between gap-3">
                    <span>
                      {PAYMENT_LABEL[method]} del turno
                      <span className="block text-xs text-muted-foreground">
                        {method === 'CARD'
                          ? 'Compárala con el cierre del datáfono'
                          : 'Compáralas con los depósitos del banco'}
                      </span>
                    </span>
                    <strong className="tabular-nums">{money(row?.net ?? 0)}</strong>
                  </p>
                );
              })}
            <CommissionPayoutList commissions={shift.data?.commissions} />
          </div>
        )}
        {action === 'movement' && (
          <select name="type" className="h-11 w-full rounded-xl border bg-background px-3">
            <option value="CASH_IN">Entrada</option>
            <option value="CASH_OUT">Salida</option>
            <option value="EXPENSE">Gasto</option>
            <option value="WITHDRAWAL">Retiro</option>
          </select>
        )}
        <label className="block text-sm font-semibold">
          {action === 'close' ? 'Efectivo contado' : 'Monto'}
          <input
            required
            name="amount"
            type="number"
            // Cero no es un movimiento: la API lo rechazaría.
            min={action === 'close' ? '0' : '0.01'}
            step="0.01"
            inputMode="decimal"
            className="mt-1 h-12 w-full rounded-xl border bg-background px-3"
          />
        </label>
        {action === 'movement' && (
          <label className="block text-sm font-semibold">
            Concepto
            <input
              required
              name="concept"
              className="mt-1 h-11 w-full rounded-xl border bg-background px-3"
            />
          </label>
        )}
        {action !== 'movement' && (
          <label className="block text-sm font-semibold">
            Notas
            <textarea name="notes" className="mt-1 w-full rounded-xl border bg-background p-3" />
          </label>
        )}
        {error && (
          <p role="alert" className="rounded-xl bg-danger/10 p-3 text-sm text-danger">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button disabled={busy}>{busy ? 'Procesando…' : 'Confirmar'}</Button>
        </div>
      </form>
    </div>
  );
}
