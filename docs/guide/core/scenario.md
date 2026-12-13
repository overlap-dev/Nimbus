---
description: createScenario writes Given/When/Then tests for the pure core of an event sourced aggregate, without an event store.
---

# Test Scenarios

`createScenario` lets you test the pure core of an event sourced aggregate in Given/When/Then style. It needs no event store: the past events are folded into state with the same `applyEventToState` reducer your shell uses, and the command function under test then runs against that state.

## Basic Usage

```typescript
import test from "node:test";
import { createScenario } from "@nimbus-cqrs/core";
import { assignTicket } from "./assign.command.ts";
import { applyEventToState } from "../domain/ticket.state.ts";

test("assigns an unassigned ticket", () => {
    createScenario(null, applyEventToState)
        // Given: the events that happened before
        .given([ticketCreatedEvent])
        // When: the command runs against the resulting state
        .when((state) => assignTicket(state, assignCommand))
        // Then: the events it should emit
        .thenEmits([
            {
                type: TICKET_ASSIGNED_EVENT_TYPE,
                data: { assignee: assignCommand.data.assignee },
            },
        ]);
});
```

`createScenario(initialState, applyEvent)` takes the state before any event happened (usually `null`) and the reducer. `given()` can be called more than once, the events are applied in order.

## Asserting Events

`thenEmits(expectedEvents)` (deliberately not named `then`, so the result is never mistaken for a promise) compares the produced events with the expected ones by position and fails if the number of events differs. Only the properties you set on an expected event are compared, so generated values like `id`, `time` or `correlationid` do not have to be spelled out. Inside `data` only the keys you list are compared, each by deep equality.

To assert that a command changed nothing, pass an empty array:

```typescript
createScenario(null, applyEventToState)
    .given([ticketCreatedEvent, ticketAssignedEvent])
    .when((state) => assignTicket(state, sameAssigneeCommand))
    .thenEmits([]);
```

## Asserting Errors

An exception thrown by the command function is captured. Use `thenThrows(errorCode)` to assert it carries the expected `details.errorCode`, which is where [Nimbus exceptions](/guide/core/exceptions) hold it.

```typescript
createScenario(null, applyEventToState)
    .when((state) => assignTicket(state, assignCommand))
    .thenThrows(TICKET_ERROR_CODES.TICKET_NOT_FOUND);
```

If the command throws and you call `thenEmits()`, the original error is rethrown, so an unexpected failure shows its real message and stack.
