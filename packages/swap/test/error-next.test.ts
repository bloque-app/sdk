import { describe, expect, it } from 'bun:test';
import { BloqueError } from '@bloque/sdk-core';
import {
  RutentError,
  RutentMalformedRequestError,
  RutentNotToldError,
  RutentRefusedError,
  RutentTransportError,
  RutentUnavailableError,
} from '../src/rutent/errors';

describe('rutent errors', () => {
  it('are BloqueErrors that keep their names', () => {
    const error = new RutentRefusedError('no_route_for_amount');
    expect(error).toBeInstanceOf(RutentError);
    expect(error).toBeInstanceOf(BloqueError);
    expect(error.name).toBe('RutentRefusedError');
    expect(error.code).toBe('no_route_for_amount');
  });

  it('say what to do', () => {
    expect(new RutentMalformedRequestError('open', '{}').next).toBe('fix');
    expect(new RutentUnavailableError('accept').next).toBe('retry');
    expect(new RutentNotToldError('accept', 'conflicting').next).toBe('look');
    expect(new RutentTransportError('accept', 'timed out').next).toBe('look');
    expect(new RutentTransportError('accept', 'HTTP 403', 403).next).toBe(
      'look',
    );
    expect(new RutentTransportError('told', 'timed out').next).toBe('retry');
    expect(new RutentTransportError('told', 'HTTP 403', 403).next).toBe('fix');
  });
});
