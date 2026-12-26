// Part 3 of auth-sign-out.test.ts, in its own process so the parts wait at the same time.
process.env.AUTH_SIGN_OUT_PART = '3'
await import('./auth-sign-out.test.ts')

export {}
