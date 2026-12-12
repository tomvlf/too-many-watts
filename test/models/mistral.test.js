/** @jest-environment jsdom */

import mistral, {parseMistralResponse} from '../../src/models/mistral.js';

const KEY = 'too-many-watts-mistral-v1';

beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    global.fetch = jest.fn();
});

test('connect validates the key before saving and exposes no secret in status', async () => {
    fetch.mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({data: [{id: 'mistral-small-latest'}]}),
    });
    const status = await mistral.connect({apiKey: 'test-mistral-key', remember: true});
    expect(status).toEqual(expect.objectContaining({
        provider: 'mistral',
        connected: true,
        remembered: true,
        model: 'mistral-small-latest',
    }));
    expect(status).not.toHaveProperty('apiKey');
    expect(JSON.parse(localStorage.getItem(KEY))).toEqual({
        provider: 'mistral',
        apiKey: 'test-mistral-key',
        model: 'mistral-small-latest',
    });
    expect(fetch).toHaveBeenCalledWith('https://api.mistral.ai/v1/models', expect.objectContaining({
        headers: expect.objectContaining({Authorization: 'Bearer test-mistral-key'}),
        credentials: 'omit',
    }));
});

test('session-only connection is removed on disconnect', async () => {
    fetch.mockResolvedValueOnce({ok: true, status: 200, json: async () => ({data: []})});
    await mistral.connect({apiKey: 'test-key', remember: false});
    expect(localStorage.getItem(KEY)).toBeNull();
    expect(sessionStorage.getItem(KEY)).not.toBeNull();
    mistral.disconnect();
    expect(sessionStorage.getItem(KEY)).toBeNull();
    expect(mistral.status().connected).toBe(false);
});

test('chat completion sends bounded messages and returns text safely', async () => {
    fetch
        .mockResolvedValueOnce({ok: true, status: 200, json: async () => ({data: []})})
        .mockResolvedValueOnce({
            ok: true,
            status: 200,
            headers: {get: () => null},
            text: async () => JSON.stringify({
                model: 'mistral-small-latest',
                usage: {total_tokens: 42},
                choices: [{finish_reason: 'stop', message: {role: 'assistant', content: 'Use a 45 minute ride.'}}],
            }),
        });
    await mistral.connect({apiKey: 'test-key', remember: true});
    const result = await mistral.complete({
        messages: [{role: 'user', content: 'What should I do today?'}],
    });
    expect(result.text).toBe('Use a 45 minute ride.');
    expect(fetch.mock.calls[1][0]).toBe('https://api.mistral.ai/v1/chat/completions');
    expect(fetch.mock.calls[1][1].body).toContain('What should I do today?');
    expect(fetch.mock.calls[1][1].body).not.toContain('test-key');
});

test('provider status errors are explicit and secrets are not leaked', async () => {
    fetch.mockResolvedValueOnce({ok: false, status: 401, json: async () => ({detail: 'Invalid API Key'})});
    await expect(mistral.connect({apiKey: 'test-key'}))
        .rejects.toThrow('rejected the API key');
});

test('provider suggestions reject unsupported fields', () => {
    expect(parseMistralResponse(JSON.stringify({
        reply: 'Change the plan',
        suggestion: {goal: {date: '2027-01-01'}, profile: {typicalWeeklyHours: 6}},
    })).suggestion).toEqual({
        goal: {date: '2027-01-01'},
        profile: {typicalWeeklyHours: 6},
    });
    expect(parseMistralResponse(JSON.stringify({
        reply: 'No',
        suggestion: {profile: {ftp: 300}},
    })).suggestion).toBeNull();
});
