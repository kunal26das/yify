const ENFORCED_CSP = "frame-ancestors 'none'; base-uri 'self'; object-src 'none'";

function sentryReportUri(dsn) {
    const url = new URL(dsn);
    const projectNumber = url.pathname.replace(/^\//, '');
    return `https://${url.host}/api/${projectNumber}/security/?sentry_key=${url.username}`;
}

function reportOnlyPolicy({sentryDsn}) {
    return [
        "default-src 'self'",
        `script-src 'self' 'unsafe-inline' https://www.youtube.com https://www.googletagmanager.com https://apis.google.com https://js.stripe.com`,
        "style-src 'self' 'unsafe-inline'",
        "img-src 'self' data: blob: https:",
        "font-src 'self' data:",
        `connect-src 'self' https://*.ingest.us.sentry.io https://*.google-analytics.com https://*.analytics.google.com https://www.googletagmanager.com https://firebase.googleapis.com https://firebaseinstallations.googleapis.com https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://firestore.googleapis.com https://api.revenuecat.com https://api.stripe.com`,
        `frame-src 'self' https://yify-2da67.firebaseapp.com https://www.youtube-nocookie.com https://www.youtube.com https://accounts.google.com https://js.stripe.com`,
        "worker-src 'self' blob:",
        "frame-ancestors 'none'",
        "base-uri 'self'",
        "object-src 'none'",
        "form-action 'self'",
        `report-uri ${sentryReportUri(sentryDsn)}`,
    ].join('; ');
}

function webHeaders({sentryDsn}) {
    return {
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'strict-origin-when-cross-origin',
        'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
        'Content-Security-Policy': ENFORCED_CSP,
        'Content-Security-Policy-Report-Only': reportOnlyPolicy({sentryDsn}),
    };
}

const HTML_CACHE = 'public, max-age=0, s-maxage=600, stale-while-revalidate=600';

const NOINDEX = 'noindex';

const pageHeaders = [
    {source: '/[...path]', headers: {'Cache-Control': HTML_CACHE}},
    {source: '/title/movie/[id]', headers: {'X-Robots-Tag': NOINDEX}},
    {source: '/title/tv/[id]', headers: {'X-Robots-Tag': NOINDEX}},
    {source: '/title/tv/[id]/season/[season]', headers: {'X-Robots-Tag': NOINDEX}},
    {source: '/shows', headers: {'X-Robots-Tag': NOINDEX}},
    {source: '/anime', headers: {'X-Robots-Tag': NOINDEX}},
];

module.exports = {ENFORCED_CSP, HTML_CACHE, NOINDEX, pageHeaders, reportOnlyPolicy, webHeaders};
