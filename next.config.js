const { PHASE_DEVELOPMENT_SERVER, PHASE_PRODUCTION_BUILD } = require('next/constants');

const isDev = process.env.NODE_ENV === 'development';

const ContentSecurityPolicy = isDev
  ? `
    default-src 'self';
    script-src 'self' 'unsafe-eval' 'unsafe-inline' https://js.stripe.com;
    style-src 'self' 'unsafe-inline';
    img-src 'self' data: blob: https:;
    connect-src 'self' https://huggingface.co https://*.hf.co http://localhost:* http://127.0.0.1:* https://steam-express.onrender.com https://api.stripe.com https://m.stripe.network https://r.stripe.com;
    frame-src 'self' https://js.stripe.com https://hooks.stripe.com;
    font-src 'self' data:;
    object-src 'none';
  `
  : `
    default-src 'self';
    script-src 'self' 'wasm-unsafe-eval' https://js.stripe.com;
    style-src 'self' 'unsafe-inline';
    img-src 'self' data: blob: https:;
    connect-src 'self' https://huggingface.co https://*.hf.co https://steam-express.onrender.com https://api.stripe.com https://m.stripe.network https://r.stripe.com;
    frame-src 'self' https://js.stripe.com https://hooks.stripe.com;
    font-src 'self' data:;
    object-src 'none';
  `;

const securityHeaders = [
  {
    key: 'Content-Security-Policy',
    value: ContentSecurityPolicy.replace(/\s{2,}/g, ' ').trim(),
  },
  {
    key: 'Strict-Transport-Security',
    value: 'max-age=63072000; includeSubDomains; preload',
  },
  {
    key: 'X-Frame-Options',
    value: 'DENY',
  },
  {
    key: 'X-Content-Type-Options',
    value: 'nosniff',
  },
  {
    key: 'Referrer-Policy',
    value: 'no-referrer',
  },
  {
    key: 'Permissions-Policy',
    value: 'camera=(), microphone=(), geolocation=()',
  },
];

const nextConfig = {
  reactStrictMode: true,
  output: 'standalone',
  async redirects() {
    return [{ source: '/transactions', destination: '/orders', permanent: false }];
  },
  images: {
    remotePatterns: [
      { protocol: 'https', hostname: 'shared.fastly.steamstatic.com', pathname: '/store_item_assets/steam/apps/**' },
      { protocol: 'https', hostname: 'steam-express.onrender.com' },
      { protocol: 'https', hostname: 'upload.wikimedia.org' },
      { protocol: 'http', hostname: 'localhost' },
      { protocol: 'http', hostname: '127.0.0.1' },
    ],
  },
  async headers() {
    return [
      {
        source: '/(.*)',
        headers: securityHeaders,
      },
    ];
  },
};

module.exports = phase => {
  if (phase === PHASE_DEVELOPMENT_SERVER || phase === PHASE_PRODUCTION_BUILD) {
    require('./scripts/prepare-search-runtime')();
  }
  return nextConfig;
};
