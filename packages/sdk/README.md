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
| `fix` | It won't work as it was sent. Nothing was done |
| `retry` | Send the same again, with the same key |
| `approve` | The account owner has to approve |
| `look` | Whether it was done is not known. Check before repeating |

In a call that changes something, a timeout, a lost answer, a 5xx or a code the SDK doesn't know is `look`.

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

## Support

- **Documentation**: [docs.bloque.app/sdk](https://docs.bloque.app/sdk)
- **GitHub Issues**: [github.com/bloque/sdk/issues](https://github.com/bloque/sdk/issues)

## License

[MIT](../../LICENSE) © [Bloque](https://www.bloque.app)
