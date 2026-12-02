# ZeroBoard

> Real-time Kanban + List project management for small teams.  
> Single binary. No Docker Required. No Postgres. No Redis. Just drop it and run.

---

## Why ZeroBoard?

Most self-hosted PM tools need Docker Compose, PostgreSQL, Redis, and a VPS with 2GB+ RAM.  
ZeroBoard runs as **one binary** on a **$5/mo VPS** and uses less than **80MB of RAM**.

---

## Quick Start

### Option A — Single Binary (Recommended)

```bash
# Download the latest binary
curl -LO https://github.com/LogicLayerBD/zeroboard/releases/latest/download/zeroboard-linux-x86_64
curl -LO https://github.com/LogicLayerBD/zeroboard/releases/latest/download/zeroboard-linux-x86_64.sha256
sha256sum -c zeroboard-linux-x86_64.sha256
mv zeroboard-linux-x86_64 zeroboard && chmod +x zeroboard

# Configure
cp .env.example .env
# Edit .env — at minimum, change JWT_SECRET

# Run
./zeroboard
```

Open `http://localhost:3000` — the first user to register becomes admin.

### Option B — Docker

Even in Docker, ZeroBoard runs as a single container with no external dependencies.

```bash
# Build the binary and image (on Linux x86_64 — the binary is copied into the image as-is)
make docker-build

# Configure
cp .env.example .env
# Edit .env — at minimum, change JWT_SECRET

# Persistent data dir, owned by the container's non-root user (UID 1000)
mkdir -p data/attachments && sudo chown -R 1000:1000 data

# Run
docker compose up -d
```

The SQLite database and attachments live in `./data` on the host.

> **Note:** The Docker image must be built on Linux x86_64. 
> On Mac or Windows, build on your VPS directly or use a CI pipeline.

---



## Features (v1)

- **Kanban view** — drag-and-drop cards between lists, real-time synced
- **List view** — sortable table view of all cards on a board
- **Card details** — description (Markdown), assignees, due dates, labels, file attachments, time tracking, comments
- **Real-time collaboration** — changes appear instantly for all team members
- **Multi-workspace** — separate workspaces with member roles (Admin, Member, Viewer)
- **Presence indicators** — see who's viewing the same board
- **In-app notifications** — assignment and due date alerts

---



## Tech Stack


| Layer      | Technology                        |
| ---------- | --------------------------------- |
| Backend    | Rust + Axum + Tokio               |
| Frontend   | Svelte 5 + Tailwind CSS           |
| Database   | SQLite (WAL mode)                 |
| Real-time  | WebSockets                        |
| Deployment | Single binary (frontend embedded) |


---



## Self-Hosting



### Requirements

- Linux x86_64 with glibc 2.35+ for the release binary (Ubuntu 22.04+, Debian 12+);
  older distributions can build from source
- 512MB RAM minimum
- 1GB disk space (for attachments)



### Environment Variables

See `.env.example` for all options. Required:

- `JWT_SECRET` — long random string (generate with `openssl rand -hex 32`)
- `DATABASE_URL` — defaults to `sqlite://data/zeroboard.db`

Public sign-up can be switched off any time with the **Public sign-up** toggle in
**Admin → Users** (no restart). Admins then add people with **Add a user**, which shows a one-time
temporary password. `REGISTRATION_ENABLED=false` sets the default before the toggle is first used;
the first (admin) account can always register.



### Reverse Proxy (Nginx)

```nginx
server {
    listen 443 ssl;
    server_name yourboard.example.com;

    location / {
        proxy_pass http://localhost:3000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";  # required for WebSockets
        proxy_set_header Host $host;
    }
}
```



### Systemd Service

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

Save it as `/etc/systemd/system/zeroboard.service`, then:

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now zeroboard
```

### Logs

```bash
journalctl -u zeroboard -f          # follow live
journalctl -u zeroboard --since 1h  # last hour
```

### Upgrading

Database migrations run automatically on startup.

If the service runs straight from the git checkout (its `WorkingDirectory` holds `.env`,
`data/` and the repo), one command does everything:

```bash
make deploy
```

It refuses to run with local changes, takes a `pre-deploy` backup (older backups are never
deleted), pulls with `--ff-only`, builds, restarts the service, and waits for `/ready`. On
failure it prints recent logs and the exact rollback command. `SKIP_BACKUP=1 make deploy`
skips the backup; `SERVICE=name` targets a differently named unit.

If the binary is installed elsewhere:

```bash
# From source
git pull && make release
sudo install -m 755 backend/target/release/zeroboard /opt/zeroboard/zeroboard.new
sudo mv /opt/zeroboard/zeroboard.new /opt/zeroboard/zeroboard
sudo systemctl restart zeroboard
```

Copying to `.new` and renaming swaps the binary atomically; copying straight over the running binary fails with "Text file busy".

### Backup & Restore

Run both scripts from the install directory (the one holding `.env` and `data/`).
If you use a downloaded binary, point them at it with `ZEROBOARD_BIN=./zeroboard`.

```bash
# Database snapshot + attachments → backups/zeroboard-YYYYMMDD-HHMMSS.tar.gz
# Safe while the server is running; deletes archives older than KEEP_DAYS (default 14).
scripts/backup.sh

# Keep every archive (useful for occasional manual backups)
KEEP_DAYS=0 scripts/backup.sh

# Stops the service, archives the current data as zeroboard-pre-restore-*.tar.gz,
# restores the archive, and starts the service again.
scripts/restore.sh backups/zeroboard-20260101-030000.tar.gz
```

Nightly backups with cron (`crontab -e` as the service user):

```cron
0 3 * * * cd /opt/zeroboard && ZEROBOARD_BIN=./zeroboard scripts/backup.sh >> backups/backup.log 2>&1
```

Archives are only as safe as the disk they're on — copy `backups/` to another machine regularly.
For a database-only snapshot, the binary also supports `zeroboard backup --output file.db`.

---



## Building from Source

```bash
# Requirements: Rust 1.75+, Node.js 22.17+
git clone https://github.com/LogicLayerBD/zeroboard
cd zeroboard
make setup
make release
```

---

## Releasing

1. Bump `version` in `backend/Cargo.toml` (then `cargo update -p zeroboard`) and
   `frontend/package.json` (`npm version X.Y.Z --no-git-tag-version`).
2. Add a `## [X.Y.Z] - YYYY-MM-DD` section to `CHANGELOG.md`.
3. Commit, then tag and push:

```bash
git tag -a vX.Y.Z -m "ZeroBoard vX.Y.Z"
git push origin main vX.Y.Z
```

The `Release` workflow checks that the tag matches `Cargo.toml`, runs all tests, builds the
Linux binary and publishes a GitHub release with the binary, its `.sha256` and the
changelog section as notes.

---



## License

MIT © LogicLayer