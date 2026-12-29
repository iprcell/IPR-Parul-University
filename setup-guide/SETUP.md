# IPR Portal: Setup and Update Guide

![The whole journey: 9 steps, in order](images/roadmap.svg)

For **Windows**, **macOS** and **Linux**. Follow the steps **in order**. Tick each box when it is done, and do not move on while a box is empty.

> **Never write passwords or secrets into this guide, into GitHub, into chat or into screenshots.**
> This folder is for your computer only. Do not commit it.

**Choose your computer.** Wherever you see ▶ 🪟 Windows, ▶ 🍎 macOS or ▶ 🐧 Linux, click your own and ignore the other two.

## Contents

- [ ] [Step 1: Sign in to Google](#step1)
- [ ] [Step 2: Get the project from GitHub](#step2)
- [ ] [Step 3: Install the software](#step3)
- [ ] [Step 4: Set up the virus scanner (ClamAV)](#step4)
- [ ] [Step 5: Create the database](#step5)
- [ ] [Step 6: Create the mail app password](#step6)
- [ ] [Step 7: Secrets, settings and first administrator](#step7)
- [ ] [Step 8: Run the project](#step8)
- [ ] [Step 9: Publish changes and update the server](#step9)
- [When something fails](#failures)
- [Appendix: build a new server from zero](#appendix)

![How the parts of the portal connect](images/parts.svg)

---

<a id="step1"></a>

## Step 1: Sign in to Google

![Step 1: Sign in with the IPR Cell mail](images/step1.svg)

1. Ask the **university administration** for the password of `iprcell@paruluniversity.ac.in`.
2. Open Google Chrome and go to https://accounts.google.com
3. Sign in as `iprcell@paruluniversity.ac.in`.
4. If Google asks for a verification code, get it from the person who holds the IPR Cell phone.

This is the mail account the portal sends from. You need it again in Step 6.

**Before you continue**

- [ ] I got the password from the administration (I did not write it down in a file)
- [ ] I can open the mailbox of `iprcell@paruluniversity.ac.in`

[Next: Step 2 →](#step2)

---

<a id="step2"></a>

## Step 2: Get the project from GitHub

![Step 2: Download the code](images/step2.svg)

Project address: https://github.com/nipun-25/IPR-Parul-University

First install **Git**, which downloads the project.

<details data-os="windows">
<summary>🪟 Windows</summary>

Download and install from https://git-scm.com/download/win (keep the default choices). Then open **PowerShell**.

</details>

<details data-os="mac">
<summary>🍎 macOS</summary>

Open **Terminal** and run this. If Git is missing, a window offers to install it.

```bash
git --version
```

</details>

<details data-os="linux">
<summary>🐧 Linux (Ubuntu or Debian)</summary>

```bash
sudo apt update && sudo apt install -y git curl
```

</details>

Now download the project (same on all three):

```bash
git clone https://github.com/nipun-25/IPR-Parul-University.git
```

```bash
cd IPR-Parul-University
```

**All later commands are run inside this `IPR-Parul-University` folder.**

To **upload** changes later (Step 9) you also need your own GitHub account, and the repository owner (`nipun-25`) must add it as a collaborator.

**Before you continue**

- [ ] The folder `IPR-Parul-University` exists and my terminal is inside it

[← Step 1](#step1) · [Next: Step 3 →](#step3)

---

<a id="step3"></a>

## Step 3: Install the software

![Step 3: Install the software](images/step3.svg)

| Software | Version | What it is for |
|---|---|---|
| Node.js | 20.10 or newer (24 is used on the server) | runs the website and the API |
| pnpm | **8.15.6** exactly | installs the code libraries |
| PostgreSQL | 14 or newer | the database |
| ClamAV | latest | checks uploaded files for viruses (Step 4) |

**ClamAV and PostgreSQL do not come with the code.** `git clone` and `pnpm install` never install them.

<details data-os="windows">
<summary>🪟 Windows</summary>

1. Node.js: install the LTS version from https://nodejs.org
2. PostgreSQL: install from https://www.postgresql.org/download/windows/ and **remember the password you set for `postgres`** and the port (normally 5432).
3. Close PowerShell, open it again, go back into the project folder, then run:

```powershell
npm install -g pnpm@8.15.6
```

</details>

<details data-os="mac">
<summary>🍎 macOS</summary>

1. Node.js: install the LTS version from https://nodejs.org
2. Install Homebrew by following https://brew.sh
3. Then run:

```bash
sudo npm install -g pnpm@8.15.6
```

```bash
brew install postgresql@17 clamav
```

```bash
brew services start postgresql@17
```

</details>

<details data-os="linux">
<summary>🐧 Linux (Ubuntu or Debian)</summary>

```bash
curl -fsSL https://deb.nodesource.com/setup_24.x | sudo -E bash -
```

```bash
sudo apt install -y nodejs postgresql clamav clamav-daemon netcat-openbsd openssl
```

```bash
sudo npm install -g pnpm@8.15.6
```

</details>

Then, on all three, install the code libraries:

```bash
pnpm install --frozen-lockfile
```

```bash
pnpm --filter @ipr/shared run build
```

You do not install libraries one by one; `pnpm install` gets all of them.

**Before you continue**

- [ ] `node --version` shows 20.10 or newer
- [ ] `pnpm --version` shows 8.15.6
- [ ] Both commands above finished without errors

[← Step 2](#step2) · [Next: Step 4 →](#step4)

---

<a id="step4"></a>

## Step 4: Set up the virus scanner (ClamAV)

![Step 4: Virus scanner. Without it, every upload is refused](images/step4.svg)

The portal looks for ClamAV at `127.0.0.1:3310`. Without it the portal starts, but **every file upload is refused**.

<details data-os="windows">
<summary>🪟 Windows</summary>

1. Download the Windows `.zip` from https://www.clamav.net/downloads and extract it so that `C:\ClamAV\clamd.exe` exists.
2. Create the folder `C:\ClamAV\db`.
3. Create the file `C:\ClamAV\freshclam.conf` containing:

```text
DatabaseDirectory C:\ClamAV\db
DatabaseMirror database.clamav.net
UpdateLogFile C:\ClamAV\freshclam.log
```

4. Create the file `C:\ClamAV\clamd.conf` containing:

```text
DatabaseDirectory C:\ClamAV\db
TCPSocket 3310
TCPAddr 127.0.0.1
StreamMaxLength 50M
MaxFileSize 50M
LogFile C:\ClamAV\clamd.log
```

5. Download the virus definitions:

```powershell
& C:\ClamAV\freshclam.exe --config-file=C:\ClamAV\freshclam.conf
```

6. Start the scanner in its own PowerShell window and leave it open:

```powershell
& C:\ClamAV\clamd.exe --config-file=C:\ClamAV\clamd.conf --foreground
```

</details>

<details data-os="mac">
<summary>🍎 macOS</summary>

Paste this whole block to write the two settings files:

```bash
C="$(brew --prefix)/etc/clamav"
D="$(brew --prefix)/var/lib/clamav"
mkdir -p "$C" "$D"
printf 'DatabaseDirectory %s\nDatabaseMirror database.clamav.net\n' "$D" > "$C/freshclam.conf"
printf 'DatabaseDirectory %s\nTCPSocket 3310\nTCPAddr 127.0.0.1\nStreamMaxLength 50M\nMaxFileSize 50M\n' "$D" > "$C/clamd.conf"
```

Download the virus definitions:

```bash
freshclam --config-file="$(brew --prefix)/etc/clamav/freshclam.conf"
```

Start the scanner in its own Terminal window and leave it open:

```bash
"$(brew --prefix)/sbin/clamd" --config-file="$(brew --prefix)/etc/clamav/clamd.conf" --foreground
```

</details>

<details data-os="linux">
<summary>🐧 Linux (Ubuntu or Debian)</summary>

Paste the whole block. It makes the scanner listen on port 3310 and start with the computer.

```bash
sudo mkdir -p /etc/systemd/system/clamav-daemon.socket.d
printf '[Socket]\nListenStream=127.0.0.1:3310\n' | sudo tee /etc/systemd/system/clamav-daemon.socket.d/tcp.conf
sudo sed -i '/^StreamMaxLength\|^MaxFileSize/d' /etc/clamav/clamd.conf
printf 'StreamMaxLength 50M\nMaxFileSize 50M\n' | sudo tee -a /etc/clamav/clamd.conf
sudo systemctl daemon-reload
sudo systemctl enable clamav-freshclam clamav-daemon
sudo systemctl restart clamav-freshclam clamav-daemon.socket clamav-daemon
```

The first download takes a few minutes. Then this must answer `PONG`:

```bash
echo PING | timeout 60 nc 127.0.0.1 3310
```

</details>

**Before you continue**

- [ ] The virus definitions downloaded
- [ ] The scanner is running (it takes about a minute to load)

[← Step 3](#step3) · [Next: Step 5 →](#step5)

---

<a id="step5"></a>

## Step 5: Create the database

![Step 5: Create the database, only once](images/step5.svg)

Do this **once, on an empty database**. If a file fails, delete the database, fix the cause and start this step again.

<details data-os="windows">
<summary>🪟 Windows</summary>

Run these in one PowerShell window. Change `19` to your PostgreSQL version.

```powershell
$psql = "C:\Program Files\PostgreSQL\19\bin\psql.exe"
```

```powershell
$env:PGPASSWORD = Read-Host "postgres password"
```

```powershell
$env:PGCLIENTENCODING = "UTF8"
```

```powershell
& $psql -h localhost -p 5432 -U postgres -c "CREATE DATABASE ipr_local_dev"
```

Paste the whole block to build all the tables:

```powershell
foreach ($f in Get-ChildItem packages\backend\migrations\*.sql | Sort-Object Name) {
  $extra = @()
  if (-not (Select-String -Path $f.FullName -Pattern '^BEGIN;' -Quiet)) { $extra = @('--single-transaction') }
  Write-Host "== $($f.Name)"
  & $psql -h localhost -p 5432 -U postgres -d ipr_local_dev -q -v ON_ERROR_STOP=1 $extra -f $f.FullName
  if ($LASTEXITCODE -ne 0) { Write-Host "FAILED: $($f.Name)"; break }
}
```

To open the database later:

```powershell
& $psql -h localhost -p 5432 -U postgres -d ipr_local_dev
```

</details>

<details data-os="mac">
<summary>🍎 macOS</summary>

```bash
"$(brew --prefix postgresql@17)/bin/psql" -d postgres -c "CREATE DATABASE ipr_local_dev"
```

Paste the whole block to build all the tables:

```bash
for f in packages/backend/migrations/*.sql; do
  echo "== $f"
  opt=""; grep -q '^BEGIN;' "$f" || opt="--single-transaction"
  "$(brew --prefix postgresql@17)/bin/psql" -d ipr_local_dev -q -v ON_ERROR_STOP=1 $opt -f "$f" || { echo "FAILED: $f"; break; }
done
```

To open the database later:

```bash
"$(brew --prefix postgresql@17)/bin/psql" -d ipr_local_dev
```

</details>

<details data-os="linux">
<summary>🐧 Linux (Ubuntu or Debian)</summary>

```bash
sudo -u postgres createdb ipr_local_dev
```

Paste the whole block to build all the tables:

```bash
for f in packages/backend/migrations/*.sql; do
  echo "== $f"
  opt=""; grep -q '^BEGIN;' "$f" || opt="--single-transaction"
  cat "$f" | sudo -u postgres psql -d ipr_local_dev -q -v ON_ERROR_STOP=1 $opt -f - || { echo "FAILED: $f"; break; }
done
```

To open the database later:

```bash
sudo -u postgres psql -d ipr_local_dev
```

</details>

**Before you continue**

- [ ] The last file ran and no line said `FAILED`

[← Step 4](#step4) · [Next: Step 6 →](#step6)

---

<a id="step6"></a>

## Step 6: Create the mail app password

![Step 6: Google app password in four moves](images/step6.svg)

The portal needs a Google **App Password**. It is **not** the normal login password.

1. Sign in at https://myaccount.google.com as `iprcell@paruluniversity.ac.in`.
2. Open **Security** and turn on **2-Step Verification**, using a phone the IPR Cell controls.
3. Open https://myaccount.google.com/apppasswords, type the name `IPR Portal`, click **Create**.
4. Copy the 16 letters. Google shows them **once**. Remove the spaces: `abcd efgh ijkl mnop` becomes `abcdefghijklmnop`.

If the App Passwords page is not available, ask the university's Google Workspace administrator to allow it. If the account password is ever changed, the app password stops working and you must create a new one.

The live server already has its own app password. Creating one for your computer does not change the server.

**Before you continue**

- [ ] I have the 16 letters, without spaces, ready for Step 7

[← Step 5](#step5) · [Next: Step 7 →](#step7)

---

<a id="step7"></a>

## Step 7: Secrets, settings and first administrator

![Step 7: The same secret goes in three places](images/step7.svg)

### 7.1 Make five random values

Run this **three** times (three database passwords):

```bash
node -e "console.log(require('crypto').randomBytes(24).toString('hex'))"
```

Run this **twice** (the BFF secret and the CSRF secret):

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

All five must be different.

### 7.2 Put them into the database

Open the database (the last command of Step 5). Set the three passwords; each one is asked twice and nothing shows while you type:

```text
\password ipr_app
\password ipr_scanner
\password ipr_worker
```

![Do not skip: the database needs the BFF secret too](images/stop.svg)

Replace `PASTE_BFF_SECRET` with your BFF secret:

```sql
INSERT INTO auth_internal.system_secrets (key_name, secret_key_hex)
VALUES ('bff_assertion_key', 'PASTE_BFF_SECRET')
ON CONFLICT (key_name) DO UPDATE SET secret_key_hex = EXCLUDED.secret_key_hex;
```

Type `\q` to leave.

### 7.3 Create the API settings file

The file is `packages/backend/.env`.

<details data-os="windows">
<summary>🪟 Windows</summary>

```powershell
notepad packages\backend\.env
```

</details>

<details data-os="mac">
<summary>🍎 macOS</summary>

```bash
nano packages/backend/.env
```

Save with Ctrl+O, Enter, then Ctrl+X.

</details>

<details data-os="linux">
<summary>🐧 Linux</summary>

```bash
nano packages/backend/.env
```

Save with Ctrl+O, Enter, then Ctrl+X.

</details>

Paste this and replace the words in small letters:

```ini
NODE_ENV=development
PORT=4000
CORS_ORIGIN=http://localhost:3000
APP_BASE_URL=http://localhost:3000
TRUST_PROXY=false
LOG_LEVEL=info

DB_HOST=localhost
DB_PORT=5432
DB_NAME=ipr_local_dev
DB_USER=ipr_app
DB_PASSWORD=password_1
DB_SSL=false

SCANNER_DB_USER=ipr_scanner
SCANNER_DB_PASSWORD=password_2
WORKER_DB_USER=ipr_worker
WORKER_DB_PASSWORD=password_3

BFF_SHARED_SECRET=bff_secret
CSRF_SECRET=csrf_secret

ANTIVIRUS_ENGINE=clamav
CLAMAV_HOST=127.0.0.1
CLAMAV_PORT=3310

SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_USER=iprcell@paruluniversity.ac.in
SMTP_PASSWORD=the_16_letter_app_password
```

### 7.4 Create the website settings file

The file is `packages/frontend/.env.local` (create it the same way). The two secrets must be **exactly the same** as above.

```ini
BACKEND_INTERNAL_URL=http://localhost:4000
NEXT_PUBLIC_BACKEND_URL=http://localhost:4000
BFF_SHARED_SECRET=bff_secret
CSRF_SECRET=csrf_secret
NEXT_PUBLIC_IPR_CELL_EMAIL=iprcell@paruluniversity.ac.in
```

### 7.5 Create the first administrator

Registration only creates students and faculty, so the first administrator is added by hand.

```bash
cd packages/backend
```

Use a password of at least 12 characters (it is visible as you type):

```bash
node -e "const rl=require('readline').createInterface({input:process.stdin,output:process.stdout});rl.question('Password: ',async p=>{rl.close();console.log(await require('argon2').hash(p,{type:2,memoryCost:65536,timeCost:3,parallelism:4}))})"
```

```bash
cd ../..
```

Copy the whole line that starts with `$argon2id$`. Open the database again and run this with your email (small letters), name and that line:

```sql
WITH u AS (
  INSERT INTO public.portal_users (email, full_name, roles)
  VALUES ('your.name@paruluniversity.ac.in', 'Your Name', ARRAY['Administrator'])
  RETURNING id
)
INSERT INTO auth_internal.user_credentials (user_id, password_hash)
SELECT id, 'PASTE_HASH' FROM u;
```

Type `\q` to leave, then close that terminal window.

**Before you continue**

- [ ] Both settings files exist
- [ ] The BFF secret is the same in **three** places: both files and the database
- [ ] The administrator was created (`INSERT 0 1`)

[← Step 6](#step6) · [Next: Step 8 →](#step8)

---

<a id="step8"></a>

## Step 8: Run the project

![Step 8: Three terminal windows](images/step8.svg)

Keep the virus scanner running (Step 4; on Linux it already runs by itself). Open two more terminals **inside the project folder**.

API window:

```bash
pnpm --filter @ipr/backend run dev
```

Website window:

```bash
pnpm --filter @ipr/frontend run dev
```

The API window should show the database connections, `Antivirus engine reachable` and `API started`. Open http://localhost:3000 and sign in with your administrator account.

Check that mail works:

```bash
cd packages/backend
```

```bash
pnpm exec tsx src/scripts/test-email.ts
```

```bash
cd ../..
```

Inside the portal, as Administrator: add the **institutes**, fill in the **Patent Agent** details and signature, then create the other accounts under **Users**.

To stop the project, press Ctrl+C in each window.

**Before you continue**

- [ ] The sign-in page opens and I can sign in
- [ ] The mail test succeeded
- [ ] A file upload works

[← Step 7](#step7) · [Next: Step 9 →](#step9)

---

<a id="step9"></a>

## Step 9: Publish changes and update the server

![Step 9: The path of a change from your PC to the live website](images/step9.svg)

Live website: https://iprcell.paruluniversity.ac.in

### 9.1 Check your change on your computer

```bash
pnpm run typecheck
```

```bash
pnpm run lint
```

```bash
pnpm test
```

### 9.2 Send it to GitHub

Make a branch (change the name):

```bash
git switch -c my-change
```

```bash
git status
```

Check the list. It must **not** contain `.env` files, passwords, database copies or this `setup-guide` folder.

```bash
git add -A
```

```bash
git commit -m "Describe what you changed"
```

```bash
git push -u origin my-change
```

Open the link that is printed, create the **pull request**, wait until the checks are green, then **merge**. Afterwards:

```bash
git switch main
```

```bash
git pull --ff-only
```

### 9.3 Log in to the server

Ask the university IT team for the **server username, server address and password**. They are not written here on purpose. You must be on a network that is allowed to reach the server. The same command works in PowerShell and in Terminal:

```text
ssh USERNAME@SERVER_ADDRESS
```

The password does not show while you type. Type `exit` to leave.

### 9.4 Update, one command at a time

![Stop at the first error](images/stop-error.svg)

**All commands below run on the server**, after `ssh`.

**1.** Back up first:

```bash
sudo /usr/local/sbin/ipr-backup
```

**2.** Note the current version. **Write down the short code it prints**; you need it to go back.

```bash
sudo -u ipr git -C /srv/ipr/app rev-parse --short HEAD
```

**3.** Get the new code:

```bash
sudo -u ipr git -C /srv/ipr/app pull --ff-only
```

**4.** See whether there are new database files. Replace `OLD` with the code from command 2:

```bash
sudo -u ipr git -C /srv/ipr/app diff --name-only OLD HEAD -- packages/backend/migrations
```

**5.** Only if command 4 listed a file: run each **new** file once, in number order. Replace `FILE_NAME.sql`:

```bash
sudo cat /srv/ipr/app/packages/backend/migrations/FILE_NAME.sql | sudo -u postgres psql -d ipr_portal -v ON_ERROR_STOP=1
```

It should end with `COMMIT`. If the file has no `BEGIN;` line, add `--single-transaction` at the end of the command.

**6.** Stop the website (visitors cannot use it until command 8):

```bash
sudo systemctl stop ipr-frontend
```

**7.** Build. This takes a few minutes:

```bash
sudo -u ipr -H bash -c 'cd /srv/ipr/app && pnpm install --frozen-lockfile && pnpm --filter @ipr/shared run build && pnpm --filter @ipr/backend run build && pnpm --filter @ipr/frontend run build'
```

**8.** Start again:

```bash
sudo systemctl restart ipr-backend ipr-frontend
```

**9.** Check. Both lines must say `active`:

```bash
systemctl is-active ipr-frontend ipr-backend
```

```bash
curl -s -o /dev/null -w "website %{http_code}\n" https://iprcell.paruluniversity.ac.in/login
```

It should print `website 200`. Then open the website, sign in, and try what you changed.

**Update finished when**

- [ ] I made the backup and wrote down the old version code
- [ ] New database files (if any) ended with `COMMIT`
- [ ] Both services say `active` and the website prints 200
- [ ] I signed in on the live website

---

<a id="failures"></a>

## When something fails

![If something fails: read the log first](images/failures.svg)

All commands are for the **server**. Click the problem you see.

<details>
<summary>Website or API is not "active" (failed / activating)</summary>

Read the log. The last lines say why.

```bash
sudo journalctl -u ipr-frontend -n 50 --no-pager
```

```bash
sudo journalctl -u ipr-backend -n 50 --no-pager
```

For the website, check that the build is complete. If this file is missing, run commands 7 and 8 again.

```bash
sudo ls /srv/ipr/app/packages/frontend/.next/BUILD_ID
```

```bash
sudo systemctl restart ipr-backend ipr-frontend
```

</details>

<details>
<summary>git pull fails: "local changes would be overwritten" or "not possible to fast-forward"</summary>

Someone changed files directly on the server. Look first:

```bash
sudo -u ipr git -C /srv/ipr/app status
```

Set those changes aside (they are kept, not deleted), then pull again:

```bash
sudo -u ipr git -C /srv/ipr/app stash
```

If it still fails, stop and ask the developer.

</details>

<details>
<summary>git pull fails: "could not resolve host" or it hangs</summary>

The server cannot reach GitHub. Test it; if this fails too, ask university IT.

```bash
curl -I https://github.com
```

</details>

<details>
<summary>Database file: "Permission denied"</summary>

The `postgres` user cannot read the app folder. Use the form with `sudo cat`:

```bash
sudo cat /srv/ipr/app/packages/backend/migrations/FILE_NAME.sql | sudo -u postgres psql -d ipr_portal -v ON_ERROR_STOP=1
```

</details>

<details>
<summary>Database file: "No such file or directory"</summary>

The new code is not on the server. Check that the pull request was merged, run command 3 again, then list the files:

```bash
sudo ls /srv/ipr/app/packages/backend/migrations
```

</details>

<details>
<summary>Database file: "already exists" or another ERROR</summary>

"already exists" usually means that file was run before. **Do not delete anything and do not run other files again.** Copy the whole output and ask the developer.

</details>

<details>
<summary>The build fails</summary>

Check free disk and memory:

```bash
df -h /
```

```bash
free -h
```

Run command 7 again and read the **first** error. If you cannot fix it, go back to the old version (last item in this list).

</details>

<details>
<summary>The browser shows "502 Bad Gateway"</summary>

nginx is running but the website or API is not.

```bash
systemctl is-active nginx ipr-frontend ipr-backend
```

```bash
sudo tail -n 30 /var/log/nginx/error.log
```

```bash
sudo systemctl restart ipr-backend ipr-frontend
```

</details>

<details>
<summary>The website does not open at all</summary>

```bash
sudo nginx -t
```

```bash
sudo systemctl restart nginx
```

```bash
sudo ufw status
```

Type the address with `https://`. Plain `http://` may be blocked by the university network.

</details>

<details>
<summary>Browser warns about the certificate</summary>

```bash
sudo certbot certificates
```

```bash
sudo certbot renew
```

```bash
sudo systemctl reload nginx
```

</details>

<details>
<summary>"Port already in use" in a log</summary>

See which program holds the port:

```bash
sudo ss -ltnp | grep -E ':3000|:4000'
```

```bash
sudo systemctl restart ipr-backend ipr-frontend
```

</details>

<details>
<summary>File uploads are refused</summary>

This must answer `PONG`:

```bash
echo PING | timeout 60 nc 127.0.0.1 3310
```

```bash
sudo systemctl restart clamav-daemon.socket clamav-daemon clamav-freshclam
```

```bash
sudo journalctl -u clamav-daemon -n 30 --no-pager
```

</details>

<details>
<summary>Emails do not arrive (including password reset)</summary>

```bash
sudo -u ipr -H bash -c 'cd /srv/ipr/app/packages/backend && node dist/scripts/test-email.js'
```

If it fails, create a new app password (Step 6) and put it after `SMTP_PASSWORD=`:

```bash
sudo nano /srv/ipr/app/packages/backend/.env
```

```bash
sudo systemctl restart ipr-backend
```

</details>

<details>
<summary>Sign-in says "Request assertion could not be verified"</summary>

The BFF secret differs between the two settings files and the database. Make all three the same (Step 7.2), then restart both services. Do not copy the secret into chat or email.

</details>

<details>
<summary>The disk is full</summary>

```bash
df -h /
```

```bash
sudo du -sh /var/backups/ipr /srv/ipr/storage /var/log
```

Do not delete uploaded files in `/srv/ipr/storage`. Ask the developer or IT before removing anything.

</details>

<details>
<summary>The new version is broken: go back to the old one</summary>

Use the short code you wrote down in command 2 (replace `OLD`):

```bash
sudo -u ipr git -C /srv/ipr/app reset --keep OLD
```

Then run commands 6, 7, 8 and 9 again.

This brings back the old **code** only. It does not undo database files. Backups are in `/var/backups/ipr`; restoring one replaces newer data, so ask the developer first.

```bash
sudo ls -lh /var/backups/ipr
```

</details>

---

<a id="appendix"></a>

## Appendix: build a new server from zero

**Not needed for updates.** The live server is already set up. Use this only to rebuild on a new, empty server.

<details>
<summary>Show the full server installation (Ubuntu 24.04)</summary>

You need: SSH access with `sudo`, at least 4 CPU cores, 8 GB RAM and 40 GB disk, a domain whose DNS A record points to the server, and ports 80 and 443 open from the internet. The examples use `iprcell.paruluniversity.ac.in`; change it if yours differs.

### 2.1 Install the software

```bash
sudo apt update && sudo apt upgrade -y
```

```bash
sudo apt install -y git curl ca-certificates openssl nginx postgresql-common clamav clamav-daemon certbot
```

```bash
curl -fsSL https://deb.nodesource.com/setup_24.x | sudo -E bash -
```

```bash
sudo apt install -y nodejs
```

```bash
sudo npm install -g pnpm@8.15.6
```

```bash
sudo /usr/share/postgresql-common/pgdg/apt.postgresql.org.sh -y
```

```bash
sudo apt install -y postgresql-19
```

```bash
sudo ufw allow OpenSSH && sudo ufw allow 'Nginx Full' && sudo ufw enable
```

### 2.2 Set up ClamAV

This makes the scanner listen on `127.0.0.1:3310` and start at boot.

```bash
sudo mkdir -p /etc/systemd/system/clamav-daemon.socket.d
printf '[Socket]\nListenStream=127.0.0.1:3310\n' | sudo tee /etc/systemd/system/clamav-daemon.socket.d/tcp.conf
sudo sed -i '/^StreamMaxLength\|^MaxFileSize/d' /etc/clamav/clamd.conf
printf 'StreamMaxLength 50M\nMaxFileSize 50M\n' | sudo tee -a /etc/clamav/clamd.conf
sudo systemctl daemon-reload
sudo systemctl enable clamav-freshclam clamav-daemon
sudo systemctl restart clamav-freshclam clamav-daemon.socket clamav-daemon
```

The first definition download takes a few minutes. Then this must answer `PONG`:

```bash
echo PING | timeout 60 nc 127.0.0.1 3310
```

### 2.3 Get the code and create the database

```bash
sudo useradd --system --create-home --home-dir /srv/ipr --shell /usr/sbin/nologin ipr
sudo install -d -o ipr -g ipr -m 700 /srv/ipr/storage
sudo chmod 755 /srv/ipr
sudo -u ipr git clone https://github.com/nipun-25/IPR-Parul-University.git /srv/ipr/app
sudo -u postgres createdb ipr_portal
```

The API requires an encrypted database connection in production. Create a certificate for it:

```bash
D=/etc/postgresql/19/main
sudo openssl req -x509 -newkey rsa:2048 -nodes -days 3650 -subj "/CN=localhost" -addext "subjectAltName=DNS:localhost,IP:127.0.0.1" -keyout $D/ipr-server.key -out $D/ipr-server.crt
sudo chown postgres:postgres $D/ipr-server.key $D/ipr-server.crt
sudo chmod 600 $D/ipr-server.key
printf "ssl = on\nssl_cert_file = '%s/ipr-server.crt'\nssl_key_file = '%s/ipr-server.key'\n" $D $D | sudo tee $D/conf.d/ipr-ssl.conf
sudo install -o ipr -g ipr -m 644 $D/ipr-server.crt /srv/ipr/db-ca.crt
sudo systemctl restart postgresql
```

Run the migrations once, on the empty database:

```bash
for f in $(sudo find /srv/ipr/app/packages/backend/migrations -name '*.sql' | sort); do
  echo "== $(basename $f)"
  opt=""; sudo grep -q '^BEGIN;' "$f" || opt="--single-transaction"
  sudo cat "$f" | sudo -u postgres psql -q -d ipr_portal -v ON_ERROR_STOP=1 $opt -f - || { echo "FAILED: $f"; break; }
done
echo "finished"
```

### 2.4 Write the settings

This script generates all passwords and secrets, stores them in the database and writes both settings files. Nothing secret is printed. Change `URL`, `MAIL` and the contact lines first.

```bash
cat > /tmp/setup-env.sh <<'END'
set -euo pipefail
URL=https://iprcell.paruluniversity.ac.in
MAIL=iprcell@paruluniversity.ac.in
BACK=/srv/ipr/app/packages/backend/.env
FRONT=/srv/ipr/app/packages/frontend/.env.production.local
APP=$(openssl rand -hex 24); SCAN=$(openssl rand -hex 24); WORK=$(openssl rand -hex 24)
BFF=$(openssl rand -hex 32); CSRF=$(openssl rand -hex 32)

sudo -u postgres psql -q -v ON_ERROR_STOP=1 -d ipr_portal <<SQL
ALTER ROLE ipr_app PASSWORD '$APP';
ALTER ROLE ipr_scanner PASSWORD '$SCAN';
ALTER ROLE ipr_worker PASSWORD '$WORK';
INSERT INTO auth_internal.system_secrets (key_name, secret_key_hex) VALUES ('bff_assertion_key', '$BFF')
ON CONFLICT (key_name) DO UPDATE SET secret_key_hex = EXCLUDED.secret_key_hex;
SQL

sudo -u ipr tee $BACK >/dev/null <<ENV
NODE_ENV=production
PORT=4000
CORS_ORIGIN=$URL
APP_BASE_URL=$URL
TRUST_PROXY=loopback
LOG_LEVEL=info
DB_HOST=localhost
DB_PORT=5432
DB_NAME=ipr_portal
DB_USER=ipr_app
DB_PASSWORD=$APP
DB_SSL=true
DB_SSL_CA_PATH=/srv/ipr/db-ca.crt
SCANNER_DB_USER=ipr_scanner
SCANNER_DB_PASSWORD=$SCAN
WORKER_DB_USER=ipr_worker
WORKER_DB_PASSWORD=$WORK
BFF_SHARED_SECRET=$BFF
CSRF_SECRET=$CSRF
STORAGE_ROOT=/srv/ipr/storage
ANTIVIRUS_ENGINE=clamav
CLAMAV_HOST=127.0.0.1
CLAMAV_PORT=3310
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_USER=$MAIL
SMTP_PASSWORD=not-configured-yet
ENV

sudo -u ipr tee $FRONT >/dev/null <<ENV
BACKEND_INTERNAL_URL=http://127.0.0.1:4000
NEXT_PUBLIC_BACKEND_URL=$URL
BFF_SHARED_SECRET=$BFF
CSRF_SECRET=$CSRF
NEXT_PUBLIC_IPR_CELL_ADDRESS=Central IPR Cell Office, Parul University, Vadodara, Gujarat
NEXT_PUBLIC_IPR_CELL_PHONE=+91 XXXXXXXXXX
NEXT_PUBLIC_IPR_CELL_EMAIL=$MAIL
ENV

sudo chmod 600 $BACK $FRONT
echo "settings written"
END
bash /tmp/setup-env.sh && rm /tmp/setup-env.sh
```

Add the mail app password (Step 6): replace `not-configured-yet`, without spaces or quotes, then save with Ctrl+O, Enter, Ctrl+X.

```bash
sudo nano /srv/ipr/app/packages/backend/.env
```

### 2.5 Build, check mail, create the administrator

```bash
sudo -u ipr -H bash -c 'cd /srv/ipr/app && pnpm install --frozen-lockfile && pnpm --filter @ipr/shared run build && pnpm --filter @ipr/backend run build && pnpm --filter @ipr/frontend run build'
```

```bash
sudo -u ipr -H bash -c 'cd /srv/ipr/app/packages/backend && node dist/scripts/test-email.js'
```

```bash
cat > /tmp/make-admin.sh <<'EOF'
set -euo pipefail
read -rp "Admin email: " EMAIL
read -rp "Full name: " NAME
read -rsp "Password (at least 12 characters): " PASS; echo
[ ${#PASS} -ge 12 ] || { echo "Password too short"; exit 1; }
EMAIL=$(echo "$EMAIL" | tr 'A-Z' 'a-z')
HASH=$(printf '%s' "$PASS" | sudo -u ipr bash -c 'cd /srv/ipr/app/packages/backend && node -e "const a=require(\"argon2\");a.hash(require(\"fs\").readFileSync(0,\"utf8\"),{type:a.argon2id,memoryCost:65536,timeCost:3,parallelism:4}).then(h=>process.stdout.write(h))"')
sudo -u postgres psql -d ipr_portal -v ON_ERROR_STOP=1 -v email="$EMAIL" -v name="$NAME" <<SQL
WITH u AS (
  INSERT INTO public.portal_users (email, full_name, roles) VALUES (:'email', :'name', ARRAY['Administrator']) RETURNING id
)
INSERT INTO auth_internal.user_credentials (user_id, password_hash) SELECT id, '$HASH' FROM u;
SQL
echo "Administrator created."
EOF
bash /tmp/make-admin.sh; rm /tmp/make-admin.sh
```

### 2.6 Run the apps as services

```bash
cat > /tmp/setup-services.sh <<'END'
set -euo pipefail
NODE=$(command -v node)
write_unit() {
  sudo tee /etc/systemd/system/$1.service >/dev/null <<UNIT
[Unit]
Description=$2
After=network-online.target postgresql.service clamav-daemon.socket
Wants=network-online.target

[Service]
User=ipr
Group=ipr
WorkingDirectory=$3
Environment=NODE_ENV=production
ExecStart=$NODE $4
Restart=always
RestartSec=5
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=full

[Install]
WantedBy=multi-user.target
UNIT
}
write_unit ipr-backend "IPR Portal API" /srv/ipr/app/packages/backend "dist/server.js"
write_unit ipr-frontend "IPR Portal web" /srv/ipr/app/packages/frontend "node_modules/next/dist/bin/next start -H 127.0.0.1 -p 3000"
sudo systemctl daemon-reload
sudo systemctl enable ipr-backend ipr-frontend
sudo systemctl restart ipr-backend ipr-frontend
sleep 15
systemctl is-active ipr-backend ipr-frontend
curl -s -o /dev/null -w "backend health %{http_code}\n" http://127.0.0.1:4000/health
curl -s -o /dev/null -w "website %{http_code}\n" http://127.0.0.1:3000/login
END
bash /tmp/setup-services.sh; rm /tmp/setup-services.sh
```

### 2.7 nginx and HTTPS

First, serve port 80 so Let's Encrypt can check the domain:

```bash
sudo mkdir -p /var/www/letsencrypt
sudo tee /etc/nginx/sites-available/ipr-portal >/dev/null <<'NGINX'
server {
    listen 80 default_server;
    listen [::]:80 default_server;
    server_name _;
    location /.well-known/acme-challenge/ { root /var/www/letsencrypt; }
    location / { return 301 https://$host$request_uri; }
}
NGINX
sudo ln -sfn /etc/nginx/sites-available/ipr-portal /etc/nginx/sites-enabled/ipr-portal
sudo rm -f /etc/nginx/sites-enabled/default
sudo nginx -t && sudo systemctl reload nginx
```

Get the certificate. Running this accepts the Let's Encrypt terms of service.

```bash
sudo certbot certonly --webroot -w /var/www/letsencrypt -d iprcell.paruluniversity.ac.in --agree-tos --no-eff-email -m iprcell@paruluniversity.ac.in
```

Add the HTTPS site and automatic reload after renewal:

```bash
sudo tee -a /etc/nginx/sites-available/ipr-portal >/dev/null <<'NGINX'
server {
    listen 443 ssl default_server;
    listen [::]:443 ssl default_server;
    server_name _;
    server_tokens off;
    ssl_certificate /etc/letsencrypt/live/iprcell.paruluniversity.ac.in/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/iprcell.paruluniversity.ac.in/privkey.pem;
    ssl_protocols TLSv1.2 TLSv1.3;
    client_max_body_size 75M;

    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $remote_addr;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_read_timeout 300s;

    location /api/v1/ { proxy_pass http://127.0.0.1:4000; }
    location / { proxy_pass http://127.0.0.1:3000; }
}
NGINX
sudo mkdir -p /etc/letsencrypt/renewal-hooks/deploy
printf '#!/bin/sh\nsystemctl reload nginx\n' | sudo tee /etc/letsencrypt/renewal-hooks/deploy/reload-nginx.sh >/dev/null
sudo chmod 755 /etc/letsencrypt/renewal-hooks/deploy/reload-nginx.sh
sudo nginx -t && sudo systemctl reload nginx
sudo certbot renew --dry-run
```

Open `https://iprcell.paruluniversity.ac.in/login` and sign in.

### 2.8 Nightly backups

```bash
sudo tee /usr/local/sbin/ipr-backup >/dev/null <<'BACKUP'
#!/bin/bash
set -euo pipefail
umask 077
DIR=/var/backups/ipr
STAMP=$(date +%Y%m%d-%H%M)
mkdir -p "$DIR"
cd /
runuser -u postgres -- pg_dump -Fc ipr_portal > "$DIR/db-$STAMP.dump"
runuser -u postgres -- pg_dumpall --roles-only > "$DIR/roles-$STAMP.sql"
tar -C /srv/ipr -czf "$DIR/files-$STAMP.tar.gz" storage
tar -C / -czf "$DIR/settings-$STAMP.tar.gz" \
  srv/ipr/app/packages/backend/.env \
  srv/ipr/app/packages/frontend/.env.production.local \
  srv/ipr/db-ca.crt \
  etc/postgresql/19/main/ipr-server.crt \
  etc/postgresql/19/main/ipr-server.key
find "$DIR" -type f -mtime +14 -delete
echo "backup $STAMP done"
BACKUP
sudo chmod 700 /usr/local/sbin/ipr-backup
echo "30 2 * * * root /usr/local/sbin/ipr-backup" | sudo tee /etc/cron.d/ipr-backup >/dev/null
sudo /usr/local/sbin/ipr-backup
```

Also copy `/var/backups/ipr` to another machine. The backups contain passwords and keys, so keep them private.

</details>
