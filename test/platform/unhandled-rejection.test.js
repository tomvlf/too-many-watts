/**
 * Verifies the last-resort handler for rejected promises that no feature awaited: the reason is
 * logged, one non-fatal toast appears, repeated failures replace the toast instead of stacking, and
 * the toast disappears on click or after its auto-hide delay.
 */

/**
 * @jest-environment jsdom
 */

import {
    dismissUnhandledRejectionToast,
    registerUnhandledRejection,
} from '../../src/platform/unhandled-rejection.js';

function rejectionEvent(reason) {
    const event = new Event('unhandledrejection');
    event.reason = reason;
    return event;
}

function toast() {
    return document.getElementById('unhandled-rejection-toast');
}

describe('registerUnhandledRejection', () => {
    beforeEach(() => {
        jest.useFakeTimers();
        dismissUnhandledRejectionToast();
        registerUnhandledRejection();
    });

    afterEach(() => {
        dismissUnhandledRejectionToast();
        jest.useRealTimers();
    });

    test('an Error reason is logged and shown as a polite status toast', () => {
        const spy = jest.spyOn(console, 'error').mockImplementation(() => {});
        try {
            const failure = new Error('Backup write failed.');
            window.dispatchEvent(rejectionEvent(failure));

            expect(spy).toHaveBeenCalledWith('Unhandled promise rejection:', failure);
            expect(toast()).not.toBeNull();
            expect(toast().getAttribute('role')).toBe('status');
            expect(toast().textContent).toBe('Backup write failed.');
        } finally {
            spy.mockRestore();
        }
    });

    test('a non-Error reason is stringified, not dropped', () => {
        const spy = jest.spyOn(console, 'error').mockImplementation(() => {});
        try {
            window.dispatchEvent(rejectionEvent('sensor gone'));

            expect(toast().textContent).toBe('sensor gone');
        } finally {
            spy.mockRestore();
        }
    });

    test('a second failure replaces the message instead of stacking a second toast', () => {
        window.dispatchEvent(rejectionEvent(new Error('first')));
        window.dispatchEvent(rejectionEvent(new Error('second')));

        expect(document.querySelectorAll('.toast')).toHaveLength(1);
        expect(toast().textContent).toBe('second');
    });

    test('clicking the toast dismisses it', () => {
        window.dispatchEvent(rejectionEvent(new Error('click away')));

        toast().click();

        expect(toast()).toBeNull();
    });

    test('the toast dismisses itself after the auto-hide delay', () => {
        window.dispatchEvent(rejectionEvent(new Error('wait for it')));
        expect(toast()).not.toBeNull();

        jest.advanceTimersByTime(7999);
        expect(toast()).not.toBeNull();

        jest.advanceTimersByTime(1);
        expect(toast()).toBeNull();
    });

    test('a fresh failure restarts the auto-hide delay', () => {
        window.dispatchEvent(rejectionEvent(new Error('first')));
        jest.advanceTimersByTime(7999);
        window.dispatchEvent(rejectionEvent(new Error('second')));

        jest.advanceTimersByTime(7999);
        expect(toast()).not.toBeNull();

        jest.advanceTimersByTime(1);
        expect(toast()).toBeNull();
    });
});
