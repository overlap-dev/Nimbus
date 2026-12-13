import assert from 'node:assert/strict';
import test from 'node:test';
import { InvalidInputException } from '../exception/invalidInputException.ts';
import { createEvent, type Event } from '../message/event.ts';
import { createScenario } from './scenario.ts';

type Counter = { id: string; value: number } | null;

const CREATED = 'com.example.counter.created';
const INCREMENTED = 'com.example.counter.incremented';

const makeEvent = (type: string, data: unknown = {}): Event =>
    createEvent({
        source: 'https://example.com',
        subject: '/counters/1',
        type,
        data,
    });

const applyEvent = (state: Counter, event: Event): Counter => {
    if (event.type === CREATED) {
        return { id: '1', value: 0 };
    }
    if (state === null) {
        throw new Error('not created');
    }
    if (event.type === INCREMENTED) {
        return { ...state, value: state.value + 1 };
    }
    return state;
};

const increment = (state: Counter, by: number): Event[] => {
    if (state === null) {
        throw new InvalidInputException('Counter missing', {
            errorCode: 'COUNTER_NOT_FOUND',
        });
    }
    if (by === 0) {
        return [];
    }
    return [
        makeEvent(INCREMENTED, { by, from: state.value, tags: ['a', 'b'] }),
    ];
};

const scenario = () => createScenario<Counter>(null, applyEvent);

test('given replays events in order and when sees the resulting state', () => {
    let seen: Counter = null;

    scenario()
        .given([makeEvent(CREATED), makeEvent(INCREMENTED)])
        .given([makeEvent(INCREMENTED)])
        .when((state) => {
            seen = state;
            return [];
        })
        .thenEmits([]);

    assert.deepEqual(seen, { id: '1', value: 2 });
});

test('thenEmits matches type and a subset of data', () => {
    scenario()
        .given([makeEvent(CREATED), makeEvent(INCREMENTED)])
        .when((state) => increment(state, 5))
        .thenEmits([
            {
                type: INCREMENTED,
                subject: '/counters/1',
                data: { from: 1 },
            },
        ]);
});

test('thenEmits compares data values deeply', () => {
    scenario()
        .given([makeEvent(CREATED)])
        .when((state) => increment(state, 1))
        .thenEmits([{ data: { tags: ['a', 'b'] } }]);

    assert.throws(() =>
        scenario()
            .given([makeEvent(CREATED)])
            .when((state) => increment(state, 1))
            .thenEmits([{ data: { tags: ['a'] } }]),
    );
});

test('thenEmits fails when a compared property differs', () => {
    const result = scenario()
        .given([makeEvent(CREATED)])
        .when((state) => increment(state, 1));

    assert.throws(
        () => result.thenEmits([{ type: 'other' }]),
        /property 'type'/,
    );
    assert.throws(() => result.thenEmits([{ data: { by: 2 } }]), /data\.by/);
    assert.throws(() => result.thenEmits([{ source: 'https://other' }]));
});

test('thenEmits fails when the number of events differs', () => {
    const result = scenario()
        .given([makeEvent(CREATED)])
        .when((state) => increment(state, 1));

    assert.throws(() => result.thenEmits([]), /Expected 0 event\(s\)/);
    assert.throws(() => result.thenEmits([{}, {}]), /Expected 2 event\(s\)/);
});

test('thenEmits([]) asserts that no events were produced', () => {
    scenario()
        .given([makeEvent(CREATED)])
        .when((state) => increment(state, 0))
        .thenEmits([]);
});

test('thenEmits rethrows an error thrown by the command', () => {
    const result = scenario().when((state) => increment(state, 1));

    assert.throws(() => result.thenEmits([]), InvalidInputException);
});

test('thenThrows asserts the error code', () => {
    scenario()
        .when((state) => increment(state, 1))
        .thenThrows('COUNTER_NOT_FOUND');
});

test('thenThrows fails on a different error code', () => {
    const result = scenario().when((state) => increment(state, 1));

    assert.throws(
        () => result.thenThrows('OTHER'),
        /COUNTER_NOT_FOUND|Counter missing/,
    );
});

test('thenThrows fails when the command did not throw', () => {
    const result = scenario()
        .given([makeEvent(CREATED)])
        .when((state) => increment(state, 1));

    assert.throws(
        () => result.thenThrows('COUNTER_NOT_FOUND'),
        /returned 1 event/,
    );
});

test('thenThrows fails for an error without an error code', () => {
    const result = scenario().when(() => {
        throw new Error('boom');
    });

    assert.throws(() => result.thenThrows('COUNTER_NOT_FOUND'), /boom/);
});

test('the result is not a thenable, so returning it from an async test does not swallow it', async () => {
    const result = scenario().when(() => []);

    assert.equal('then' in result, false);
    assert.equal(await result, result);
});
