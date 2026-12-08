import { Agent, request } from 'node:https';
import { RutentTransportError } from './errors';
import type { RutentIntakeOptions, RutentTransport } from './types';

/** Node-only: presents the client certificate (mutual TLS). */
export function httpsTransport(
  options: Pick<
    RutentIntakeOptions,
    'baseUrl' | 'cert' | 'key' | 'ca' | 'timeoutMs' | 'servername'
  >,
): RutentTransport {
  const base = new URL(options.baseUrl);
  if (base.protocol !== 'https:') {
    throw new RutentTransportError('any', 'baseUrl must be https');
  }
  // Its own pool: a shared one could hand this client a connection another
  // client (other certificate, other CA) opened. The server is always checked.
  const agent = new Agent({
    keepAlive: true,
    cert: options.cert,
    key: options.key,
    ca: options.ca,
    rejectUnauthorized: true,
    ...(options.servername ? { servername: options.servername } : {}),
  });
  return (path, body) =>
    new Promise((resolve, reject) => {
      const req = request(
        {
          protocol: base.protocol,
          hostname: base.hostname,
          port: base.port || 443,
          path: `${base.pathname.replace(/\/$/, '')}${path}`,
          method: 'POST',
          cert: options.cert,
          key: options.key,
          ca: options.ca,
          rejectUnauthorized: true,
          ...(options.servername ? { servername: options.servername } : {}),
          agent,
          timeout: options.timeoutMs ?? 30_000,
          headers: {
            'content-type': 'application/json',
            'content-length': Buffer.byteLength(body),
          },
        },
        (res) => {
          const chunks: Buffer[] = [];
          res.on('data', (c: Buffer) => chunks.push(c));
          res.on('end', () =>
            resolve({
              status: res.statusCode ?? 0,
              body: Buffer.concat(chunks).toString('utf8'),
            }),
          );
          res.on('error', reject);
        },
      );
      req.on('timeout', () => req.destroy(new Error('timed out')));
      req.on('error', reject);
      req.end(body);
    });
}
