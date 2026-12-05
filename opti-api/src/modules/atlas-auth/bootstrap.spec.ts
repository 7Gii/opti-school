import { describe, expect, it } from 'vitest';

import {
  type BootstrapState,
  ensureBootstrapOperator,
  planBootstrap,
} from './bootstrap.service.js';

const none = { total: 0, active: 0 };
const state = (patch: Partial<BootstrapState>): BootstrapState => ({
  realOperators: none,
  bootstrapAccount: null,
  ...patch,
});

describe('planBootstrap', () => {
  it('creates the first operator of an empty installation', () => {
    expect(planBootstrap(state({}))).toBe('CREATE');
  });

  it('does nothing once an operator can sign in', () => {
    expect(planBootstrap(state({ realOperators: { total: 1, active: 1 } }))).toBe('SKIP');
    expect(
      planBootstrap(
        state({
          realOperators: { total: 2, active: 1 },
          bootstrapAccount: { status: 'INVITED', isActive: true },
        }),
      ),
    ).toBe('SKIP');
  });

  it('sends a fresh link while the first operator has not set its password', () => {
    expect(
      planBootstrap(
        state({
          realOperators: { total: 1, active: 0 },
          bootstrapAccount: { status: 'INVITED', isActive: true },
        }),
      ),
    ).toBe('RESEND');
  });

  it('never gives a disabled account back', () => {
    expect(
      planBootstrap(
        state({
          realOperators: { total: 1, active: 0 },
          bootstrapAccount: { status: 'DISABLED', isActive: true },
        }),
      ),
    ).toBe('SKIP');
  });

  it('leaves alone an installation opened by another operator', () => {
    expect(planBootstrap(state({ realOperators: { total: 1, active: 0 } }))).toBe('SKIP');
  });
});

describe('ensureBootstrapOperator', () => {
  it('is off without its variables, and touches nothing', async () => {
    await expect(
      ensureBootstrapOperator({
        ATLAS_BOOTSTRAP_EMAIL: undefined,
        ATLAS_BOOTSTRAP_FIRST_NAME: undefined,
        ATLAS_BOOTSTRAP_LAST_NAME: undefined,
      }),
    ).resolves.toBe('OFF');
  });
});
