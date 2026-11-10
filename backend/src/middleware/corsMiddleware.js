/**
 * Configures CORS headers for local and production React clients.
 * Exposes DevPulse rate-limit and cache observability headers.
 */
function corsMiddleware(req, res, next) {
  const origin = req.headers.origin || '*';
  res.setHeader('Access-Control-Allow-Origin', origin);
  res.setHeader('Access-Control-Allow-Credentials', 'true');
  res.setHeader(
    'Access-Control-Allow-Headers',
    'Content-Type, Content-Length, Accept-Encoding, Authorization, accept, origin, Cache-Control, X-Requested-With, X-GitHub-Event, X-GitHub-Delivery, X-Hub-Signature-256'
  );
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS, GET, PUT, PATCH, DELETE');
  res.setHeader(
    'Access-Control-Expose-Headers',
    'X-RateLimit-Limit, X-RateLimit-Remaining, X-RateLimit-Reset, X-Cache'
  );

  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }
  return next();
}

module.exports = {
  corsMiddleware,
};

