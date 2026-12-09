const { getConfig, verifySession } = require('../lib/auth');

module.exports = function handler(req, res) {
    if (req.method !== 'GET') {
        res.setHeader('Allow', 'GET');
        return res.status(405).json({ error: 'Method not allowed' });
    }

    res.setHeader('Cache-Control', 'no-store');
    let configured = true;
    try {
        getConfig();
        configured = Boolean(process.env.GITHUB_TOKEN);
    } catch {
        configured = false;
    }
    const session = verifySession(req);
    return res.status(200).json({
        configured,
        authenticated: Boolean(session),
        login: session ? session.login : null
    });
};
