import { Exception } from '@nimbus-cqrs/core';
import {
    eventSourcingDBEventToNimbusEvent,
    readEvents,
    writeEvents,
} from '@nimbus-cqrs/eventsourcingdb';
import { DbApiError, ErrorCode, isSubjectPristine } from 'eventsourcingdb';
import { ulid } from 'ulid';
import {
    type InviteUserCommand,
    inviteUser,
} from '../../core/commands/inviteUser.command.ts';
import type { UserState } from '../../core/domain/user.state.ts';
import {
    applyEntryToUserEmailClaim,
    userEmailClaimSubject,
} from '../../core/domain/userEmail.claim.ts';

// This is the handler for the user invite command.
// We place the handler in the shell as it coordinates all the side effectful operations.
//
// The general purpose of the handler is to:
// - Get the current state
// - Call the core logic with the current state and the command
// - Write the resulting events to the event store
// - Return some result to the caller
//
export const inviteUserCommandHandler = async (command: InviteUserCommand) => {
    // We get the current state
    // In this case we assume the the invitation is the beginning of the use case
    // and we provide a new initial state for a new user.
    const state: UserState = {
        id: ulid(),
    };

    // As the email address of a user should be unique and the
    // core inviteUser() function wants to know this information.
    // We have to check if the email address is not already used.
    //
    // Every email address has its own claim stream which tells us
    // who holds the address. We replay this stream the same way
    // we replay the events of a user. It only ever contains the
    // entries of this one address, so the check stays fast no matter
    // how many events the event store holds.
    // core/domain/userEmail.claim.ts
    const emailClaimSubject = userEmailClaimSubject(command.data.email);
    let emailHolderId: string | null = null;

    for await (const eventSourcingDBEvent of readEvents(emailClaimSubject, {
        recursive: false,
    })) {
        const entry = eventSourcingDBEventToNimbusEvent(eventSourcingDBEvent);

        emailHolderId = applyEntryToUserEmailClaim(emailHolderId, entry);
    }

    // We call the core logic with the initial state and the command data.
    const events = inviteUser(state, command, emailHolderId === null);

    // We persist the events the core logic produced.
    //
    // IMPORTANT: We use two isSubjectPristine preconditions
    // from EventSourcingDB to ensure consistency.
    // The first one makes sure there is no user with the new id yet.
    // The second one makes sure the claim stream of the email address
    // is still as empty as we have just seen it.
    // If another command claimed the address in the meantime
    // the write will fail and none of the events is stored.
    // In this case we throw a proper exception and the
    // client need to handle it.
    //
    // writeEvents returns the written events including the
    // server-assigned ids. The id of the last event written for
    // the user is the revision of the user, which a client needs
    // for commands that use the isSubjectOnEventId precondition.
    // This is the first event, as the second one belongs to the
    // claim stream of the email address.
    try {
        const writtenEvents = await writeEvents(events, [
            isSubjectPristine(events[0].subject),
            isSubjectPristine(emailClaimSubject),
        ]);

        return {
            userId: state.id,
            revision: writtenEvents[0].id,
        };
    } catch (error) {
        // EventSourcingDB reports a violated precondition as a
        // DbApiError with the preconditionViolated error code.
        if (
            error instanceof DbApiError &&
            error.code === ErrorCode.preconditionViolated
        ) {
            throw new Exception(
                'CONFLICT',
                'The email address is already used',
                {
                    errorCode: 'EMAIL_ALREADY_USED',
                    email: command.data.email,
                },
                409,
            );
        }

        throw error;
    }
};
