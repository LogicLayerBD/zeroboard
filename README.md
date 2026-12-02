# ZeroBoard

Real-time Kanban + List project management for small teams.
One binary. No Docker required. No Postgres. No Redis.

---

## Why ZeroBoard?

Most self-hosted PM tools need Docker Compose, PostgreSQL, Redis, and a VPS with 2GB+ RAM.
ZeroBoard runs as **one binary** on a small VPS and uses on the order of **tens of MB of RAM** at idle.

---

## Quick Start (from source)

This is the supported install path while the project is private.

```bash
# Requirements: Rust 1.75+, Node.js 22.17+
git clone <your-repo-url> zeroboard
cd zeroboard
cp .env.example .env
# Edit .env — set JWT_SECRET (openssl rand -hex 32)
make setup
make release
./backend/target/release/zeroboard
```

Open `http://localhost:3000` — the first user to register becomes admin.

Serve over **HTTPS** for anything beyond localhost: sign-in cookies are `Secure`, so browsers drop them over plain HTTP.

### Release binary (optional)

After you publish a GitHub release, Linux x86_64 users can download the tagged asset instead of building:

```bash
curl -LO https://github.com/LogicLayerBD/zeroboard/releases/latest/download/zeroboard-linux-x86_64
curl -LO https://github.com/LogicLayerBD/zeroboard/releases/latest/download/zeroboard-linux-x86_64.sha256
sha256sum -c zeroboard-linux-x86_64.sha256
chmod +x zeroboard-linux-x86_64
# Still need a .env with JWT_SECRET — copy from .env.example in the repo
```

### Docker

```bash
# Build on Linux x86_64 (binary is copied into the image as-is)
make docker-build
cp .env.example .env   # set JWT_SECRET
mkdir -p data/attachments && sudo chown -R 1000:1000 data
docker compose up -d
```

> The Docker image must be built on Linux x86_64. On Mac or Windows, build on the VPS or in CI.

---

## Features (v1)

- **Kanban + List views** — drag-and-drop cards; live sync across browsers
- **Card details** — Markdown description and comments (toolbar + Write/Preview), assignees, due dates, labels, attachments, time tracking, created-by
- **Workspaces** — Admin / Member / Viewer roles (see role matrix below)
- **Presence** — who is on the board
- **Notifications** — assignment and due-date alerts
- **Admin panel** — users, password reset, deactivate/reactivate, public sign-up toggle, storage/server info

### Workspace roles

| | Viewer | Member | Admin |
|---|---|---|---|
| View boards / cards | ✓ | ✓ | ✓ |
| Create / update cards, move, assignees, attach labels | | ✓ | ✓ |
| Comment; edit/delete **own** comments | | ✓ | ✓ |
| Create / rename / delete / reorder columns | | | ✓ |
| Create / delete board labels; delete cards | | | ✓ |
| Delete any comment; manage workspace members | | | ✓ |

---

## Tech Stack

| Layer | Technology |
| --- | --- |
| Backend | Rust + Axum + Tokio |
| Frontend | Svelte 5 + SvelteKit 3 + Vite 8 + Tailwind (static, embedded) |
| Database | SQLite (WAL mode) |
| Real-time | WebSockets |
| Deployment | Single binary |

---

## Self-Hosting

### Requirements

- **Runtime (release binary):** Linux x86_64, glibc 2.35+ (Ubuntu 22.04+, Debian 12+)
- **Build from source:** Rust 1.75+, **Node.js 22.17+** (SvelteKit 3)
- 512MB RAM minimum
- Disk for attachments

### Environment variables

See `.env.example`. Required:

- `JWT_SECRET` — long random string (`openssl rand -hex 32`)
- `DATABASE_URL` — defaults to `sqlite://data/zeroboard.db`

Public sign-up is controlled by **Admin → Users → Public sign-up** (no restart).
`REGISTRATION_ENABLED` sets the default until an admin flips the toggle.
The first account can always register and becomes instance admin when `FIRST_USER_IS_ADMIN=true`.

### Reverse proxy (Nginx)

```nginx
server {
    listen 443 ssl;
    server_name board.example.com;

    location / {
        proxy_pass http://localhost:3000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";  # WebSockets
        proxy_set_header Host $host;
    }
}
```

### systemd

```ini
[Unit]
Description=ZeroBoard
After=network.target

[Service]
Type=simple
User=www-data
WorkingDirectory=/opt/zeroboard
EnvironmentFile=/opt/zeroboard/.env
ExecStart=/opt/zeroboard/zeroboard
Restart=on-failure

[Install]
WantedBy=multi-user.target
```

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now zeroboard
journalctl -u zeroboard -f
```

### Upgrading

Migrations run on startup.

If the service `WorkingDirectory` is the git checkout:

```bash
make deploy
```

Requires a clean tree, Node **22.17+** on the host, and builds the frontend then the binary.
`SKIP_BACKUP=1` skips the pre-deploy backup; `SERVICE=name` overrides the unit name.

Otherwise:

```bash
git pull && make release
sudo install -m 755 backend/target/release/zeroboard /opt/zeroboard/zeroboard.new
sudo mv /opt/zeroboard/zeroboard.new /opt/zeroboard/zeroboard
sudo systemctl restart zeroboard
```

### Backup & restore

From the install directory (`.env` + `data/`):

```bash
scripts/backup.sh
KEEP_DAYS=0 scripts/backup.sh   # keep every archive
scripts/restore.sh backups/zeroboard-YYYYMMDD-HHMMSS.tar.gz
```

`ZEROBOARD_BIN=./zeroboard` if the binary is not at the default path.
Database-only: `zeroboard backup --output file.db` (safe while running; do not `cp` a live WAL database).

---

## Building from Source

```bash
# Rust 1.75+, Node.js 22.17+
git clone <your-repo-url> zeroboard
cd zeroboard
make setup
make release
```

`make frontend` runs `npm ci` then the SvelteKit static build. The Rust release build embeds `frontend/dist`.

---

## Releasing (maintainers)

1. Bump `version` in `backend/Cargo.toml` and `frontend/package.json`.
2. Add a `## [X.Y.Z] - YYYY-MM-DD` section to `CHANGELOG.md`.
3. Commit, tag, push:

```bash
git tag -a vX.Y.Z -m "ZeroBoard vX.Y.Z"
git push origin main vX.Y.Z
```

The Release workflow (Ubuntu 22.04, Node 22) builds `zeroboard-linux-x86_64` and attaches it to the GitHub release with a checksum and changelog notes.

---

## License

MIT — see [LICENSE](LICENSE). The repository may remain private until you choose to publish it.
