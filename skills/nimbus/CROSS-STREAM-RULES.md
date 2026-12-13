# Cross-stream rules

A handler sometimes decides on a fact that the stream it writes to does not hold: a name is unique, the parent is active, a parent has no children left. The shell replays the stream that holds the fact as **evidence** and **pins** it: the same `writeEvents` carries a precondition that the stream is still at the revision the replay read.

This holds for every unit kind. An Aggregate command that needs nothing else pins its own stream only. A DCB pins the set of streams its command names. A Policy reads an index stream to find the commands it issues.

**Default:** take evidence from a replayed stream. EventQL, as a query in the handler or as an `isEventQlQueryTrue` precondition, stays available and is the user's decision. Advise strongly before using it in a command: its cost grows with the number of stored events, and a precondition query that outgrows the server's time limit rejects the write, so a rule that works today can fail as the store grows. Where the project has chosen EventQL, follow that choice. The In Depth Example shows a claim stream for a unique email.

Read models keep serving queries and authorization.

## Pick the evidence

| The rule is about                                    | Evidence                                               | Subject                                              | Entries                                  |
| ---------------------------------------------------- | ------------------------------------------------------ | ---------------------------------------------------- | ---------------------------------------- |
| One other unit instance (is the parent active?)      | That unit's own stream                                 | Its subject                                          | —                                        |
| A value only one instance may hold (a unique name)   | **Claim** stream, one per value                        | `/<bounded-context>/<values>/<key>`                  | `claimed`, `released`, naming the holder |
| The children of one parent (are any children left?)  | **Membership** stream, one per parent                  | `/<bounded-context>/<parents>/<parentId>/<children>` | `attached`, `detached`                   |
| Every item that refers to one owner (Policy fan-out) | **Index** stream, one per owner, in the item's context | `/<item-context>/<owners>/<ownerId>`                 | `added`, one per item                    |

```
/planning/projects/01HZX…          # agg-project instance
/planning/project-names/9f86d0…    # claim: which project holds this name
/planning/projects/01HZX…/tasks    # membership: tasks of this project
/ticketing/projects/01HZX…         # index: tickets that refer to this project
```

Cut each stream so it grows only with changes to the thing the rule is about (one stream per name, one per parent): a command then costs the same at any store size.

## Pin

A **pin** is `isSubjectPristine(subject)` when the replay read nothing, else `isSubjectOnEventId(subject, lastEventId)`. Pin every stream the decision read, the one written to included. A violated pin is the ordinary write conflict.

Both sides pin, so each sees the other's write: `add-task` appends `attached` to the project's tasks and pins the Project; `archive-project` pins the project's tasks.

A Policy that fans out over an index stream issues commands and writes nothing, so it pins nothing. The command that adds an item pins the owner instead, so no item is added once the owner is gone.

## Entries

An **entry** is an event on a claim, membership, or index stream.
- The handler that writes the fact writes its entries, in the same `writeEvents`. One core function per unit derives them (prior state + events → entries), and the unit's single append function calls it, so the fact and its entries are written together everywhere.
- Entries stay outside `docs/domain-model/`, feed no read model, and build no unit state. They carry ids, plus `source` and `correlationid` of the event that caused them.
- Type: `<reverse-domain>.<bounded-context>.<stream>.<entry>`, e.g. `com.example.planning.project-tasks.attached`.
- `<key>` is a hash of the value as its value object compares it; a subject segment takes letters, digits, `-`, and `_`.
- A membership stream sits below its parent's subject: replay with `recursive: false`, and observer consumers match on type.

## Files

One file per stream, the kind as suffix. `<stream>` is also the segment in the entry type.

```
planning/
├── agg-project/
│   ├── core/domain/
│   │   ├── project.subjects.ts          # subject builders for every stream below
│   │   ├── project-name.claim.ts        # /planning/project-names/<key>
│   │   ├── project-tasks.membership.ts  # /planning/projects/<projectId>/tasks
│   │   └── project.entries.ts           # project events → project-name entries
│   └── shell/
│       └── replay.ts                    # replays the project and both streams, each with its pin
└── agg-task/
    └── core/domain/
        └── task.entries.ts              # task events → project-tasks entries
ticketing/
└── agg-ticket/
    └── core/domain/
        ├── project-tickets.index.ts     # /ticketing/projects/<projectId>
        └── ticket.entries.ts            # ticket events → project-tickets entries
```

- `<stream>.claim.ts`, `<stream>.membership.ts`, `<stream>.index.ts` hold the entry schemas, the entry builders, and the reducer of one stream. The file lives in the unit that reads the stream: the holder for a claim, the parent for a membership, the unit whose Policy fans out for an index.
- `<name>.entries.ts` exists once per unit whose events cause entries. It imports the builders from the stream files, another unit's included.
- `shell/replay.ts` holds every replay of the unit; each returns the state and its pin. Evidence from one other unit instance needs no new file: the handler calls that unit's `replay.ts`.

## Flow

Shell replays its own stream and the evidence → core decides on state plus facts (plain values such as `nameTaken`) → core derives the entries → shell writes `[...events, ...entries]` with every pin.

On a store that already has events, existing facts have no entries: ask the user whether to backfill or reset.
