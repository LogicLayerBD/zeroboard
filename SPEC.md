# ZeroBoard — Project Specification v1.0

## Elevator Pitch

A real-time Kanban + List project management tool for small teams (2–5 people).
Single Rust binary, embedded SQLite, embedded Svelte frontend.
No Docker. No Postgres. No Redis. Drop it on a $5 VPS and run it.

---

## Tech Stack


| Layer        | Choice                         | Reason                                            |
| ------------ | ------------------------------ | ------------------------------------------------- |
| Backend      | Rust + Axum + Tokio            | Performance, single binary                        |
| Frontend     | Svelte 5 + SvelteKit 3 + Vite 8 | Static adapter; `#lib` imports; Node 22.17+ to build |
| Real-time    | WebSockets (tokio-tungstenite) | Card sync, cursor presence                        |
| Database     | SQLite (sqlx + WAL mode)       | Zero-infra, file-based                            |
| Embedding    | rust-embed                     | Bakes frontend into binary                        |
| Auth         | JWT (jsonwebtoken crate)       | Stateless, simple                                 |
| File Storage | Local disk (configurable path) | No S3 dependency for v1                           |


---



## V1 Feature List (Locked Scope)



### Authentication

- [ ] Register (first user becomes admin)
- [ ] Login / Logout
- [ ] JWT access token (short-lived) + refresh token (long-lived, stored in httpOnly cookie)
- [ ] Basic profile: display name, avatar color



### Workspaces & Boards

- [ ] Create / rename / delete workspace
- [ ] Invite members to workspace by email
- [ ] Create / rename / archive boards inside a workspace
- [ ] Board-level permissions: Admin, Member, Viewer

Workspace role matrix (board actions):
- **Viewer** — read-only (boards, cards, comments, attachments)
- **Member** — create / update cards (title, description, due date, move, assignees,
  attach/detach labels); add attachments; log time; comment; edit / delete **own**
  comments only. Cannot change columns, board labels, or delete cards.
- **Admin** — everything a Member can, plus create / rename / delete / reorder columns,
  create / update / delete board labels, delete cards, and delete any comment.



### Kanban View

- [ ] Create / rename / delete lists (columns) — Admin
- [ ] Create / edit cards (Member+); delete cards (Admin)
- [ ] Drag-and-drop cards between lists (real-time synced to all open clients)
- [ ] Drag-and-drop reorder lists — Admin
- [ ] Card quick-add (click + at bottom of list, type, Enter)



### List View

- [ ] Same cards displayed as sortable table rows
- [ ] Sort by: due date, assignee, label, creation date
- [ ] Inline edit: title, due date, assignee



### Card Detail (Modal)

- [ ] Title (editable inline)
- [ ] Created date + created-by name
- [ ] Description (Markdown editor with toolbar + Write/Preview; rendered on view)
- [ ] Assignees (multi-select from workspace members)
- [ ] Due date + time picker
- [ ] Labels (attach/detach: Member+; create/delete board labels: Admin)
- [ ] File attachments (upload, download, delete) — stored on local disk
- [ ] Time tracking: log time entries (description + minutes), show total
- [ ] Activity log (auto-generated: "John moved this card", "Sarah added attachment")
- [ ] Comments (Markdown editor + rendered view); edit/delete own; Admin may delete any



### Real-Time Sync

- [ ] Card moved → all clients update instantly
- [ ] Card created/deleted → reflected immediately
- [ ] Card title edited → live update
- [ ] Presence indicators: show which members have a board open



### Notifications (In-App Only for v1)

- [ ] Assigned to a card
- [ ] Card due date within 24 hours
- [ ] Someone comments on a card you're assigned to
- [ ] Notification bell in navbar with unread count



### Admin Panel

- [ ] Manage workspace members (invite, remove, change role)
- [ ] View storage usage (attachment sizes)
- [ ] Server info (version, uptime, DB size)
- [ ] Users list (search, workspace count, joined date) with create user (temporary password)
- [ ] Change a user's instance role; reset a user's password; deactivate / reactivate
- [ ] Invite autocomplete for instance admins
- [ ] Public sign-up on/off toggle (default from `REGISTRATION_ENABLED`)
- [ ] Every user can change their own password

