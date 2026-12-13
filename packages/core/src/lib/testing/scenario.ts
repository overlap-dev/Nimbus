import assert from 'node:assert/strict';
import type { Event } from '../message/event.ts';

/**
 * The outcome of the command handler executed in a {@link Scenario}.
 *
 * It either holds the events the handler returned or the error it threw,
 * and offers assertions for both.
 */
export class ScenarioResult {
    private readonly _events: Event[] | undefined;
    private readonly _error: unknown;
    private readonly _failed: boolean;

    constructor(handleCommand: () => Event[]) {
        try {
            this._events = handleCommand();
            this._failed = false;
        } catch (error) {
            this._error = error;
            this._failed = true;
        }
    }

    /**
     * Asserts that the command produced exactly the expected events.
     *
     * The events are matched by position. Only the properties set on an
     * expected event are compared, so tests do not have to spell out
     * generated values like `id`, `time` or `correlationid`. Within
     * `data` only the given keys are compared, each one by deep equality.
     *
     * Pass an empty array to assert that the command produced no events.
     *
     * @param expectedEvents - The events the command should have produced.
     *
     * @throws The error the command threw, if it threw one.
     * @throws An `AssertionError` if the number of events or any compared property differs.
     */
    public thenEmits(expectedEvents: Partial<Event>[]): void {
        if (this._failed) {
            throw this._error;
        }

        const actualEvents = this._events as Event[];

        assert.equal(
            actualEvents.length,
            expectedEvents.length,
            `Expected ${expectedEvents.length} event(s) but the command produced ${actualEvents.length}`,
        );

        expectedEvents.forEach((expected, index) => {
            const actual = actualEvents[index];
            const { data, ...properties } = expected;

            for (const [key, value] of Object.entries(properties)) {
                if (value !== undefined) {
                    assert.deepEqual(
                        actual[key as keyof Event],
                        value,
                        `Event ${index}: property '${key}' differs`,
                    );
                }
            }

            if (data !== undefined) {
                if (
                    typeof data === 'object' &&
                    data !== null &&
                    typeof actual.data === 'object' &&
                    actual.data !== null
                ) {
                    for (const [key, value] of Object.entries(data)) {
                        assert.deepEqual(
                            (actual.data as Record<string, unknown>)[key],
                            value,
                            `Event ${index}: data.${key} differs`,
                        );
                    }
                } else {
                    assert.deepEqual(
                        actual.data,
                        data,
                        `Event ${index}: data differs`,
                    );
                }
            }
        });
    }

    /**
     * Asserts that the command threw an exception with the given error code.
     *
     * The error code is read from `details.errorCode` of the thrown
     * exception, which is where Nimbus exceptions carry it.
     *
     * @param errorCode - The expected error code.
     *
     * @throws An `AssertionError` if the command did not throw or threw with a different error code.
     */
    public thenThrows(errorCode: string): void {
        assert.ok(
            this._failed,
            `Expected the command to throw an error with code '${errorCode}' but it returned ${this._events?.length} event(s)`,
        );

        const details = (this._error as { details?: Record<string, unknown> })
            ?.details;

        assert.equal(
            details?.errorCode,
            errorCode,
            `Expected the command to throw an error with code '${errorCode}' but it threw: ${
                this._error instanceof Error
                    ? `${this._error.name}: ${this._error.message}`
                    : String(this._error)
            }`,
        );
    }
}

/**
 * A Given/When/Then test scenario for the pure core of an event sourced
 * aggregate.
 *
 * - **given** replays past events into the state, using the same
 *   `applyEventToState` reducer the shell uses.
 * - **when** runs a command handler against that state.
 * - **thenEmits** / **thenThrows** assert the outcome.
 *
 * @template TState - The type of the aggregate state.
 * @template TEvent - The type of the events the reducer accepts.
 *
 * @example
 * ```ts
 * import { createScenario } from '@nimbus-cqrs/core';
 *
 * createScenario(null, applyEventToState)
 *     .given([ticketCreatedEvent])
 *     .when((state) => assignTicket(state, assignCommand))
 *     .thenEmits([{ type: TICKET_ASSIGNED_EVENT_TYPE }]);
 * ```
 */
export class Scenario<TState, TEvent extends Event = Event> {
    private _state: TState;
    private readonly _applyEvent: (state: TState, event: TEvent) => TState;

    constructor(
        initialState: TState,
        applyEvent: (state: TState, event: TEvent) => TState,
    ) {
        this._state = initialState;
        this._applyEvent = applyEvent;
    }

    /**
     * Replays past events, in order, to build up the state.
     * Can be called more than once.
     *
     * @param events - The events that happened before the command.
     * @returns The scenario, for chaining.
     */
    public given(events: TEvent[]): this {
        for (const event of events) {
            this._state = this._applyEvent(this._state, event);
        }

        return this;
    }

    /**
     * Runs the command handler against the current state.
     *
     * An error thrown by the handler is captured, so it can be asserted
     * with {@link ScenarioResult.thenThrows}.
     *
     * @param handleCommand - Receives the state and returns the produced events.
     * @returns The result to assert on.
     */
    public when(handleCommand: (state: TState) => Event[]): ScenarioResult {
        return new ScenarioResult(() => handleCommand(this._state));
    }
}

/**
 * Creates a {@link Scenario} for testing the core of an event sourced
 * aggregate without an event store.
 *
 * @template TState - The type of the aggregate state.
 * @template TEvent - The type of the events the reducer accepts.
 * @param initialState - The state before any event happened, e.g. `null`.
 * @param applyEvent - The reducer that folds one event into the state.
 * @returns A new scenario.
 */
export const createScenario = <TState, TEvent extends Event = Event>(
    initialState: TState,
    applyEvent: (state: TState, event: TEvent) => TState,
): Scenario<TState, TEvent> => new Scenario(initialState, applyEvent);
