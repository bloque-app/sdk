# Bloque SDK

The official TypeScript/JavaScript SDK for integrating [Bloque](https://www.bloque.app) into your applications.

> **⚠️ Development Notice**
>
> This SDK is currently under active development. Breaking changes may occur between versions.
> We strongly recommend pinning to a specific version in your `package.json` to avoid unexpected issues.

## Platform Support

- **Node.js** 22.x or higher
- **Bun** 1.x or higher
- **Deno** Latest version
- **Web/Browsers** Modern browsers with ES2020+ support
- **React Native** Latest version

## Installation

```bash
bun install @bloque/sdk
```

## Documentation

For complete documentation, examples, and guides, visit:

**[https://docs.bloque.app/sdk](https://docs.bloque.app/sdk)**

The documentation includes:

- Getting started guides
- Account management (Virtual Cards, US Accounts, Polygon, Bancolombia)
- Identity and authentication
- Transfers and transactions
- Error handling
- TypeScript support
- Advanced configuration

## Errors

Every error is a `BloqueError`, with `code`, `message`, `requestId`, the answer received (`response`) and `next`:

| `next` | Means |
|---|---|
| `fix` | It won't work as it was sent. This call did nothing |
| `retry` | Send the same again, with the same key |
| `approve` | The account owner has to approve |
| `look` | Whether it was done is not known. Check before repeating |

In a call that changes something, a timeout, a lost answer, a 5xx or a code the SDK doesn't know is `look`.

`fix` speaks only of the call that failed. If an earlier one with the same key ended in `look`, that one is still open: check it before using a new key.

```typescript
import { BloqueError, type SDK } from '@bloque/sdk';

export async function pay(
  bloque: Awaited<ReturnType<SDK['connect']>>,
  sourceUrn: string,
  destinationUrn: string,
  paymentId: string,
) {
  try {
    return await bloque.accounts.transfer(
      { sourceUrn, destinationUrn, amount: '1000000', asset: 'DUSD/6' },
      { idempotencyKey: paymentId },
    );
  } catch (error) {
    if (error instanceof BloqueError && error.next === 'look') {
      console.error('Check the movements before paying again', error.requestId);
    }
    throw error;
  }
}
```

## Notices

`verifyNotice` checks a notice sent to your `webhook_url`. Give it the body exactly as received (not the parsed object), the request's headers and your webhook secret, or `[newSecret, oldSecret]` while you change it.

It throws `BloqueNoticeError` if there is no signature, if it doesn't match, or if the notice is more than 24 hours old by its own signed time. Some kinds carry no time (card transactions, settlements): `signedAt` is `undefined` and no age is checked. The same notice can arrive more than once, so store `id` and skip the ones you have handled.

```typescript
import { BloqueNoticeError, verifyNotice } from '@bloque/sdk';

const handled = new Set<string>(); // use your database

export async function POST(request: Request): Promise<Response> {
  const notice = await verifyNotice(
    await request.text(),
    request.headers,
    'your-webhook-secret',
  ).catch((error) => {
    // Anything else, such as an empty secret, is a fault on your side.
    if (error instanceof BloqueNoticeError) return undefined;
    throw error;
  });
  if (!notice) return new Response('refused', { status: 401 });

  if (!handled.has(notice.id)) {
    handled.add(notice.id);
    console.log(notice.event, notice.data);
  }
  return new Response('ok');
}
```

## Keys

Give every call that moves money an `idempotencyKey` of yours, and the same one if you send that operation again. A call without it (a transfer, a batch, a pull, an order or a withdrawal) writes one warning per process with `console.warn`; `warnOnMissingKey: false` in the SDK config turns it off. `requireOperationKey(key)` checks a key before you use it: not empty, at most 128 characters.

```typescript
import { requireOperationKey, type SDK } from '@bloque/sdk';

export function payOut(
  bloque: Awaited<ReturnType<SDK['connect']>>,
  rateSig: string,
  sourceAccountUrn: string,
  payoutId: string,
) {
  return bloque.swap.breb.create(
    {
      rateSig,
      amountSrc: '1000000',
      depositInformation: {
        resolutionId: payoutId,
        destinationKey: { keyValue: '+573000000000' },
      },
      args: { sourceAccountUrn },
    },
    { idempotencyKey: requireOperationKey(payoutId) },
  );
}
```

### One key, one order

In the functions that create an order, add `oneOrderPerKey: true` and the key makes one order only, with no end date. It needs your `idempotencyKey`.

```typescript
const { order } = await bloque.swap.polygon.create(params, {
  idempotencyKey: 'payout-88',
  oneOrderPerKey: true,
});

if (order.existing) {
  // The order was already there: nothing new was created.
}
```

| You send the key again with | You get |
|---|---|
| The same order, with the same rate or another one | The first order, with its first price and `existing: true` |
| Another user, asset, medium, amount or destination | An error with code `E_ORDER_KEY_REUSED`. Nothing is created |
| An order that failed | That failed order. To try again, use a new key |

**Before you use a new key after `E_ORDER_KEY_REUSED`:** this error means the key already made an order. If you were repeating one whose answer you lost, that order exists: find it with `bloque.swap.listOrders()` first, or you may pay twice. It happens, for example, if you resolve a BRE-B key again and repeat with the new `resolutionId`.

The source account, metadata and webhook address aren't compared: you get the first order as it was made.

If an error's `next` is `look`, send the same order again with the same key: if it was created, you get that one. The destination has to be exactly the one you sent before. A key belongs to the login that sent it, so after changing an API key the same key counts as new.

## Support

- **Documentation**: [docs.bloque.app/sdk](https://docs.bloque.app/sdk)
- **GitHub Issues**: [github.com/bloque/sdk/issues](https://github.com/bloque/sdk/issues)

## License

[MIT](../../LICENSE) © [Bloque](https://www.bloque.app)
