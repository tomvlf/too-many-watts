/**
 * @jest-environment jsdom
 *
 * Failure semantics of the segments store: storage errors must reject so callers can report them,
 * never resolve as an empty list or a successful delete (a storage failure must not look like
 * success).
 */

jest.mock('../../src/storage/idb.js', () => ({idb: {
    getAllChecked: jest.fn(),
    putChecked: jest.fn(),
    removeChecked: jest.fn(),
}}));

import { idb } from '../../src/storage/idb.js';
import { getAllSegments, putSegment, removeSegment } from '../../src/storage/segments.js';

test('getAllSegments rejects on storage failure instead of returning an empty list', async () => {
    idb.getAllChecked.mockRejectedValue(new Error('blocked by another tab'));
    await expect(getAllSegments()).rejects.toThrow('blocked by another tab');
});

test('putSegment rejects on write failure instead of reporting success', async () => {
    idb.putChecked.mockRejectedValue(new Error('quota exceeded'));
    await expect(putSegment({id: 's1', name: 'Hill', latlngs: [[52, 4], [52.01, 4]]}))
        .rejects.toThrow('quota exceeded');
});

test('removeSegment rejects on delete failure instead of reporting success', async () => {
    idb.removeChecked.mockRejectedValue(new Error('transaction aborted'));
    await expect(removeSegment('s1')).rejects.toThrow('transaction aborted');
});
