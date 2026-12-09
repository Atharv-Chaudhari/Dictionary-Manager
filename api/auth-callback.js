const {
    CALLBACK_PATH,
    STATE_COOKIE,
    cookieOptions,
    createSessionCookie,
    getConfig,
    getCookie
} = require('../lib/auth');

module.exports = async function handler(req, res) {
    if (req.method !== 'GET') {
        res.setHeader('Allow', 'GET');
        return res.status(405).send('Method not allowed');
    }

    const clearStateCookie = `${STATE_COOKIE}=; ${cookieOptions(CALLBACK_PATH, 0)}`;

    try {
        const config = getConfig();
        const { code, state } = req.query || {};
        const storedState = getCookie(req, STATE_COOKIE);
        if (typeof code !== 'string' || typeof state !== 'string' || !storedState || state !== storedState) {
            res.setHeader('Set-Cookie', clearStateCookie);
            return res.status(400).send('GitHub sign-in could not be verified. Please try again.');
        }

        const tokenResponse = await fetch('https://github.com/login/oauth/access_token', {
            method: 'POST',
            headers: {
                Accept: 'application/json',
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                client_id: config.clientId,
                client_secret: config.clientSecret,
                code,
                redirect_uri: `${config.appUrl}${CALLBACK_PATH}`
            })
        });
        const tokenData = await tokenResponse.json();
        if (!tokenResponse.ok || !tokenData.access_token) {
            throw new Error('GitHub did not return an OAuth access token');
        }

        const profileResponse = await fetch('https://api.github.com/user', {
            headers: {
                Accept: 'application/vnd.github+json',
                Authorization: `Bearer ${tokenData.access_token}`,
                'X-GitHub-Api-Version': '2022-11-28'
            }
        });
        const profile = await profileResponse.json();
        if (!profileResponse.ok || typeof profile.login !== 'string') {
            throw new Error('Could not verify the GitHub account');
        }
        if (profile.login.toLowerCase() !== config.allowedUser) {
            res.setHeader('Set-Cookie', clearStateCookie);
            return res.status(403).send(`Sign in with the authorized GitHub account: ${config.allowedUser}`);
        }

        res.setHeader('Set-Cookie', [
            clearStateCookie,
            createSessionCookie(profile.login, config.clientSecret)
        ]);
        res.setHeader('Cache-Control', 'no-store');
        return res.redirect(302, `${config.appUrl}/?github=connected`);
    } catch (error) {
        console.error('GitHub OAuth callback failed:', error);
        res.setHeader('Set-Cookie', clearStateCookie);
        return res.status(500).send('GitHub sign-in failed. Check the Vercel function logs and OAuth configuration.');
    }
};
