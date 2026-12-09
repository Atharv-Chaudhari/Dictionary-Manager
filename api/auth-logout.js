const { SESSION_COOKIE, cookieOptions, getConfig, isSameOrigin } = require('../lib/auth');

module.exports = function handler(req, res) {
    if (req.method !== 'POST') {
        res.setHeader('Allow', 'POST');
        return res.status(405).json({ error: 'Method not allowed' });
    }
    if (!isSameOrigin(req)) {
        return res.status(403).json({ error: 'Request origin is not allowed' });
    }

    try {
        getConfig();
        res.setHeader('Set-Cookie', `${SESSION_COOKIE}=; ${cookieOptions('/api', 0)}`);
        res.setHeader('Cache-Control', 'no-store');
        return res.status(200).json({ authenticated: false });
    } catch (error) {
        return res.status(500).json({ error: error.message });
    }
};
