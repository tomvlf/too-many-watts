/**
 * Bounded browser-local chat persistence for the Mistral assistant. This database is deliberately
 * separate from Coach state and downloadable backups. Credentials remain in the provider module.
 */

export const MISTRAL_CHAT_DATABASE = 'too-many-watts-mistral-chat';
export const MISTRAL_CHAT_LIMITS = Object.freeze({
    conversations: 20,
    turns: 100,
    messageBytes: 16 * 1024,
    chatBytes: 2 * 1024 * 1024,
});

const KEY = 'too-many-watts-mistral-chat-v1';
const STORE = 'state';
const encoder = new TextEncoder();

function plainObject(value) {
    return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function clone(value) {
    return JSON.parse(JSON.stringify(value));
}

function validateMessage(message) {
    if(!plainObject(message) ||
       !['user', 'assistant'].includes(message.role) ||
       typeof message.content !== 'string' || !message.content.trim() ||
       typeof message.createdAt !== 'string') return false;
    return encoder.encode(message.content).length <= MISTRAL_CHAT_LIMITS.messageBytes;
}

export function validateMistralChats(value) {
    if(!plainObject(value) || !Array.isArray(value.conversations) ||
       value.conversations.length > MISTRAL_CHAT_LIMITS.conversations) {
        throw new Error('The local Mistral chat data is invalid.');
    }
    for(const conversation of value.conversations) {
        if(!plainObject(conversation) ||
           typeof conversation.id !== 'string' || !conversation.id ||
           typeof conversation.title !== 'string' ||
           typeof conversation.updatedAt !== 'string' ||
           !Array.isArray(conversation.messages) ||
           conversation.messages.length > MISTRAL_CHAT_LIMITS.turns ||
           !conversation.messages.every(validateMessage)) {
            throw new Error('The local Mistral chat data is invalid.');
        }
    }
    if(encoder.encode(JSON.stringify(value)).length > MISTRAL_CHAT_LIMITS.chatBytes) {
        throw new Error('Local Mistral chat storage is full.');
    }
    return clone(value);
}

export async function openMistralChatStorage(indexedDB) {
    if(!indexedDB) throw new Error('Local Mistral chat storage is unavailable.');
    const database = await new Promise((resolve, reject) => {
        const request = indexedDB.open(MISTRAL_CHAT_DATABASE, 1);
        request.onupgradeneeded = () => {
            if(!request.result.objectStoreNames.contains(STORE)) {
                request.result.createObjectStore(STORE);
            }
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error || new Error('Local Mistral chat storage could not be opened.'));
        request.onblocked = () => reject(new Error('Local Mistral chat storage is blocked by another browser tab.'));
    });
    database.onversionchange = () => database.close();
    const initial = await new Promise((resolve, reject) => {
        const transaction = database.transaction(STORE, 'readonly');
        const request = transaction.objectStore(STORE).get(KEY);
        transaction.oncomplete = () => resolve(request.result ?? {conversations: []});
        transaction.onabort = () => reject(transaction.error || new Error('Local Mistral chat history could not be read.'));
    });
    let current;
    try {
        current = validateMistralChats(initial);
    } catch(error) {
        database.close();
        throw error;
    }

    function write(value) {
        const next = validateMistralChats(value);
        return new Promise((resolve, reject) => {
            const transaction = database.transaction(STORE, 'readwrite');
            const store = transaction.objectStore(STORE);
            let conflict = false;
            const request = store.get(KEY);
            request.onsuccess = () => {
                if((request.result ?? null) !== null &&
                   JSON.stringify(request.result) !== JSON.stringify(current)) {
                    conflict = true;
                    transaction.abort();
                    return;
                }
                if((request.result ?? null) === null &&
                   JSON.stringify({conversations: []}) !== JSON.stringify(current)) {
                    conflict = true;
                    transaction.abort();
                    return;
                }
                store.put(next, KEY);
            };
            transaction.oncomplete = () => {
                current = clone(next);
                resolve(clone(current));
            };
            transaction.onabort = () => reject(conflict
                ? new Error('Local Mistral chat history changed in another tab. Reload before continuing.')
                : transaction.error || new Error('Local Mistral chat history could not be saved.'));
        });
    }

    return {
        getConversations: () => clone(current),
        saveConversation: conversation => {
            if(!plainObject(conversation) || typeof conversation.id !== 'string') {
                throw new Error('A valid Mistral conversation is required.');
            }
            const conversations = current.conversations.filter(item => item.id !== conversation.id);
            conversations.unshift(validateMistralChats({conversations: [conversation]}).conversations[0]);
            conversations.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
            return write({conversations: conversations.slice(0, MISTRAL_CHAT_LIMITS.conversations)});
        },
        removeConversation: id => write({
            conversations: current.conversations.filter(conversation => conversation.id !== id),
        }),
        clear: () => write({conversations: []}),
        close: () => database.close(),
    };
}
