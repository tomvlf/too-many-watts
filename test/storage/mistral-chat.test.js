/** @jest-environment jsdom */

import { IDBFactory } from 'fake-indexeddb';
import {
    MISTRAL_CHAT_DATABASE,
    openMistralChatStorage,
    validateMistralChats,
} from '../../src/storage/mistral-chat.js';

const conversation = () => ({
    id: 'conversation-1',
    title: 'Today',
    updatedAt: '2026-12-11T12:00:00.000Z',
    messages: [{
        role: 'user',
        content: 'What should I do today?',
        createdAt: '2026-12-11T12:00:00.000Z',
    }],
});

beforeEach(() => {
    Object.defineProperty(window, 'indexedDB', {value: new IDBFactory(), configurable: true});
});

test('saves bounded local chats in a separate database', async () => {
    const storage = await openMistralChatStorage(window.indexedDB);
    await storage.saveConversation(conversation());
    expect(storage.getConversations().conversations).toHaveLength(1);
    storage.close();

    const reopened = await openMistralChatStorage(window.indexedDB);
    expect(reopened.getConversations().conversations[0].id).toBe('conversation-1');
    await reopened.clear();
    expect(reopened.getConversations().conversations).toEqual([]);
    reopened.close();
});

test('rejects oversized and malformed chats', () => {
    expect(() => validateMistralChats({conversations: []})).not.toThrow();
    expect(() => validateMistralChats({conversations: [{
        ...conversation(),
        messages: [{role: 'system', content: 'no', createdAt: '2026-01-01'}],
    }]})).toThrow('invalid');
    expect(() => validateMistralChats({conversations: [{
        ...conversation(),
        messages: [{
            role: 'user',
            content: 'x'.repeat(16 * 1024 + 1),
            createdAt: '2026-01-01',
        }],
    }]})).toThrow();
});

test('database has a dedicated erase-compatible name', () => {
    expect(MISTRAL_CHAT_DATABASE).toBe('too-many-watts-mistral-chat');
});
