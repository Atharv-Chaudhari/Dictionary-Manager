import syncHandler from '../api/sync.js';
import enrichHandler from '../api/enrich.js';
import discoverHandler from '../api/discover.js';

const routes = new Map([
    ['/api/sync', { handler: syncHandler, maxBodyBytes: 100000 }],
    ['/api/enrich', { handler: enrichHandler, maxBodyBytes: 12000 }],
    ['/api/discover', { handler: discoverHandler, maxBodyBytes: 2000 }]
]);

function errorResponse(message, status) {
    return Response.json({ error: message }, {
        status,
        headers: { 'Cache-Control': 'no-store' }
    });
}

async function readBody(request, maxBytes) {
    const declaredLength = Number(request.headers.get('content-length'));
    if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
        return null;
    }

    if (!request.body) return '';

    const reader = request.body.getReader();
    const chunks = [];
    let totalBytes = 0;
    while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        totalBytes += value.byteLength;
        if (totalBytes > maxBytes) {
            await reader.cancel();
            return null;
        }
        chunks.push(value);
    }

    const body = new Uint8Array(totalBytes);
    let offset = 0;
    for (const chunk of chunks) {
        body.set(chunk, offset);
        offset += chunk.byteLength;
    }
    return new TextDecoder().decode(body);
}

async function invokeHandler(handler, request, maxBodyBytes) {
    let body;
    if (request.method !== 'GET' && request.method !== 'HEAD') {
        body = await readBody(request, maxBodyBytes);
        if (body === null) return errorResponse('Request is too large', 413);
    }

    const requestHeaders = Object.fromEntries(request.headers.entries());
    const apiRequest = { method: request.method, headers: requestHeaders, body };
    const responseHeaders = new Headers();
    let status = 200;
    let response;
    const apiResponse = {
        setHeader(name, value) {
            responseHeaders.set(name, String(value));
            return this;
        },
        status(code) {
            status = code;
            return this;
        },
        json(value) {
            if (!responseHeaders.has('Content-Type')) {
                responseHeaders.set('Content-Type', 'application/json; charset=utf-8');
            }
            response = new Response(JSON.stringify(value), { status, headers: responseHeaders });
            return response;
        }
    };

    await handler(apiRequest, apiResponse);
    if (!response) throw new Error('API handler completed without returning a response.');
    return response;
}

export default {
    async fetch(request, env) {
        const route = routes.get(new URL(request.url).pathname);
        if (!route) return env.ASSETS.fetch(request);
        return invokeHandler(route.handler, request, route.maxBodyBytes);
    }
};
