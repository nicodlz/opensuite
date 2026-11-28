# Drive API tokens

A personal API token lets a script or an agent use your Drive without a browser session. A token acts as you on the Drive API only: it can list, upload, download, rename, move, share, trash and delete your files, as the web interface does. It gives no access to Mail, Calendar, account settings or other tokens.

The Drive API is served under `/drive/api` on your Esuno address, for example `https://mail.example.com/drive/api`. Send the token in the `Authorization` header:

```sh
DRIVE=https://mail.example.com/drive/api
curl -s -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  "$DRIVE/v1/command" -d '{"action":"list","parentId":null}'
```

A request carries either a session cookie or a token, never both. Without a cookie, a token request does not need an `Origin` header.

## Operations

Every file operation is a `POST /v1/command` with a JSON body selected by `action`:

| Action                                         | Body                                                                                      | Result                                      |
| ---------------------------------------------- | ----------------------------------------------------------------------------------------- | ------------------------------------------- |
| `list`                                         | `parentId` (null for the root), optional `trash`                                          | `entries`                                   |
| `shared`                                       | none                                                                                      | entries shared with you                     |
| `folder`                                       | `name`, `parentId`                                                                        | the new folder                              |
| `upload`                                       | `name`, `parentId`, `size`, `contentType`, `multipart`, optional `checksum` (SHA-256 hex) | `id`; single-part: signed `url` to `PUT` to |
| `part`                                         | `id`, `partNumber`                                                                        | signed `url` of one multipart part          |
| `finish`                                       | `id`, optional `checksum`, `parts` for multipart                                          | the file                                    |
| `download`                                     | `id`                                                                                      | short-lived signed `url`                    |
| `rename`, `move`                               | `id` and `name` or `parentId`                                                             | the entry                                   |
| `trash`, `restore`, `delete`                   | `id`                                                                                      | the entry, or `deleted`                     |
| `shares`, `share`, `unshare`, `link`, `unlink` | as in the share dialog                                                                    | shares and links                            |

A single-part upload is `upload` with `multipart: false`, then a `PUT` of exactly `size` bytes to the returned `url` with the same `Content-Type`, then `finish` with the SHA-256 checksum of the bytes. Signed URLs point to the object store and expire after a few minutes; do not send the token to them. Files above 5 GB require `multipart: true`: `upload` then returns `url: null`, each part has its own `part` call, and `finish` takes the part ETags. Every part except the last must be exactly `drivePartSize(size)` bytes (at least 5 MiB, see the contract), because each part URL is signed for that length; the upload must finish within 24 hours. `GET /v1/zip?ids=[...]` streams a ZIP of items you own, and `GET /v1/preview/{id}?text` returns the start of a file as text.

Errors use HTTP status codes: 401 for a missing, unknown, revoked or expired token, 403 for an operation you may not perform, 404 for an unknown item, 503 when the account service is unavailable.

## Managing tokens

An administrator issues tokens from the Drive container. The web interface cannot create them, so a stolen browser session cannot mint a lasting token:

```sh
docker compose exec -T drive node apps/drive/src/api-token.ts issue user@example.com "agent name" [EXPIRES_AT]
docker compose exec -T drive node apps/drive/src/api-token.ts list user@example.com
docker compose exec -T drive node apps/drive/src/api-token.ts revoke user@example.com TOKEN_ID
```

`issue` prints the token, starting with `esd_`, once on standard output; copy it to a secret store. `EXPIRES_AT` is an optional ISO date; without it the token does not expire. Only enabled accounts receive tokens. To list or revoke the tokens of a disabled account, use `user:USER_ID` instead of the address.

With a signed-in web session, you can list your active tokens with `GET /v1/tokens` (without their values) and revoke one immediately with `DELETE /v1/tokens/{id}`. A token can do neither. There is no token screen in the web interface yet.

Each account can have 20 active tokens. Only a hash of each token is stored, so a lost token cannot be shown again: revoke it and issue another. The last use of each token is recorded, to the minute. API tokens require the Drive internal service token used for sharing by address; without it, tokens are refused.

## Security

Treat a token like a password. Anyone who holds it can read, change, share and delete your files until it expires or is revoked. Web two-factor authentication does not apply to token requests, and changing your password or signing out everywhere does not revoke tokens: revoke them explicitly. Disabling an account suspends its tokens; enabling it again restores those that were not revoked. Give an agent its own token, with an expiry when possible, so that you can revoke it alone.
