const endpoint = 'https://api.mistral.ai/v1/chat/completions';
const origin = 'https://too-many-watts.com';

const response = await fetch(endpoint, {
    method: 'OPTIONS',
    headers: {
        Origin: origin,
        'Access-Control-Request-Method': 'POST',
        'Access-Control-Request-Headers': 'authorization,content-type',
    },
});

const relevant = [
    'access-control-allow-origin',
    'access-control-allow-headers',
    'access-control-allow-methods',
    'access-control-max-age',
];

console.log(JSON.stringify({
    endpoint,
    origin,
    status: response.status,
    ok: response.ok,
    headers: Object.fromEntries(relevant.map(name =>
        [name, response.headers.get(name)])),
}, null, 2));
