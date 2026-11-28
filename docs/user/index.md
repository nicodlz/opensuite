# User guide

Esuno provides Mail, Calendar and Drive. Calendar has no invitations, reminders or sharing yet, and Contacts is a placeholder. Availability depends on your administrator completing setup and provisioning your account.

Your administrator may serve Mail, Calendar and Drive on separate addresses. You always sign in on the Mail address; Calendar and Drive then open without a second sign-in, and signing out anywhere signs you out everywhere. The Vite development server uses synthetic data, not real accounts or mail.

## Signing in and MFA

An administrator creates your account and provides the initial password securely. There is no public self-registration. Passwords require at least 12 characters. Open your installation over HTTPS, enter your email and password on **Sign in**, and select **Sign in**. If MFA is enabled, choose an authenticator code, backup code, or registered security key. After a successful sign-in the interface opens Mail. If your session expires, sign in again. If login fails, ask your administrator to check the account and mailbox provisioning; an inactive mailbox cannot start a session.

Two-factor authentication is optional. Open **Account → Account security** to manage factors. For an authenticator app such as Authy, enter your current password and select **Set up two-factor authentication**. Scan the QR code or enter the displayed secret manually, save the backup codes securely, enter a current code and select **Confirm setup**. To add a FIDO2 security key such as a YubiKey or a platform authenticator, enter your password and a nickname, select **Add security key**, and follow the browser prompt. Register several keys if possible. The first factor issues backup codes. Adding another factor preserves existing backup codes. To replace codes, enter your password and select **Regenerate backup codes**; old codes immediately stop working. Removing an authenticator with **Disable authenticator app** or removing a key requires your password. Removing the last factor turns MFA off. Security-key registration and use must take place on the configured sign-in origin. Passwordless sign-in is not supported. Treat setup secrets and backup codes as credentials; do not send them in ordinary support messages.

The authentication API includes `POST /api/auth/sign-in/email`, `/api/auth/two-factor/enable`, `/api/auth/two-factor/verify-totp`, `/api/auth/two-factor/verify-backup-code`, `/api/auth/two-factor/generate-backup-codes`, `/api/auth/two-factor/disable`, `/api/auth/two-factor/methods`, `/api/auth/two-factor/security-key-options`, `/api/auth/two-factor/verify-security-key`, `/api/auth/two-factor/cancel`, `/api/auth/security-keys/register-options`, `/api/auth/security-keys/register`, `/api/auth/security-keys/remove`, and `/api/auth/sign-out`, plus `GET /api/auth/security-keys/status`. State-changing requests require one of the configured application origins and a session or challenge cookie as appropriate.

## Notifications

Use the account menu in Mail, Calendar or Drive to opt in and send a test. See [Notifications](../notifications.md) for privacy settings and the iOS Home Screen requirement. New-mail and calendar-reminder triggers are not yet available.

## Mail

Open **Mail**. Choose a folder and select a conversation to read it. The reading pane provides reply, reply all, forward, archive, trash, move, unread, star and label actions where applicable. Message HTML is sanitized and sandboxed; remote images require an explicit choice for each message. Select an attachment to download it.

Mail that spam or virus scanning flags or cannot clear, or whose sender authentication fails or cannot be checked, is delivered to **Junk**: look there before assuming a message was lost.

Use **New message** to enter recipients, subject and message text; add attachments with the composer. Drafts can be saved and reopened, or discarded. Send submits the message to the mail server; it does not establish that the recipient received it. If the message cannot be delivered, a delivery report should arrive in your inbox. If a send times out, check Sent and ask the administrator to inspect the queue before retrying, because delivery may already be underway.

Use the search field within Mail and its filters to narrow the selected folder by sender, recipient, dates, unread status or attachments. Select a different folder to search there. The `?` shortcut opens the keyboard help. An unavailable or empty view is not evidence that mail was deleted; retry or contact the administrator.

## Calendar

Open **Calendar** to see the Day, Week or Month view; **Today** and the arrows move between periods. Select or drag across an empty slot to create an event, or use **Create** for the full form (title, all-day, start and end, repeat, calendar, location and notes). Drag an event to move it and drag its lower edge to change its length. Changing one occurrence of a repeating event changes the whole series. Show or hide calendars in the side panel and create new ones there. Press `?` for keyboard shortcuts. Invitations, reminders and sharing are not available yet.

## Importing mail and calendars

On first use, Mail offers an optional migration assistant; **Not now** dismisses the offer for your account in that browser. Open the assistant at any time from the account menu (**Migration**) or from the **Workspace settings** sidebar. It imports from:

- **Gmail account** or **Other mail server (IMAP)**, connected with an app password. The web interface offers app passwords only; signing in with Google (OAuth) is not available. Your administrator must allow the source server. The password is sent once, stored encrypted for that migration only and deleted when it ends or after 24 hours; it is never shown again. Remove the app password at your provider afterwards.
- **Mail archive**: one Google Takeout `.mbox` file, another MBOX file or a single `.eml` message, up to 8 MB per import. Extract the `.mbox` file from a Takeout download first; compressed archives are not accepted.
- **Calendar files**: up to 10 `.ics` files of at most 732 KB each and 879 KB together (the server accepts requests of up to 1,000,000 bytes), with 200 events per import. At most 10 calendar imports are kept, including previews and finished reports; remove finished ones under **Migration** to start more.

