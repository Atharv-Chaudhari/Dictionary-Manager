const crypto = require('node:crypto');
const { CALLBACK_PATH, STATE_COOKIE, cookieOptions, getConfig } = require('../lib/auth');

module.exports = function handler(req, res) {
    if (req.method !== 'GET') {
        res.setHeader('Allow', 'GET');
        return res.status(405).send('Method not allowed');
    }

    try {
        const config = getConfig();
        const state = crypto.randomBytes(32).toString('hex');
        const authorizationUrl = new URL('https://github.com/login/oauth/authorize');
        authorizationUrl.searchParams.set('client_id', config.clientId);
        authorizationUrl.searchParams.set('redirect_uri', `${config.appUrl}${CALLBACK_PATH}`);
        authorizationUrl.searchParams.set('scope', 'read:user');
        authorizationUrl.searchParams.set('state', state);

        res.setHeader('Set-Cookie', `${STATE_COOKIE}=${state}; ${cookieOptions(CALLBACK_PATH, 600)}`);
        res.setHeader('Cache-Control', 'no-store');
        return res.redirect(302, authorizationUrl.toString());
    } catch (error) {
        console.error('GitHub OAuth is not configured:', error);
        return res.status(500).send('GitHub sign-in is not configured on this deployment.');
    }
};
