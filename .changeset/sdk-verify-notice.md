---
'@bloque/sdk-core': minor
'@bloque/sdk': minor
---

`verifyNotice(body, headers, secret)` checks a notice sent to your `webhook_url`: the signature over the bytes received, its age, and a stable `id` to tell repeats apart. It throws `BloqueNoticeError` and never accepts an unsigned notice.
