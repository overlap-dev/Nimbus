import { createHash } from 'node:crypto';
import { createEvent, type Event, eventSchema } from '@nimbus-cqrs/core';
import z from 'zod';
import type { UserInvitedEvent } from '../events/userInvited.event.ts';

// An email address may only be used by one user.
//
// The events of a user can not tell us if an address is still free,
// because all the other users live on other subjects. So every email
// address gets a small stream of its own. We call it a claim stream.
// It holds one entry for the user that claimed the address.
//
// For EventSourcingDB an entry is an event like any other. But it is
// not a business fact. It only exists to keep the rule consistent,
// so no projection reads it.

export const USER_EMAIL_CLAIMED_ENTRY_TYPE =
    'at.overlap.nimbus.user-email-claimed';

export const userEmailClaimedEntryDataSchema = z.object({
    userId: z.string(),
});

export const userEmailClaimedEntrySchema = eventSchema.extend({
    type: z.literal(USER_EMAIL_CLAIMED_ENTRY_TYPE),
    data: userEmailClaimedEntryDataSchema,
});
export type UserEmailClaimedEntry = z.infer<typeof userEmailClaimedEntrySchema>;

/**
 * Type guard that checks whether the given event is a {@link UserEmailClaimedEntry}.
 *
 * @param event - The event to check.
 * @returns `true` if the event is a {@link UserEmailClaimedEntry}, `false` otherwise.
 */
export const isUserEmailClaimedEntry = (event: {
    type: string;
}): event is UserEmailClaimedEntry => {
    return event.type === USER_EMAIL_CLAIMED_ENTRY_TYPE;
};

// The subject of the claim stream of one email address.
//
// A subject does not allow characters like "@", so we can not use
// the address itself. We use a hash of the lower-cased address instead.
// This way two addresses that only differ in upper and lower case
// end up on the same stream.
export const userEmailClaimSubject = (email: string): string => {
    const key = createHash('sha256').update(email.toLowerCase()).digest('hex');

    return `/user-emails/${key}`;
};

// The entry that claims the email address of an invited user.
export const userEmailClaimed = (
    userInvitedEvent: UserInvitedEvent,
): UserEmailClaimedEntry => {
    return createEvent<UserEmailClaimedEntry>({
        type: USER_EMAIL_CLAIMED_ENTRY_TYPE,
        source: userInvitedEvent.source,
        correlationid: userInvitedEvent.correlationid,
        subject: userEmailClaimSubject(userInvitedEvent.data.email),
        data: {
            userId: userInvitedEvent.data.id,
        },
    });
};

// The state of a claim stream is the id of the user that holds the
// email address. It is null as long as the address is free.
//
// Just like applyEventToUserState() this is a simple reducer function.
export const applyEntryToUserEmailClaim = (
    holderId: string | null,
    entry: Event,
): string | null => {
    if (isUserEmailClaimedEntry(entry)) {
        return entry.data.userId;
    }

    return holderId;
};
