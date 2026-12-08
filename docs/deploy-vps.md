# Installing Super Gestion - HR on the VPS (https://hr.nexusrajan.com/&lt;tenant&gt;)

Each organisation (tenant) logs in at its own address:

| Organisation code | Login address |
|---|---|
| DEMO | https://hr.nexusrajan.com/demo |
| ACME | https://hr.nexusrajan.com/acme |

The organisation field on that page is pre-filled and locked. After logout, or when the session expires, users come back to their own address. The generic `/login` page, where the organisation is typed by hand, still works.

**Architecture**

```
Internet ──443──▶ Nginx (on the VPS) ──▶ 127.0.0.1:19008 web ──▶ api ──▶ postgres / redis
                                                                  (Docker project "s3-gestion", own network and volumes)
```

**Isolation rules.** Nothing below stops, changes or reuses any existing container, network or volume:
- Everything belongs to the Docker project `s3-gestion`, located in `/opt/sg-hr`.
- The only ports opened on the VPS are `127.0.0.1:19008` (web) and `127.0.0.1:4300` (API, used for administration). Both are reachable only from inside the VPS; the public reaches the app only through Nginx.
- Nginx gets one new site file. A `reload` applies it without interrupting your other sites.

Run every command as `root` on the VPS unless stated otherwise.

---

## 1. DNS (at your domain registrar or DNS provider)

1. Create this record:

   | Type | Name | Value | TTL |
   |---|---|---|---|
   | A | `hr` | `187.124.176.238` | 300 |

2. If your DNS is behind Cloudflare, set the record to **DNS only** (grey cloud) until the certificate in step 7 is issued.
3. Wait until the name resolves to the VPS. You can check from any machine:
   ```bash
   nslookup hr.nexusrajan.com          # must answer 187.124.176.238
   ```

## 2. Record the current state of the VPS

```bash
docker ps --format '{{.Names}}\t{{.Image}}\t{{.Ports}}' | sort > /root/containers-before.txt
cat /root/containers-before.txt
docker compose version                       # Docker Compose v2 is required
ss -ltnp | grep -E ':(19008|4300|80|443) '   # see the table below
free -h; df -h /                             # the build needs about 2 GB free RAM and 10 GB free disk
```

How to read the `ss` output:

| What you see | What it means |
|---|---|
| `:80` / `:443` held by `nginx` | Normal. This guide adds a site to that Nginx. |
| `:80` / `:443` held by `docker-proxy` | Another container (Traefik, Caddy or nginx-proxy) owns the web ports. **Stop here.** The Nginx steps below do not apply as written. |
| `:19008` or `:4300` listed | That port is taken. Pick another port (see "Changing ports" at the end). |

If Nginx is not installed yet, install it:

```bash
apt update && apt install -y nginx
```

## 3. Get the code

```bash
mkdir -p /opt && cd /opt
git clone https://github.com/sharlr/sg-hr.git sg-hr   # private repo: user = GitHub username, password = a personal access token
cd sg-hr
```

If you already cloned it earlier, update instead:

```bash
cd /opt/sg-hr && git pull
```

## 4. Secrets (`.env`)

Skip the `cat` command if `/opt/sg-hr/.env` already exists. Creating it again would change the database password and the existing database would refuse the API.

```bash
cd /opt/sg-hr
cat > .env <<EOF
PG_USER=s3admin
PG_PASSWORD=$(openssl rand -hex 24)
REDIS_PASSWORD=$(openssl rand -hex 24)
JWT_SECRET=$(openssl rand -hex 32)
PLATFORM_ADMIN_TOKEN=$(openssl rand -hex 32)
DEMO_PASSWORD=Demo@2026!
APP_VERSION=$(date +%Y%m%d%H%M%S)
EOF
chmod 600 .env
```

- Use `-hex` exactly as written. Base64 values can contain `/`, `+` or `=`, which break the database connection URL.
- Keep a copy of this file in your password manager. Without it, the existing data cannot be read.

## 5. VPS build setting

Create this file (Docker Compose loads it automatically). It builds the web image directly on the VPS:

```bash
cat > /opt/sg-hr/docker-compose.override.yml <<'EOF'
services:
  web:
    build: { context: ./web, dockerfile: Dockerfile }
EOF
```

If you created an earlier version of this file with `"19008:3000"` or `ports: !reset`, overwrite it with the one above. The web port must stay `127.0.0.1:19008` now that Nginx is in front of it.

## 6. Build and start

```bash
cd /opt/sg-hr
docker compose build              # 5–15 minutes the first time
docker compose up -d
docker compose logs -f api        # Ctrl+C to stop following
```

The first start creates the control database and the DEMO organisation, which takes 1–3 minutes. Wait until the log stops scrolling. Then check:

```bash
docker compose ps                                                             # postgres, redis and api show "healthy"
curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:19008/demo          # 200
curl -s http://127.0.0.1:19008/api/health                                     # {"status":"ok",...}
```

## 7. Nginx site and HTTPS certificate

### 7.1 Site file

