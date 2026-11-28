# Session-bound Mail and Contacts requests

The API provides a versioned session-binding contract for clients that must not
continue an intention under a different browser session. Deploy the API before
updating clients. Existing clients may continue using the original routes; those
routes authenticate and authorize the current cookie but **do not** prevent a
request started under an earlier session from running under a newer one. They
are not session-bound. There is no automatic deadline or enforcement switch for
removing those routes; migrate and inventory consumers before retiring them.

`GET /api/session/bound` returns `null` when signed out, or a public `user` and
`binding` for the verified, currently enabled session. The response is private
and non-cacheable. Like `get-session`, it renews a session that is due for
renewal and returns the renewed cookie; renewal keeps the binding. The binding is a server-keyed tag of the internal actor and
individual session identifiers; it is not the session token, is not a bearer
credential, and must not be used to authenticate a request. The cookie, origin
checks and account authorization remain mandatory. A session revocation,
replacement, account change, or rotation of the authentication secret requires
obtaining a new binding. Instances serving the same sessions must use the same
authentication secret. A binding identifies a session across requests; avoid
logging or sharing it unnecessarily.

Protected calls use the prefix `/api/bound` and send the exact value in the
`X-OpenSuite-Session-Binding` header. The server checks the cookie, actor and
binding before invoking the service, including before processing an attachment
upload body. Missing, malformed, expired and mismatched bindings receive 401.
Only the following POST paths, after `/api/bound`, are covered:

- Mail: `/mail/identity`, `/mail/mailboxes`, `/mail/threads`, `/mail/thread`,
  `/mail/action`, `/mail/drafts`, `/mail/drafts/create`, `/mail/drafts/update`,
  `/mail/drafts/delete`, `/mail/send`, `/mail/attachments/upload`,
  `/mail/attachments/download`, `/mail/drafts/guard-status`,
  `/mail/drafts/recover-copy`, `/mail/scheduled/create`,
  `/mail/scheduled/list`, and `/mail/scheduled/cancel`.
- Mail supporting operations: `/aliases/match`, `/invitations/read`,
  `/invitations/act`, `/invitations/confirm`, `/invitations/reconcile`,
  `/calendar/calendars`, and `/portable-export`.
- Migration: `/mail/imports/{list,create,report,cancel,resume,remap,abandon}`,
  `/mail/direct-imports/{create,list,report,cancel,revoke,abandon,resume}`,
  and `/migration/calendar/{preview,list,get,delete,confirm,recover,resume}`.
- Sign-out cleanup: `/push/clear-session` and `/push/unsubscribe`.
- Account security: `/auth/sign-out`, `/auth/two-factor/{enable,disable,verify-totp,generate-backup-codes}`,
  and `/auth/security-keys/{register-options,register,remove}`.
- Contacts: `/contacts/books`, `/contacts/list`, `/contacts/create`,
  `/contacts/update`, `/contacts/delete`, `/contacts/import/preview`,
  `/contacts/import`, `/contacts/export`, and `/contacts/suggest`.

The supporting GET requests `/api/bound/aliases`, `/api/bound/addresses`,
and `/api/bound/auth/security-keys/status` require the same binding. Other alias, address, invitation, Calendar and export
routes remain legacy unless explicitly listed above.

The bound attachment-download call returns a single-use URL under
`/api/bound/mail/attachments/file/`; its GET also requires the original binding
and cookie. An attachment URL obtained from a legacy route remains legacy.
Other invitation, Calendar, account and API routes are outside this contract,
including operations that may access mail or contacts indirectly. Their own
authorization rules still apply; they do not prevent a stale intention from
running with the current cookie. This includes Calendar's organizer and reply
operations.

The updated web Mail and Contacts callers obtain the binding alongside their
session and retain it for the lifetime of that session's mounted client. Their
query cache is isolated per binding. Mail, Contacts, export and migration
share that cache so in-flight invitation reconciliation survives navigation.
Other protected screens use a separate transient cache because their historical
calls do not all enforce a binding; their results cannot enter the Mail cache. A stale response may still be shown until a
request fails or the session is refreshed; a bound request cannot read or write
another session's data. Clients should discard stale work and reacquire the
session after a 401. Protection does not undo work already accepted under the
original session, revoke data already downloaded, or prevent same-origin script
compromise. The web application requires the new API endpoint and cannot be
rolled out ahead of the server.
