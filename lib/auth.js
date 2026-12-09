const crypto = require('node:crypto');

const SESSION_COOKIE = 'dictionary_session';
const STATE_COOKIE = 'dictionary_oauth_state';
const CALLBACK_PATH = '/api/auth-callback';
const SESSION_TTL_SECONDS = 12 * 60 * 60;

function getConfig() {
    const appUrl = process.env.APP_URL;
    const clientId = process.env.GITHUB_OAUTH_CLIENT_ID;
    const clientSecret = process.env.GITHUB_OAUTH_CLIENT_SECRET;

    if (!appUrl || !clientId || !clientSecret) {
        throw new Error('APP_URL, GITHUB_OAUTH_CLIENT_ID, and GITHUB_OAUTH_CLIENT_SECRET must be configured');
    }

    const parsedAppUrl = new URL(appUrl);
    const isLocalhost = ['localhost', '127.0.0.1'].includes(parsedAppUrl.hostname);
    if ((!isLocalhost && parsedAppUrl.protocol !== 'https:')
        || (isLocalhost && !['http:', 'https:'].includes(parsedAppUrl.protocol))
        || parsedAppUrl.username
        || parsedAppUrl.password
        || parsedAppUrl.pathname !== '/'
        || parsedAppUrl.search
        || parsedAppUrl.hash) {
        throw new Error('APP_URL must be an HTTPS origin, or an HTTP localhost origin for local development');
    }

    return {
        appUrl: parsedAppUrl.origin,
        clientId,
        clientSecret,
        allowedUser: (process.env.GITHUB_ALLOWED_USER || 'Atharv-Chaudhari').toLowerCase()
    };
}

function getCookie(req, name) {
    const cookie = (req.headers.cookie || '').split(';')
        .find((part) => part.trim().startsWith(`${name}=`));
    if (!cookie) return '';
    try {
        return decodeURIComponent(cookie.trim().slice(name.length + 1));
    } catch {
        return '';
    }
}

function cookieOptions(path, maxAge) {
    const isLocalhost = process.env.APP_URL?.startsWith('http://localhost')
        || process.env.APP_URL?.startsWith('http://127.0.0.1');
    return `Path=${path}; Max-Age=${maxAge}; HttpOnly;${isLocalhost ? '' : ' Secure;'} SameSite=Lax`;
}

function createSessionCookie(login, clientSecret) {
    const payload = Buffer.from(JSON.stringify({
        login,
        expiresAt: Date.now() + SESSION_TTL_SECONDS * 1000
    })).toString('base64url');
    const signature = crypto.createHmac('sha256', clientSecret).update(payload).digest('base64url');
    return `${SESSION_COOKIE}=${encodeURIComponent(`${payload}.${signature}`)}; ${cookieOptions('/api', SESSION_TTL_SECONDS)}`;
}

function verifySession(req) {
    let config;
    try {
        config = getConfig();
    } catch {
        return null;
    }

    const cookie = getCookie(req, SESSION_COOKIE);
    const separator = cookie.lastIndexOf('.');
    if (separator <= 0) return null;

    const payload = cookie.slice(0, separator);
    const signature = cookie.slice(separator + 1);
    const expected = crypto.createHmac('sha256', config.clientSecret).update(payload).digest();
    const actual = Buffer.from(signature, 'base64url');
    if (actual.length !== expected.length || !crypto.timingSafeEqual(actual, expected)) return null;

    try {
        const session = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
        if (typeof session.login !== 'string'
            || session.expiresAt <= Date.now()
            || session.login.toLowerCase() !== config.allowedUser) {
            return null;
        }
        return session;
    } catch {
        return null;
    }
}

function isSameOrigin(req) {
    try {
        return req.headers.origin === getConfig().appUrl;
    } catch {
        return false;
    }
}

module.exports = {
    CALLBACK_PATH,
    SESSION_COOKIE,
    STATE_COOKIE,
    cookieOptions,
    createSessionCookie,
    getConfig,
    getCookie,
    isSameOrigin,
    verifySession
};