Choose the destination mailbox or calendar and, for mail, optionally map source labels or folders to mailboxes; unmapped labels are not kept. The review step lists the limits and, for calendars, previews new, already present, conflicting and invalid events. Nothing is imported before you select **Start import**.

Each migration has a page under **Migration** with its progress, the number of imported, skipped (already present), uncertain and failed items, an item report and **Download report** (CSV). Mail imports continue on the server after you leave the page. Calendar imports advance only while their page is open: when you come back, select **Continue import**. A mail import that needs attention can be resumed, with a new app password if the old one expired or was refused. The server is checked against your administrator's allowed list only when the migration connects: a server that is not allowed, like a refused app password, makes the migration need attention with a generic connection message, so check the server, port and password and ask your administrator before resuming. Cancelling keeps what was already imported. An uncertain item may already be in your mailbox or calendar: check before importing it again, and abandon uncertain mail only after checking. The source is never changed. See [direct mail migration](../operations/mail-migration.md) for server limits and recovery.

## Drive

Open **Drive**, select a folder, and use **New** to upload files or create a folder. You can also drag files or whole folders from your computer onto the page, onto a folder, or onto a breadcrumb; folders keep their structure. Drag items onto another folder or onto **Trash** to move them; the Move dialog does the same from the keyboard. Uploads require access to the configured object store from your browser. The file list supports preview where available, download, rename, move, trash and restore. Empty a folder before trashing or deleting it. The filter searches names in the current view.

Select a folder or multiple items and choose **Download as ZIP** to download an archive. ZIP downloads include empty folders and are limited to items you own. If preparation fails, review the selection or ask your administrator about archive limits. Your browser reports the final download status.

Use **Share** on an item and enter the sign-in email address of another account on this server to give it **Can view** or **Can edit** access; sharing again with the same address changes its access. Sharing applies to that item, not its existing descendants. A write share on a folder permits creating items there; those new items receive their own shares. Only the owner can share, trash, delete or create public links. The dialog lists the people with access and the active public links of the item, each with **Copy** and **Revoke**. An account that was removed or disabled stays listed as unavailable until you revoke it. Each owner can look up a limited number of addresses per hour.

In the share dialog, create a public link with an expiry, then use **Copy** next to it. Anyone with an unexpired link can download the file. Revocation is checked on public requests, but an already issued signed download URL can remain valid for up to five minutes. Links created before this version, or before the server's internal token was rotated, keep working until they expire or are revoked, but cannot be copied again. Avoid sharing links publicly unless intended.

Scripts and agents can use Drive with a personal API token instead of a browser session; see [Drive API tokens](drive-api.md).

Quota is enforced per owner, including trashed files and unexpired upload reservations, but the current interface cannot display usage or the limit. If an upload fails because of quota, ask your administrator; deleting unneeded items or expired reservations can free space. The default configured quota is 10,000,000,000 bytes per owner, and an operator may set a different limit. Large files are also subject to the object storage provider's limits, and multipart uploads must finish within 24 hours.

## IMAP and SMTP clients

The mail server supports IMAP and submission, but the application currently has **no user-facing way to issue, list or revoke client app passwords**. The server-generated credential used by the application is private and must not be reused or extracted for a mail client. Web MFA does not cover direct IMAP or SMTP access. Keep these ports bound to loopback until app passwords exist and mail TLS is configured and verified. See [mail TLS](../development.md#mail-tls-and-ports).

Web MFA also does not cover Stalwart JMAP/DAV, ManageSieve, alias API keys, or the separate Vault account. Protect those credentials separately.

## Vault

Open **Vault** to launch your vault in a new tab, check its connection, or generate a password or passphrase locally. Your vault master password is separate from your Esuno sign-in and is never sent to Esuno. Vault must be enabled by your administrator. Connect official Bitwarden clients using the server URL shown in **Apps and extensions**; see the [client setup guide](vault-clients.md) for details.

## Email aliases

Open **Vault → Aliases** to create addresses that deliver to your existing mailbox. Choose an available domain and a random address, or provide a prefix to which a random suffix is added. A website hostname and note are optional. Search by address, website or note, and filter the list by state. Pending aliases are being reconciled; suspended aliases cannot currently be used. You can copy, enable or disable an address, or delete it permanently. A deleted address is never reused; existing mail is not deleted. Previously resolved or queued deliveries may still arrive after disable. New SES-accepted mail to a disabled alias can be held and delivered if the alias is re-enabled within the hold window; expiry or operator rejection does not notify the sender.

Choose a default alias domain and create an alias API key to use the Bitwarden username generator. The key is shown only once: copy and save it securely, and revoke it if compromised. In Bitwarden choose **Generator → Username → Forwarded email alias → SimpleLogin**, set the self-hosted server URL to your Esuno origin (without `/api`), and enter the key. New random aliases use readable words and include a short website label when Bitwarden supplies a hostname. This label is visible to anyone who sees the address. The domain comes from your Esuno default alias domain.

Mail displays matching aliases found in the message's recipient headers. This is a best-effort hint, not proof of the envelope recipient; Bcc may be unidentifiable. Replies preselect a matched enabled and ready alias, and the composer offers available aliases in its From selector. Thread headers, quoted content, signatures and other mail metadata can still reveal your primary address. Outbound relay behavior depends on your installation. See the [alias guide](../architecture/aliases.md) for delivery and integration limits.
