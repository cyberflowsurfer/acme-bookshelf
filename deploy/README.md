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

The first install starts from the `server/db.json` committed in the repository. If the
copy on your Mac is newer, run this on the Mac, from its checkout:

```bash
scp server/db.json YOUR_VM_USER@bookshelf.local:/tmp/db.json
```

Then in the VM (this replaces the VM's library):

```bash
sudo cp /tmp/db.json /var/lib/acme-bookshelf/db.json && sudo systemctl restart acme-bookshelf
```

Close any open Bookshelf tabs first, and reopen them afterwards. To add to the VM's
library instead of replacing it, use Admin > Export on the Mac and Admin > Import on the VM.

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

Update to the latest version, keeping your data:

```bash
git pull && sudo ./deploy/install.sh
```

See the logs:

```bash
journalctl -u acme-bookshelf -n 50
```

Back up the library:

```bash
sudo cp /var/lib/acme-bookshelf/db.json ~/bookshelf-$(date +%F).json
```