---



## Out of Scope for V1 (Do Not Build)

- Email notifications (SMTP) — planned for v1.1:
  - SMTP settings via env vars only (`SMTP_HOST`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM`);
    the admin panel shows status and a "send test email" button but never stores credentials
  - Outbound mail through a SQLite-backed job queue (retry with backoff, timeout, stuck-job reaper)
  - First emails: password-reset links (replacing temporary passwords) and invites;
    then notification emails with per-user preferences and an optional daily digest
- Calendar view
- Gantt / Timeline view
- Public boards
- OAuth (Google, GitHub login)
- Mobile app
- Recurring cards
- Card dependencies / blocking relationships
- Integrations (Slack, webhooks)
- Multiple file storage backends (S3, etc.)

---



## Database Schema



### users

```sql
CREATE TABLE users (
  id          TEXT PRIMARY KEY,  -- UUID
  email       TEXT UNIQUE NOT NULL,
  name        TEXT NOT NULL,
  password    TEXT NOT NULL,     -- bcrypt hash
  avatar_color TEXT NOT NULL DEFAULT '#6366f1',
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL
);

-- 0002_add_user_role.sql: instance-wide role (first registered user is admin
-- when FIRST_USER_IS_ADMIN=true). Workspace permissions stay in workspace_members.role.
ALTER TABLE users ADD COLUMN role TEXT NOT NULL DEFAULT 'member' CHECK(role IN ('admin','member'));

-- 0003_add_user_deactivated_at.sql: NULL = active, otherwise Unix ms of deactivation.
ALTER TABLE users ADD COLUMN deactivated_at INTEGER;
```

### instance_settings

```sql
-- 0004_add_instance_settings.sql: single row (id = 1), created on the first change.
-- NULL column = use the env default (registration_enabled → REGISTRATION_ENABLED).
CREATE TABLE instance_settings (
  id                   INTEGER PRIMARY KEY CHECK (id = 1),
  registration_enabled INTEGER CHECK (registration_enabled IN (0, 1)),
  updated_at           INTEGER NOT NULL
);
```



### workspaces

```sql
CREATE TABLE workspaces (
  id         TEXT PRIMARY KEY,
  name       TEXT NOT NULL,
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
```



### workspace_members

```sql
CREATE TABLE workspace_members (
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role         TEXT NOT NULL CHECK(role IN ('admin','member','viewer')),
  joined_at    INTEGER NOT NULL,
  PRIMARY KEY (workspace_id, user_id)
);
```



### boards

```sql
CREATE TABLE boards (
  id           TEXT PRIMARY KEY,
  workspace_id TEXT REFERENCES workspaces(id) ON DELETE SET NULL, -- NULL once workspace is deleted
  name         TEXT NOT NULL,
  archived     INTEGER NOT NULL DEFAULT 0,
  created_by   TEXT NOT NULL REFERENCES users(id),
  created_at   INTEGER NOT NULL,
  updated_at   INTEGER NOT NULL
);
```



### lists

```sql
CREATE TABLE lists (
  id         TEXT PRIMARY KEY,
  board_id   TEXT NOT NULL REFERENCES boards(id),
  name       TEXT NOT NULL,
  position   REAL NOT NULL,   -- fractional indexing for ordering
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
```



### cards

```sql
CREATE TABLE cards (
  id          TEXT PRIMARY KEY,
  list_id     TEXT NOT NULL REFERENCES lists(id) ON DELETE CASCADE,
  board_id    TEXT NOT NULL REFERENCES boards(id),
  title       TEXT NOT NULL,
  description TEXT,
  position    REAL NOT NULL,  -- fractional indexing
  due_date    INTEGER,
  created_by  TEXT NOT NULL REFERENCES users(id),
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL
);
```



### card_assignees

```sql
CREATE TABLE card_assignees (
  card_id TEXT NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (card_id, user_id)
);
```



### labels

```sql
CREATE TABLE labels (
  id       TEXT PRIMARY KEY,
  board_id TEXT NOT NULL REFERENCES boards(id),
  name     TEXT NOT NULL,
  color    TEXT NOT NULL
);
```



### card_labels

```sql
CREATE TABLE card_labels (
  card_id  TEXT NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
  label_id TEXT NOT NULL REFERENCES labels(id) ON DELETE CASCADE,
  PRIMARY KEY (card_id, label_id)
);
```



### attachments

```sql
CREATE TABLE attachments (
  id          TEXT PRIMARY KEY,
  card_id     TEXT NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
  filename    TEXT NOT NULL,
  stored_path TEXT NOT NULL,
  size_bytes  INTEGER NOT NULL,
  uploaded_by TEXT NOT NULL REFERENCES users(id),
  uploaded_at INTEGER NOT NULL
);
```



### time_entries

```sql
CREATE TABLE time_entries (
  id          TEXT PRIMARY KEY,
  card_id     TEXT NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
  user_id     TEXT NOT NULL REFERENCES users(id),
  minutes     INTEGER NOT NULL,
  description TEXT,
  logged_at   INTEGER NOT NULL
);
```



### comments

```sql
CREATE TABLE comments (
  id         TEXT PRIMARY KEY,
  card_id    TEXT NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
  user_id    TEXT NOT NULL REFERENCES users(id),
  body       TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
```



### activity_log

```sql
CREATE TABLE activity_log (
  id         TEXT PRIMARY KEY,
  card_id    TEXT REFERENCES cards(id) ON DELETE SET NULL,
  board_id   TEXT REFERENCES boards(id),
  user_id    TEXT NOT NULL REFERENCES users(id),
  action     TEXT NOT NULL,  -- e.g. "moved_card", "added_attachment"
  payload    TEXT,           -- JSON string with context
  created_at INTEGER NOT NULL
);
```



### notifications

```sql
CREATE TABLE notifications (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type       TEXT NOT NULL,
  payload    TEXT NOT NULL,  -- JSON
  read       INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
```



### refresh_tokens

```sql
CREATE TABLE refresh_tokens (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
```



### Indexes

Every foreign key not already covered by a primary key is indexed (see
`backend/src/db/migrations/0001_initial.sql`). Notable composite/unique indexes:

```sql
CREATE INDEX idx_lists_board_id ON lists(board_id, position);
CREATE INDEX idx_cards_list_id ON cards(list_id, position);
CREATE INDEX idx_comments_card_id ON comments(card_id, created_at);
CREATE INDEX idx_activity_log_card_id ON activity_log(card_id, created_at);
CREATE INDEX idx_activity_log_board_id ON activity_log(board_id, created_at);
CREATE INDEX idx_notifications_user_id ON notifications(user_id, created_at);
CREATE UNIQUE INDEX idx_refresh_tokens_token_hash ON refresh_tokens(token_hash);
```

---



## API Routes



### Auth

```
POST   /api/auth/register
POST   /api/auth/login
POST   /api/auth/logout
POST   /api/auth/refresh
GET    /api/auth/registration  -- public: {open} so the UI can hide sign-up when closed
GET    /api/auth/me
POST   /api/auth/password   -- {current_password, new_password} → 204; signs out other sessions
```

- Refresh cookie: `refresh_token=<refresh_tokens.id>.<64-hex secret>`; `HttpOnly; Secure; SameSite=Strict; Path=/api/auth`.
  Only a bcrypt hash of the secret is stored; the id locates the row. Tokens rotate on every refresh.
- Login: max 10 attempts per IP per 15 min. Register: max 5 per IP per hour (429 when exceeded).
- Register returns 403 when registration is disabled (admin setting, else `REGISTRATION_ENABLED`)
  and at least one user exists.
- Deactivated users: login → 403 (after password check), refresh → 401, access tokens and WS → 401.



### Workspaces

```
GET    /api/workspaces
POST   /api/workspaces
PATCH  /api/workspaces/:id
DELETE /api/workspaces/:id
- Archives all boards in the workspace first
- Then hard deletes the workspace and its members
- Requires admin role

GET    /api/workspaces/:id/members
POST   /api/workspaces/:id/members/invite
GET    /api/workspaces/:id/members/candidates?q=
- Invite autocomplete: up to 10 active non-members matching name/email
- Requires workspace admin AND instance admin (it reveals who has an account)
DELETE /api/workspaces/:id/members/:userId
PATCH  /api/workspaces/:id/members/:userId/role
```



### Boards

```
GET    /api/workspaces/:workspaceId/boards
POST   /api/workspaces/:workspaceId/boards
GET    /api/boards/:id
PATCH  /api/boards/:id
DELETE /api/boards/:id
```



### Lists

```
GET    /api/boards/:boardId/lists
POST   /api/boards/:boardId/lists      -- Admin
PATCH  /api/lists/:id                 -- Admin
DELETE /api/lists/:id                 -- Admin
PATCH  /api/lists/:id/position        -- Admin
```



### Cards

```
GET    /api/lists/:listId/cards
POST   /api/lists/:listId/cards       -- Member+
GET    /api/cards/:id
PATCH  /api/cards/:id                 -- Member+
DELETE /api/cards/:id                 -- Admin
PATCH  /api/cards/:id/move            -- Member+; change list + position
POST   /api/cards/:id/assignees       -- Member+
DELETE /api/cards/:id/assignees/:userId
POST   /api/cards/:id/labels          -- Member+ (attach existing board label)
DELETE /api/cards/:id/labels/:labelId
```



### Attachments

```
POST   /api/cards/:id/attachments
GET    /api/attachments/:id/download
DELETE /api/attachments/:id
```



### Time Entries

```
GET    /api/cards/:id/time-entries
POST   /api/cards/:id/time-entries
DELETE /api/time-entries/:id
```



### Comments

```
GET    /api/cards/:id/comments
POST   /api/cards/:id/comments        -- Member+
PATCH  /api/comments/:id              -- author only
DELETE /api/comments/:id              -- author or workspace Admin
```



### Labels

```
GET    /api/boards/:boardId/labels
POST   /api/boards/:boardId/labels    -- Admin
PATCH  /api/labels/:id                -- Admin
DELETE /api/labels/:id                -- Admin
```



### Notifications

```
GET    /api/notifications
PATCH  /api/notifications/:id/read
POST   /api/notifications/read-all
```



### Admin

```
GET    /api/admin/info
GET    /api/admin/storage
GET    /api/admin/settings                   -- {registration_enabled}
PATCH  /api/admin/settings                   -- {registration_enabled: bool}; takes effect immediately
GET    /api/admin/users                      -- all users + workspace_count, deactivated_at
POST   /api/admin/users                      -- {email, name} → {user, temporary_password}
PATCH  /api/admin/users/:id/role             -- {role: admin|member}
POST   /api/admin/users/:id/reset-password   -- → {temporary_password}; revokes sessions
POST   /api/admin/users/:id/deactivate       -- blocks login, revokes sessions
POST   /api/admin/users/:id/reactivate
```

- All require instance admin (403 otherwise). An admin cannot change their own role,
  deactivate themselves, or reset their own password (use `POST /api/auth/password`),
  so at least one active admin always remains.
- Temporary passwords are 16 random alphanumeric characters, returned once and never logged.



### WebSocket

```
WS     /ws        Sec-WebSocket-Protocol: zeroboard.v1, bearer.<jwt>
```

The access token is offered as a subprotocol (never in the URL); the server echoes
`zeroboard.v1`. Handshake errors: 403 cross-origin `Origin`, 401 missing/invalid token,
400 `zeroboard.v1` not offered, 429 more than 10 connections for the user.
The server closes the socket with code `4401` when the token expires (client refreshes
and reconnects) and `1008` when a client sends more than 30 messages per 10 seconds.

---



## WebSocket Event Protocol

All events are JSON. Every event has:

```json
{ "type": "EVENT_TYPE", "payload": { ... } }
```



### Server → Client Events

```
CARD_CREATED       { card }
CARD_UPDATED       { card }
CARD_DELETED       { cardId, listId }
CARD_MOVED         { cardId, fromListId, toListId, position }
LIST_CREATED       { list }
LIST_UPDATED       { list }
LIST_DELETED       { listId }
LIST_REORDERED     { listId, position }
MEMBER_JOINED      { user, boardId }
MEMBER_LEFT        { userId, boardId }
PRESENCE_UPDATE    { boardId, activeUsers: [userId] }
NOTIFICATION       { notification }
```



### Client → Server Events

```
JOIN_BOARD         { boardId }
LEAVE_BOARD        { boardId }
```

---



## File Structure

```
zeroboard/
├── backend/
│   ├── src/
│   │   ├── main.rs
│   │   ├── config.rs
│   │   ├── db/
│   │   │   ├── mod.rs
│   │   │   └── migrations/
│   │   ├── models/
│   │   ├── handlers/
│   │   │   ├── auth.rs
│   │   │   ├── workspaces.rs
│   │   │   ├── boards.rs
│   │   │   ├── lists.rs
│   │   │   ├── cards.rs
│   │   │   ├── attachments.rs
│   │   │   ├── time_entries.rs
│   │   │   ├── comments.rs
│   │   │   ├── notifications.rs
│   │   │   └── admin.rs
│   │   ├── ws/
│   │   │   ├── mod.rs
│   │   │   └── events.rs
│   │   ├── auth/
│   │   │   └── jwt.rs
│   │   └── errors.rs
│   ├── Cargo.toml
│   └── build.rs          ← triggers frontend build, copies to assets/
├── frontend/
│   ├── src/
│   │   ├── lib/
│   │   │   ├── api.ts
│   │   │   ├── ws.ts
│   │   │   ├── stores/
│   │   │   └── components/
│   │   ├── routes/
│   │   │   ├── +layout.svelte
│   │   │   ├── login/
│   │   │   ├── register/
│   │   │   └── [workspace]/
│   │   │       └── [board]/
│   │   └── app.html
│   ├── package.json
│   └── vite.config.ts
├── .cursor/
│   └── rules/
│       ├── 00-project-overview.mdc
│       ├── 01-backend-rust.mdc
│       ├── 02-frontend-svelte.mdc
│       ├── 03-database.mdc
│       ├── 04-websockets.mdc
│       └── 05-security.mdc
├── SPEC.md               ← this file
├── README.md
├── .env.example
└── Makefile
```

---



## Environment Variables (.env.example)

```env
# Server
PORT=3000
HOST=0.0.0.0

# Security
JWT_SECRET=change-this-to-a-long-random-string
JWT_EXPIRY_MINUTES=15
REFRESH_TOKEN_EXPIRY_DAYS=30

# Database
DATABASE_URL=sqlite://backend/data/zeroboard.db

# Storage
ATTACHMENTS_DIR=data/attachments
MAX_ATTACHMENT_SIZE_MB=25

# App
APP_NAME=ZeroBoard
FIRST_USER_IS_ADMIN=true
REGISTRATION_ENABLED=true   # default for the Admin → Users "Public sign-up" toggle (first account always allowed)
```

---



## Definition of Done — V1

The app is considered v1-complete when:

1. A fresh binary dropped on a Ubuntu VPS starts with no other dependencies
2. First user registers and becomes admin
3. Can invite 2–4 teammates by email (they register via invite link)
4. Can create a board, add lists, add cards, drag cards between lists — all synced live to other open browsers
5. Can open a card and: add assignees, set due date, add labels, attach a file, log time, leave a comment
6. List view works and is sortable
7. Notifications appear in the bell when assigned to a card
8. Binary RAM usage stays under 80MB with 5 concurrent users
9. All API routes return proper error messages (not 500s) for bad input
10. README has working install instructions

---



## Performance Targets

- Binary size: < 30MB
- Startup time: < 500ms
- RAM at idle (5 users): < 80MB
- WebSocket message latency: < 50ms on local network
- SQLite WAL mode enabled from first migration


## Known Limitations (V1)
- Boards archived via workspace deletion are unreachable through 
  the API. Recovery requires direct database access. 
  A future admin panel endpoint will list all archived boards.
- Rate limiting uses the socket address only. Behind a reverse proxy 
  (Nginx), all clients share one limit. Trusted proxy support is a 
  post-v1 addition.
- GET /api/workspaces does not include the caller's role. 
  Fetch /api/workspaces/:id/members to get role information.
- Duplicate assignee/label additions return 400 instead of 409. 
  AppError has no Conflict variant in v1.

  