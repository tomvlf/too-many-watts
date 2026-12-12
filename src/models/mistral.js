/**
 * Browser-only Mistral chat and credential lifecycle. The API key belongs to the current browser
 * profile and is never sent in a URL or included in backups. Provider output is returned to the
 * caller as untrusted text; it must not be used as markup or a privileged action.
 */

import { AI_EVENTS } from '../state/events.js';
import { xf } from '../functions.js';

export const MISTRAL_API = 'https://api.mistral.ai';
export const DEFAULT_MISTRAL_MODEL = 'mistral-small-latest';
export const MISTRAL_CHAT_DB = 'too-many-watts-mistral-chat';
export const MISTRAL_MAX_RESPONSE_BYTES = 128 * 1024;
export const MISTRAL_REQUEST_TIMEOUT_MS = 60 * 1000;

const KEY = 'too-many-watts-mistral-v1';
const MAX_KEY_LENGTH = 1024;
const MAX_MESSAGES = 100;
const MAX_MESSAGE_BYTES = 16 * 1024;

function storedEntry() {
    for(const store of [window.localStorage, window.sessionStorage]) {
        const value = store.getItem(KEY);
        if(value) return {value, store};
    }
    return {value: null, store: null};
}

function saved() {
    const {value} = storedEntry();
    if(!value) return null;
    try {
        const result = JSON.parse(value);
        if(result?.provider !== 'mistral' ||
           typeof result.apiKey !== 'string' || !result.apiKey ||
           typeof result.model !== 'string' || !result.model) {
            throw new Error();
        }
        return result;
    } catch {
        throw new Error('Stored Mistral connection is invalid. Disconnect and reconnect in Settings.');
    }
}

function validateApiKey(apiKey) {
    if(typeof apiKey !== 'string' ||
       !/^[\x21-\x7e]{1,1024}$/.test(apiKey.trim())) {
        throw new Error('Enter a valid Mistral API key.');
    }
    return apiKey.trim();
}

function validateModel(model) {
    if(typeof model !== 'string' ||
       !/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/.test(model.trim())) {
        throw new Error('Choose a valid Mistral model identifier.');
    }
    return model.trim();
}

/** Parse an optional Coach-suggestion object. Unknown fields are rejected, never executed. */
export function parseMistralResponse(text) {
    if(typeof text !== 'string') return {reply: '', suggestion: null};
    const candidates = [];
    for(const match of text.matchAll(/```(?:json)?\s*(\{[\s\S]*?\})\s*```/gi)) candidates.push(match[1]);
    const finalObject = text.match(/(\{[\s\S]*\})\s*$/);
    if(finalObject) candidates.push(finalObject[1]);
    for(const candidate of candidates) {
        try {
            const parsed = JSON.parse(candidate);
            if(!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) continue;
            if(typeof parsed.reply !== 'string') continue;
            const suggestion = parsed.suggestion;
            if(suggestion == null) return {reply: parsed.reply, suggestion: null};
            if(typeof suggestion !== 'object' || Array.isArray(suggestion)) continue;
            const keys = Object.keys(suggestion);
            if(keys.some(key => !['goal', 'profile'].includes(key))) continue;
            if(suggestion.goal != null) {
                if(typeof suggestion.goal !== 'object' || Array.isArray(suggestion.goal)) continue;
                if(Object.keys(suggestion.goal).some(key => !['type', 'date'].includes(key))) continue;
                if(suggestion.goal.type != null && typeof suggestion.goal.type !== 'string') continue;
                if(suggestion.goal.date != null &&
                   !/^\d{4}-\d{2}-\d{2}$/.test(suggestion.goal.date)) continue;
            }
            if(suggestion.profile != null) {
                if(typeof suggestion.profile !== 'object' || Array.isArray(suggestion.profile)) continue;
                const allowed = ['typicalWeeklyHours', 'maxWeeklyHours', 'availableDays',
                    'maxSessionMinutes', 'longRideDay'];
                if(Object.keys(suggestion.profile).some(key => !allowed.includes(key))) continue;
                let validProfileSuggestion = true;
                if(suggestion.profile.availableDays != null &&
                   (!Array.isArray(suggestion.profile.availableDays) ||
                    suggestion.profile.availableDays.some(day => !Number.isInteger(day) || day < 0 || day > 6))) continue;
                if(suggestion.profile.maxSessionMinutes != null &&
                   (typeof suggestion.profile.maxSessionMinutes !== 'object' ||
                    Array.isArray(suggestion.profile.maxSessionMinutes) ||
                    Object.entries(suggestion.profile.maxSessionMinutes).some(([day, value]) =>
                        !/^[0-6]$/.test(day) || !Number.isInteger(value) || value < 1 || value > 1440))) continue;
                for(const field of ['typicalWeeklyHours', 'maxWeeklyHours']) {
                    if(suggestion.profile[field] != null &&
                       (!Number.isFinite(suggestion.profile[field]) ||
                        suggestion.profile[field] <= 0 || suggestion.profile[field] > 168)) {
                        validProfileSuggestion = false;
                    }
                }
                if(suggestion.profile.longRideDay != null &&
                   (!Number.isInteger(suggestion.profile.longRideDay) ||
                    suggestion.profile.longRideDay < 0 || suggestion.profile.longRideDay > 6)) continue;
                if(!validProfileSuggestion) continue;
            }
            return {reply: parsed.reply, suggestion};
        } catch {
            // Plain provider text is not a suggestion and is rendered only as text.
        }
    }
    return {reply: text, suggestion: null};
}

