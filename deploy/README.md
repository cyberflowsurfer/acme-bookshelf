# Running Acme Bookshelf in a UTM VM

One Node process serves both the app and its API on port 80, as a systemd service
that starts with the VM and restarts if it crashes.

**Keep this on a trusted home network.** The app has no login: anyone who can reach
it can read and change the library. Do not forward a router port to it.

## 1. Create the VM

1. Download Ubuntu Server 24.04 LTS: the ARM64 image for an Apple Silicon Mac, AMD64 for Intel.
2. In UTM: **+ > Virtualize > Linux**, and choose the image. 2 CPU cores, 2 GB of RAM
   (4 GB is more comfortable) and a 20 GB disk are enough. Name the VM `bookshelf`.
3. Before starting it, open the VM's settings, **Network**, and set the mode to
   **Bridged**, with the interface your Mac uses for the network. In the default
   Shared mode, other computers generally cannot reach the VM.
4. Install Ubuntu. Set the server's name to `bookshelf` and tick **Install OpenSSH server**.
   Eject the installer image afterwards.

Bridging over Wi-Fi can need extra configuration; Ethernet is more dependable. If the
VM gets no address, check that macOS allows UTM to use the network.

## 2. Install the app

In the VM, as your normal user:

```bash
git clone https://github.com/cyberflowsurfer/acme-bookshelf.git
```

```bash
cd acme-bookshelf && sudo ./deploy/install.sh
```

The script prints the addresses to open, normally `http://bookshelf.local`. If a
computer cannot resolve `.local` names, use the IP address, and reserve that address
for the VM in your router's DHCP settings so it does not change.

## 3. Bring over your current library

The first install starts from the `server/db.json` committed in the repository. To add
books from another copy, use Admin > Export there and Admin > Import on the VM.

## 4. Set up shelf scanning (optional)

In the VM, from the checkout, create the settings file and fill it in:

```bash
cp -n .env.example .env && chmod 600 .env && nano .env
```

```bash
sudo systemctl restart acme-bookshelf
```

Anyone on your network can then scan, which uses your API credit.

## 5. Keep it available

The VM only runs while the Mac is awake and UTM is running:

- **Sleep:** in System Settings > Energy (or Battery > Options), prevent automatic
  sleeping when the display is off. A laptop also has to stay open and plugged in.
- **Start the VM at login:** in Terminal, check that this starts the VM:

  ```bash
  /Applications/UTM.app/Contents/MacOS/utmctl start bookshelf --hide
  ```

  Then put it in an Automator application (**Run Shell Script**), with `sleep 20` on
  the line before it, and add that application under System Settings > General > Login Items.
  macOS may ask once for permission to control UTM.
- **After a power cut:** turn on "Start up automatically after a power failure" if your
  Mac offers it. Login items run only after someone logs in.

Restart the Mac once and check that the app comes back.

## Everyday commands (in the VM)

To update to the latest version, see [Upgrade to a new version](../README.md#upgrade-to-a-new-version).
To stop or start the app, see [Stop and start the app](../README.md#stop-and-start-the-app).

See the logs:

```bash
journalctl -u acme-bookshelf -n 50
```

Back up the library. Run this on another computer, so that the copy is not on the VM:

```bash
curl -f http://bookshelf.local/api/data -o bookshelf-$(date +%F).json
```

`scripts/upgrade.sh` also saves a copy on the VM before each upgrade. There are no other automatic backups. To add missing books back from a copy, use Admin > Import.

## Where the library is kept

The library is a SQLite database, `/var/lib/acme-bookshelf/bookshelf.db`. Deleted books can be
restored under Admin for a year.

The first start after updating from the older JSON storage moves `db.json` into the database,
checks that nothing was lost, and keeps the old file as `db.json.migrated-<date>`.

If the database is missing or damaged, the server stops with an error instead of starting an
empty library. To replace the library with a backup, or start again from one:

```bash
sudo systemctl stop acme-bookshelf
```

```bash
sudo mv /var/lib/acme-bookshelf/bookshelf.db ~/bookshelf-old.db
```

For a `.db` backup made by `scripts/upgrade.sh`:

```bash
sudo install -o "$USER" -m 640 YOUR_BACKUP.db /var/lib/acme-bookshelf/bookshelf.db
```

Or for a `.json` backup:

```bash
sudo install -o "$USER" -m 640 YOUR_BACKUP.json /var/lib/acme-bookshelf/db.json
```

Then:

```bash
sudo systemctl start acme-bookshelf
```

Versions from before the database cannot read it. Before going back to one, save a copy with the
`curl` command above, and put it at `/var/lib/acme-bookshelf/db.json` before starting the old version.
