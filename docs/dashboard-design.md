# Dashboard design direction

Stackwick is a developer console for inspecting and changing a running backend. Success means an operator can find a record, tell what state it is in, and make a deliberate change without hunting through the UI.

## Design principles

- **Put data first.** Use a compact collection sidebar and a wide table. Put contextual actions next to the data they affect. Open details beside the table on wide screens so operators keep their place.
- **Keep the visual language quiet.** Use neutral surfaces, thin borders, compact spacing, and one accent for primary actions and focus. Use system fonts for UI text and monospace for IDs, field keys, JSON, and rule expressions. Reserve status colors for things that need attention and pair them with text. Skip hero panels, gradients, decorative cards, and animation that slows down work.
- **Keep common work quick.** Rows and controls must work by keyboard with visible focus. Make IDs and raw values easy to copy. Preserve the selected collection, tab, and page while inspecting a record. Use straightforward labels: **New record**, **Save changes**, **Delete record**.
- **Show state and consequences.** Distinguish `null`, empty strings, absent fields, loading, and empty results. Keep drafts on save failure and show errors next to the relevant input, including rule compiler diagnostics. Make edits explicit; confirm destructive actions and identify the target in the confirmation.
- **Stay close to the API.** Use the same-origin HTTP API and its terminology. Show system collection definitions as read-only. The server owns permissions and validation. Expose only capabilities the API supports.

## Workspace

```text
 Collections     notes                  Records   Schema   API rules
 ───────────     ───────────────────────────────────────────────────
   notes         Records                               + New record
   users         id            title                 updated_at
   __admins      51af…         Release notes         2026-12-24 …
                 3c29…         Build checklist       2026-12-23 …
```

- **Records:** A paginated grid. Select a row to inspect its fields; editing is a separate, explicit step. Use a full-width detail view on narrow screens.
- **Schema:** Fields and indexes in plain tables, with required, nullable, and hidden states clearly labeled. System definitions remain inspectable.
- **API rules:** One clearly labeled source field per operation, with unset rules visibly distinct from explicit `true` and `false`. Report compiler errors beside the relevant rule.

## First build

Start with sign-in, the collection sidebar, a read-only records grid, and record inspection. The first workflow to validate is: select a collection, navigate a page by keyboard, inspect a record, and copy its ID without losing your place. Add record editing next, then schema and API rules using the same workspace.