function status() {
    const connection = saved();
    return {
        configured: true,
        provider: 'mistral',
        connected: Boolean(connection),
        remembered: Boolean(window.localStorage.getItem(KEY)),
        model: connection?.model || DEFAULT_MISTRAL_MODEL,
    };
}

async function providerRequest(path, {apiKey, timeout = 15 * 1000} = {}) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeout);
    let response;
    try {
        response = await fetch(`${MISTRAL_API}${path}`, {
            method: 'GET',
            headers: {
                Authorization: `Bearer ${apiKey}`,
                Accept: 'application/json',
            },
            credentials: 'omit',
            cache: 'no-store',
            redirect: 'error',
            signal: controller.signal,
        });
    } catch {
        throw new Error('Mistral could not be reached. Check the key, network and browser access to Mistral.');
    } finally {
        clearTimeout(timeoutId);
    }

    if(!response.ok) {
        if(response.status === 401 || response.status === 403) {
            throw new Error('Mistral rejected the API key. Reconnect in Settings.');
        }
        if(response.status === 402) {
            throw new Error('The Mistral account has no usable billing or credit. Check Mistral usage limits.');
        }
        if(response.status === 429) {
            throw new Error('Mistral rate limit reached. Wait before retrying.');
        }
        throw new Error(`Mistral could not validate the connection (HTTP ${response.status}).`);
    }
    try {
        return await response.json();
    } catch {
        throw new Error('Mistral returned an unexpected connection response.');
    }
}

async function testConnection() {
    const connection = saved();
    if(!connection) throw new Error('Connect Mistral in Settings first.');
    await providerRequest('/v1/models', {apiKey: connection.apiKey});
    return status();
}

async function connect({apiKey, remember = true, model = DEFAULT_MISTRAL_MODEL} = {}) {
    if(apiKey === undefined) {
        window.location.hash = '/settings';
        xf.dispatch(AI_EVENTS.changed);
        return status();
    }
    const key = validateApiKey(apiKey);
    const selectedModel = validateModel(model);
    if(key.length > MAX_KEY_LENGTH) throw new Error('Enter a valid Mistral API key.');
    const previous = window.localStorage.getItem(KEY);
    await providerRequest('/v1/models', {apiKey: key});
    if(window.localStorage.getItem(KEY) !== previous) {
        throw new Error('The Mistral connection changed in another tab. Retry.');
    }
    const target = remember ? window.localStorage : window.sessionStorage;
    const other = remember ? window.sessionStorage : window.localStorage;
    target.setItem(KEY, JSON.stringify({
        provider: 'mistral',
        apiKey: key,
        model: selectedModel,
    }));
    other.removeItem(KEY);
    xf.dispatch(AI_EVENTS.changed);
    return status();
}

function disconnect() {
    window.localStorage.removeItem(KEY);
    window.sessionStorage.removeItem(KEY);
    xf.dispatch(AI_EVENTS.changed);
    return status();
}

