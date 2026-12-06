# Deploying Oculon Studio to your own VPS

Target: **one Ubuntu 24.04 LTS VPS in a Canadian data centre** (e.g. OVHcloud Beauharnois, DigitalOcean/Vultr Toronto).
Start with **4 vCPU · 8 GB RAM · 160 GB disk** (plenty for launch; resize to 16 GB later if needed). Everything runs in Docker; only Caddy is exposed to the internet.

```
Internet ─▶ Caddy (80/443, HTTPS) ─▶ web (Next.js) ─▶ PgBouncer ─▶ Postgres + pgvector
                                       │                 ▲
                                       └─▶ agents (FastAPI) ─┘     Redis (queues, pub/sub, rate limits)
Postgres WAL + nightly backups ─▶ pgBackRest ─▶ Backblaze B2 / Cloudflare R2 (off-site, encrypted)
```

## Before you start

You need:
- **A server**: Ubuntu 24.04 (or Debian 12), Canadian data centre, 8 GB RAM, 50 GB+ disk, **static IP**.
  - Google Cloud: region `northamerica-northeast2` (Toronto) or `-northeast1` (Montréal), machine `e2-standard-2`,
    boot disk 50 GB, tick **Allow HTTP traffic** and **Allow HTTPS traffic**, and under VPC network → IP addresses
    **reserve** (promote) the VM's external IP so it never changes.
- **DNS**: at your domain registrar, two **A records** pointing to the server's IP: `@` (oculonstudio.com) and `www`.
- **Backblaze B2** (backups): a private bucket in the Toronto region (`ca-east-006`) and an application key for it.
- **Resend** (email): add the domain, add the DNS records Resend shows, create an API key.
- Optional: an **Anthropic API key** for the website chat.

## 1. Prepare the server (as root, once)

Open the server's terminal (Google Cloud: VM instances → **SSH**; DigitalOcean: Droplet → Access → Launch Droplet Console) and paste:

```bash
curl -fsSL https://raw.githubusercontent.com/NigelNoori/OculonStudio/main/infra/scripts/bootstrap.sh | sudo bash
```

It updates the system, turns on automatic security updates, adds swap, installs Docker, creates the `deploy` user,
opens only SSH/HTTP/HTTPS, turns off password and root SSH logins, downloads the code to `/opt/oculon`, and prints
the values for GitHub (`VPS_HOST`, `VPS_USER`, `VPS_SSH_KEY`). Add those as repository **secrets** in
GitHub → Settings → Secrets and variables → Actions.

## 2. Settings (as deploy, once)

```bash
sudo -iu deploy
cd /opt/oculon/infra && ./scripts/setup-env.sh
```

Generates every password and key, asks for Resend, Anthropic and Backblaze, and writes `infra/.env` (private, never
committed). **Save the backup passphrase it prints in your password manager.**

## 3. First start (as deploy, once)

```bash
./scripts/first-start.sh
```

Checks the domain points here, builds and starts everything, creates the database tables, asks for the two admin
passwords, starts nightly backups, and confirms `https://oculonstudio.com` is live (HTTPS certificates are automatic).

Then turn on automatic deploys: as the deploy user, run the install line at the top of
`infra/scripts/auto-deploy.sh`. From then on every push to `main` goes live within about 10 minutes
(`infra/scripts/deploy.sh`: update code → build → migrate → restart → health check).

> Docker publishes ports past UFW. That's why only Caddy has `ports:` in `infra/docker-compose.yml`; Postgres,
> PgBouncer and Redis are reachable **only** on the internal Docker network.

## 4. Backups (required)

`first-start.sh` adds the nightly job (03:15) for you:

```
15 3 * * *  /opt/oculon/infra/scripts/backup.sh >> /var/log/oculon-backup.log 2>&1
```

- WAL is archived continuously (`archive_timeout = 60s`) → point-in-time recovery.
- Full backup Sundays, differential the other days. Retention: 4 full, 7 diff (see `infra/pgbackrest/pgbackrest.conf`).
- Backups are AES-256 encrypted before upload. **Store `BACKUP_ENCRYPTION_PASSPHRASE` in your password manager** — without it backups are unreadable.
- Practise a restore every quarter: see [RESTORE.md](./RESTORE.md).

## 5. Monitoring

- **Uptime Kuma** is included: `ssh -L 3001:localhost:3001 deploy@VPS` then open http://localhost:3001 and add a check for `https://YOUR_DOMAIN/api/health`.
- Add **Sentry** (`SENTRY_DSN`) for app errors, and optionally Netdata or Prometheus + Grafana (`postgres_exporter`, `node_exporter`) for server metrics.

## 6. CI/CD

**Automatic deploys:** the server checks `main` every 5 minutes with `infra/scripts/auto-deploy.sh` (a cron job for the deploy user; the install line is at the top of that script) and runs `infra/scripts/deploy.sh` when there's a new commit. Its log is `~/oculon-deploy.log`. `.github/workflows/deploy.yml` test-builds the web and agents images; it only deploys over SSH if the repository variable `DEPLOY_VIA_SSH` is `true`.

Only for SSH deploys: repository secrets `VPS_HOST`, `VPS_USER` (deploy), `VPS_SSH_KEY` (printed by `bootstrap.sh`) and the variable `DEPLOY_VIA_SSH=true`.

## 7. Scaling later

1. Move Postgres to its own VPS (same region) and add a streaming **standby/read replica** (`max_wal_senders` is already set).
2. Run more `web` / `agents` containers behind Caddy; switch the rate limiter to Redis (`src/lib/rate-limit.ts`).
3. Retune `infra/postgres/postgresql.conf` for the new RAM (shared_buffers ≈ 25%, effective_cache_size ≈ 75%).
