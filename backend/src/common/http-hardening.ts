/** Shared by the EDU POS server and the separate ordo + server. */
export function securityHeaders(req: { path?: string }, res: { setHeader: (name: string, value: string) => void }, next: () => void) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  if (req.path?.startsWith('/api')) {
    res.setHeader('Cache-Control', 'no-store');
  }
  next();
}

export function createRateLimiter(windowMs: number, max: number) {
  const hits = new Map<string, { count: number; resetAt: number }>();
  return (req: { ip?: string; path?: string }, res: { setHeader: (name: string, value: string) => void; status: (code: number) => { json: (body: unknown) => void } }, next: () => void) => {
    const now = Date.now();
    const key = `${req.ip ?? 'unknown'}:${req.path ?? ''}`;
    const current = hits.get(key);
    if (!current || current.resetAt <= now) {
      hits.set(key, { count: 1, resetAt: now + windowMs });
      next();
      return;
    }
    current.count += 1;
    if (current.count > max) {
      res.setHeader('Retry-After', String(Math.max(1, Math.ceil((current.resetAt - now) / 1000))));
      res.status(429).json({ message: 'Слишком много запросов. Попробуйте позже.' });
      return;
    }
    next();
  };
}