```bash
cat > /etc/nginx/sites-available/hr.nexusrajan.com <<'EOF'
server {
    listen 80;
    listen [::]:80;
    server_name hr.nexusrajan.com;

    client_max_body_size 25m;          # Excel imports and document uploads

    # tenant administration API: reachable only from the VPS itself (curl to 127.0.0.1:4300)
    location /api/platform { return 404; }

    location / {
        proxy_pass http://127.0.0.1:19008;
        proxy_http_version 1.1;
        proxy_set_header Host              $host;
        proxy_set_header X-Real-IP         $remote_addr;
        proxy_set_header X-Forwarded-For   $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;   # the app marks its session cookie "Secure" when this is https
        proxy_read_timeout 300s;                      # payroll calculation and exports
    }
}
EOF
ln -s /etc/nginx/sites-available/hr.nexusrajan.com /etc/nginx/sites-enabled/
nginx -t && systemctl reload nginx
```

- `nginx -t` must say **syntax is ok** and **test is successful**. If it fails, do not reload: remove the link (`rm /etc/nginx/sites-enabled/hr.nexusrajan.com`) and send me the error.
- If your Nginx has no `sites-enabled` folder (common on RHEL-family systems), put the file in `/etc/nginx/conf.d/hr.nexusrajan.com.conf` instead.

### 7.2 Certificate (Let's Encrypt)

```bash
apt install -y certbot python3-certbot-nginx     # skip if certbot is already installed
certbot --nginx -d hr.nexusrajan.com --redirect
```

- Certbot asks for an email address and acceptance of its terms the first time.
- It adds the HTTPS block and the HTTP→HTTPS redirect to this site file only. Your other sites are untouched.
- Renewal is automatic. To check it:
  ```bash
  certbot renew --dry-run
  ```

### 7.3 Firewall

Ports 80 and 443 must be open, both in the hosting provider's panel and in `ufw` if it is active (`ufw status`):

```bash
ufw allow 80/tcp && ufw allow 443/tcp      # only if ufw is active
```

Port 19008 does **not** need to be opened.

## 8. Check the result

1. Open **https://hr.nexusrajan.com/demo** in a browser. The padlock must show, and the organisation field must read DEMO, greyed out.
2. Log in with `admin@demo.s3` / `Demo@2026!`.
3. Confirm that your other containers are unchanged. The command must print nothing:
   ```bash
   docker ps --format '{{.Names}}\t{{.Image}}\t{{.Ports}}' | grep -v '^s3-gestion' | sort | diff /root/containers-before.txt -
   ```

## 9. Creating a client organisation (tenant)

Run this on the VPS. The administration API is not reachable from the internet. Each organisation gets its own database (`s3_t_<code>`).

```bash
cd /opt/sg-hr
TOK=$(grep ^PLATFORM_ADMIN_TOKEN .env | cut -d= -f2-)
curl -s -X POST http://127.0.0.1:4300/api/platform/tenants \
  -H "x-platform-token: $TOK" -H 'content-type: application/json' \
  -d '{"code":"ACME","name":"ACME Sécurité S.A.R.L","adminEmail":"admin@acme.dj","adminPassword":"ChangeMe-2026!"}'
```

The new organisation logs in at **https://hr.nexusrajan.com/acme** with that admin account. Change the admin password at first login.

**Rules for the organisation code:**
- 2 to 31 characters: letters, digits or `_`, starting with a letter.
- Case does not matter in the URL.
- These codes are refused, because they are pages of the application: `login api dashboard admin attendance clients documents gps hr imports incidents patrols payroll planning posts recruitment reports sites`.

To list existing organisations:

```bash
curl -s http://127.0.0.1:4300/api/platform/tenants -H "x-platform-token: $TOK"
```

## 10. Updating to a new version

```bash
cd /opt/sg-hr
git pull
sed -i "s/^APP_VERSION=.*/APP_VERSION=$(date +%Y%m%d%H%M%S)/" .env
docker compose build && docker compose up -d
```

- Data lives in the Docker volumes `s3_gestion_pgdata`, `s3_gestion_files`, `s3_gestion_redis` and `s3_gestion_backups`. They survive updates and restarts.
- Database migrations run automatically at API start, for every organisation.
- **Never run `docker compose down -v`.** The `-v` flag deletes all the data.

## 11. Backups

The `backup` container dumps every database once a day into the `s3_gestion_backups` volume and keeps 14 days. Copy them off the VPS regularly:

```bash
docker run --rm -v s3_gestion_backups:/b -v /root/sg-hr-backups:/out alpine sh -c 'cp -r /b/. /out/'
```

Restore procedure: see `docs/operations.md`.

## Before real client data goes in

- Change every demo password (`*@demo.s3`). They are published in the user guide.
- If the public demo is not wanted, deactivate the DEMO users under **Utilisateurs**.

## Troubleshooting

| Symptom | Cause and fix |
|---|---|
| `502 Bad Gateway` | The app is not running or still starting. Run `docker compose ps` and `docker compose logs --tail 50 api web`. |
| Login succeeds, then you are sent straight back to the login page | Nginx is not sending `X-Forwarded-Proto`, or HTTPS is mixed with plain HTTP. Check the site file from step 7.1. |
| Certbot fails with "connection refused" or "unauthorized" | DNS does not point to the VPS yet, port 80 is closed, or Cloudflare proxying is on. |
| `413 Request Entity Too Large` on import | Raise `client_max_body_size` in the site file, then run `nginx -t && systemctl reload nginx`. |
| Port 19008 or 4300 already used on the VPS | Add to `docker-compose.override.yml`: `ports: !override ["127.0.0.1:19108:3000"]` under `web` (Docker Compose 2.24 or newer), and change `proxy_pass` to match. |
