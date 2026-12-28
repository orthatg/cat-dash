# Running Cat Dash on a Synology NAS (Container Manager)

Target: DS420j (Realtek RTD1296, ARM64, 1 GB RAM), DSM 7.2 or later with
**Container Manager** installed from Package Center. The image is built on an Apple
Silicon Mac and imported. It is never built on the NAS, which has too little RAM.

The container runs the backend, which also serves the built dashboard at `/`. History
(SQLite) and login tokens live in a NAS shared folder mounted at `/data`.

## 1. Build the image on the Mac

You need a container runtime on the Mac: Docker Desktop, OrbStack or Colima, any of
them provides `docker buildx`. From the repo root:

```bash
docker buildx build --platform linux/arm64 --provenance=false -t cat-dash:latest --load .
```

A quick local check before exporting it:

```bash
docker run --rm -p 8000:8000 cat-dash:latest
```

Open http://localhost:8000. With no logins set, every device shows "not configured".
Press Ctrl-C to stop it.

## 2. Export it

```bash
docker save cat-dash:latest | gzip > cat-dash.tar.gz
```

Git ignores `*.tar.gz`, so the export can stay in the repo folder.

## 3. Set up the project folder on the NAS

In **File Station**, create the folder `docker/cat-dash` (Container Manager makes the
`docker` shared folder on first launch), with a `data` folder inside it.

Upload two files into `docker/cat-dash`:

- `deploy/docker-compose.yml`
- `deploy/.env.example`, renamed to `.env`, with the logins and passwords filled in

The folder then looks like this (yours may be on another volume, such as `/volume3`):

```
/volume1/docker/cat-dash/
├── docker-compose.yml
├── .env      ← passwords: keep only here, never in git
└── data/     ← cat_dash.sqlite3, litterrobot_tokens.json, petlibro_token.txt
```

Lock `.env` down: right-click → **Properties** → **Permission**, and leave only your
admin account (and `administrators`) with access.

## 4. Import the image

**Container Manager → Image → Add → Add from file**, pick `cat-dash.tar.gz`. It shows
up as `cat-dash:latest`.

## 5. Create the project

**Container Manager → Project → Create**:

- Project name: `cat-dash`
- Path: `/docker/cat-dash`
- Source: **Use existing docker-compose.yml**

Skip the Web Station portal page, then **Done**. Container Manager starts the container.
It restarts with the NAS (`restart: unless-stopped`).

Open `http://192.168.0.42:8000`. Logs: **Container → cat-dash → Log**. The container
shows as *healthy* once `/api/health` answers.

## Deploying with one command

Once the project from steps 3 to 5 exists, updates can go out from the Mac with:

```bash
deploy/push-to-nas.sh
```

It builds the image and streams it to the NAS over SSH. Then it loads the image,
recreates the container with `docker compose up -d`, removes the image it replaced, and
waits for `/api/health`. If the NAS's `docker-compose.yml` differs from the repo's, it shows
the diff and asks before replacing it, keeping the old one as `docker-compose.yml.bak`. So
edit the repo's copy, not the NAS's. `.env` and `data/` are never touched. It deploys whatever is checked out,
and its build step names the commit and says if there are uncommitted changes.

One-time setup:

1. **Turn on SSH in DSM:** Control Panel → Terminal & SNMP → **Enable SSH service**
   (port 22). Only accounts in the `administrators` group can log in.
2. **Add the NAS to `~/.ssh/config` on the Mac**, using your NAS account name:

   ```
   Host cat-dash-nas
     HostName 192.168.0.42
     User your-nas-account
   ```

3. **Optional, use a key instead of your password for SSH:** run
   `ssh-copy-id cat-dash-nas` once. DSM accepts keys after you turn on
   **User Home** (Control Panel → User & Group → Advanced). Without that, SSH asks for
   your password once per deploy.

4. **Optional, stop typing the NAS password:** save it in the Mac's Keychain once. This
   asks for the password without showing it:

   ```bash
   security add-generic-password -U -s cat-dash-nas -a "$USER" -w
   ```

   The script then uses it for SSH and `sudo`. Anything running as you on this Mac can read
   it too. Run the command again after changing the password; to go back to typing it, run
   `security delete-generic-password -s cat-dash-nas`.

Without step 4 the script asks for your NAS password, for `sudo`. Docker on DSM only runs as
root, and this way nothing on the NAS needs permanent changes. The script looks for
`docker/cat-dash` on every volume. To use another host or folder, set `NAS_SSH`, `NAS_DIR` or `NAS_URL` (see the top of the script).

## Updating by hand

1. On the Mac: rebuild and export (steps 1 and 2).
2. **Project → cat-dash → Action → Stop**.
3. **Image**: delete the old `cat-dash:latest`, then import the new file (step 4).
4. **Project → cat-dash → Action → Build**: this recreates the container from the new
   image. `data/` and `.env` are kept.

After changing only `.env`, **Stop** then **Build** is enough: a plain restart does not
reread the env file.

## Notes

- **Network.** The project uses a normal bridge network. The container reaches the
  Whisker and Petlibro clouds and the Roomba (local MQTT, port 8883) through the NAS, so
  the Roomba only needs to be reachable from the NAS. If DSM's firewall is on, allow
  TCP 8000 in. If port 8000 is taken on the NAS, change the left side of `"8000:8000"`.
- **Roomba allows one local connection.** Stop Cat Dash on the Mac before
  starting it on the NAS, or the two will fight over the robot.
- **Petlibro.** Logging in from the NAS can sign the phone app out, the same as on the
  Mac. Use the shared second account if you have one.
- **Memory.** `mem_limit: 384m` caps the container. If the log shows a warning that the
  kernel does not support memory limits, the cap is ignored but everything else works.
- **Moving history from the Mac.** Stop the project, copy `backend/data/cat_dash.sqlite3`
  from the Mac into `docker/cat-dash/data/`, then start it. Don't copy the token files;
  the NAS logs in fresh.
- **Passwords** come only from `.env`: there is no Keychain in the container, so
  `cat-dash-secrets` does nothing there.
