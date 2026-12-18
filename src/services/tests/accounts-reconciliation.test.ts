import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Account } from '@app-types';
import { AccountsService } from '../accounts';

vi.mock('../firebase', () => ({
  auth: { currentUser: { getIdToken: async () => 'local-demo' } },
}));

afterEach(() => vi.unstubAllGlobals());

describe('Consultas y correcciones de saldo', () => {
  it('consulta páginas con la sesión del titular y un cursor exclusivo', async () => {
    const page = { items: [], nextBefore: null };
    const request = vi.fn().mockResolvedValue({ ok: true, json: async () => page });
    vi.stubGlobal('fetch', request);
    await expect(AccountsService.listReconciliations('cta demo')).resolves.toEqual(page);
    await AccountsService.listReconciliations('cta demo', 10);
    expect(request.mock.calls[0][0]).toMatch(/\/accounts\/cta%20demo\/reconciliations$/);
    expect(request.mock.calls[1][0]).toMatch(/\/reconciliations\?before=10$/);
    expect(request.mock.calls[1][1].headers.Authorization).toBe('Bearer local-demo');
  });

  it('envía solo los importes, la versión vista y el alcance del bolsillo', async () => {
    const request = vi
      .fn()
      .mockResolvedValue({
        ok: false,
        status: 409,
        json: async () => ({ message: 'El saldo cambió' }),
      });
    vi.stubGlobal('fetch', request);
    const account = {
      id: 'test',
      userId: 'demo',
      bankBalance: 125.2,
      cashBalance: 25,
      updatedAt: new Date(0),
    } as Account;
    await expect(AccountsService.reconcile(account, '125.20', '0.00', 'cash')).rejects.toThrow(
      'El saldo cambió',
    );
    expect(request).toHaveBeenCalledTimes(1);
    const [url, options] = request.mock.calls[0];
    expect(url).toMatch(/\/accounts\/test\/reconcile$/);
    expect(options.method).toBe('POST');
    expect(JSON.parse(options.body)).toEqual({
      scope: 'cash',
      bankBalance: '125.20',
      cashBalance: '0.00',
      expectedBankBalance: '125.20',
      expectedCashBalance: '25.00',
      expectedUpdatedAt: new Date(0).toISOString(),
    });
  });
});