function validateMessages(messages) {
    if(!Array.isArray(messages) || !messages.length || messages.length > MAX_MESSAGES) {
        throw new Error('Send between one and 100 messages.');
    }
    return messages.map(message => {
        if(!message || !['system', 'user', 'assistant'].includes(message.role) ||
           typeof message.content !== 'string' || !message.content.trim()) {
            throw new Error('Mistral messages contain an invalid role or content.');
        }
        if(new TextEncoder().encode(message.content).length > MAX_MESSAGE_BYTES) {
            throw new Error('A message is too large. Remove some context or start a new chat.');
        }
        return {role: message.role, content: message.content};
    });
}

async function complete({messages, model = DEFAULT_MISTRAL_MODEL, signal, timeout = MISTRAL_REQUEST_TIMEOUT_MS} = {}) {
    const connection = saved();
    if(!connection) throw new Error('Connect Mistral in Settings first.');
    const selectedModel = validateModel(model || connection.model || DEFAULT_MISTRAL_MODEL);
    const payloadMessages = validateMessages(messages);
    const controller = new AbortController();
    let timedOut = false;
    const onAbort = () => controller.abort();
    if(signal) {
        if(signal.aborted) throw new Error('The Mistral request was cancelled.');
        signal.addEventListener('abort', onAbort, {once: true});
    }
    const timeoutId = setTimeout(() => {
        timedOut = true;
        controller.abort();
    }, timeout);
    let response;
    try {
        response = await fetch(`${MISTRAL_API}/v1/chat/completions`, {
            method: 'POST',
            headers: {
                Authorization: `Bearer ${connection.apiKey}`,
                'Content-Type': 'application/json',
                Accept: 'application/json',
            },
            credentials: 'omit',
            cache: 'no-store',
            redirect: 'error',
            signal: controller.signal,
            body: JSON.stringify({
                model: selectedModel,
                messages: payloadMessages,
                max_tokens: 2048,
                temperature: 0.2,
                stream: false,
            }),
        });
    } catch {
        if(signal?.aborted) throw new Error('The Mistral request was cancelled.');
        if(timedOut) throw new Error('Mistral took too long to reply. Try again with less context.');
        throw new Error('Mistral could not be reached. Check the network, CORS and browser access to Mistral.');
    } finally {
        clearTimeout(timeoutId);
        signal?.removeEventListener('abort', onAbort);
    }
    if(!response.ok) {
        if(response.status === 400) throw new Error('Mistral rejected the request format or context length.');
        if(response.status === 401 || response.status === 403) {
            throw new Error('Mistral rejected the API key. Reconnect in Settings.');
        }
        if(response.status === 402) {
            throw new Error('The Mistral account has no usable billing or credit.');
        }
        if(response.status === 429) {
            throw new Error('Mistral rate limit reached. Wait before retrying.');
        }
        if([500, 502, 503, 504].includes(response.status)) {
            throw new Error('Mistral is temporarily unavailable. Please try again.');
        }
        throw new Error(`Mistral request failed (HTTP ${response.status}).`);
    }
    const contentLength = Number(response.headers?.get?.('content-length') || 0);
    if(contentLength > MISTRAL_MAX_RESPONSE_BYTES) {
        throw new Error('Mistral returned a response larger than the allowed limit.');
    }
    let data;
    try {
        const text = await response.text();
        if(new TextEncoder().encode(text).length > MISTRAL_MAX_RESPONSE_BYTES) {
            throw new Error();
        }
        data = JSON.parse(text);
    } catch {
        throw new Error('Mistral returned an invalid or oversized response.');
    }
    const choice = data?.choices?.[0];
    const rawContent = choice?.message?.content;
    let text;
    if(typeof rawContent === 'string') text = rawContent;
    else if(Array.isArray(rawContent)) {
        text = rawContent
            .filter(part => part && typeof part.text === 'string')
            .map(part => part.text)
            .join('');
    }
    if(typeof text !== 'string' || !text.trim()) {
        throw new Error('Mistral returned no usable text.');
    }
    if(new TextEncoder().encode(text).length > MISTRAL_MAX_RESPONSE_BYTES) {
        throw new Error('Mistral returned a response larger than the allowed limit.');
    }
    return Object.freeze({
        text,
        model: typeof data.model === 'string' ? data.model : selectedModel,
        usage: data.usage && typeof data.usage === 'object' ? data.usage : null,
        finishReason: choice?.finish_reason ?? null,
    });
}

export default Object.freeze({
    status,
    connect,
    disconnect,
    complete,
    testConnection,
});
