# Bookshelf

Track the books you own, have read and want to read.

```bash
npm install
npm run dev
```

Needs Node 22.13 or later. Your books are stored in `server/bookshelf.db`, a SQLite database made from `server/db.json` the first time the app starts. Run the tests with `npm test`.

For an always-on home server, see [deploy/README.md](deploy/README.md). To run a built copy yourself: `npm run build`, then `NODE_ENV=production npm start` (port 3001, or set `PORT`; `DB_FILE` sets where data is kept).

## Stop and start the app

Stopping the app does not affect your library.

**On the home server**, the app runs as a service. Stop it with:

```bash
sudo systemctl stop acme-bookshelf
```

It stays stopped until you start it again or the server restarts:

```bash
sudo systemctl start acme-bookshelf
```

To check whether it is running:

```bash
systemctl status acme-bookshelf --no-pager
```

To keep it from starting when the server restarts, run `sudo systemctl disable acme-bookshelf`. Undo that with `enable` in place of `disable`; upgrading also turns it back on.

**On a development computer**, press `Ctrl+C` in the terminal where `npm run dev` is running.

## Backups

The home server saves a complete copy of the library every day, including deleted books. That does not help if the server's disk is lost, so have a Mac fetch a copy every day too. On the Mac, in a copy of this repository:

```bash
./scripts/setup-mac-backups.sh
```

If the name `bookshelf.local` does not work, give the server's IP address: `./scripts/setup-mac-backups.sh http://192.168.1.50`. More about backups, and how to restore one: [deploy/README.md](deploy/README.md#backups).

## Upgrade to a new version

Your library and your `.env` settings are kept.

### On the home server

Close any open Bookshelf tabs, including on phones. Then, in the app's folder on the server:

```bash
./scripts/upgrade.sh
```

It shows what is new and asks before doing anything. Then it backs up the library to `~/bookshelf-backups`, gets the new version, builds and restarts the app, and checks that no books went missing. It asks for your password when it needs it, so do not run it with `sudo`.

If something is not right, it stops and says what to do. If the app does not start, see why with `journalctl -u acme-bookshelf -n 50`. New versions sometimes add settings: compare your `.env` with `.env.example`.

These copies are kept until you delete them. To go back to one, see [Restore a backup](deploy/README.md#restore-a-backup).

### On a development computer

Use Admin → Export to save a copy of your library, stop the app, then:

```bash
git pull --ff-only origin main
```

```bash
npm install
```

```bash
npm run dev
```

## Scan a shelf from your phone

1. Copy `.env.example` to `.env` and fill it in. Restart the app.
2. Connect your phone to the same network and open the "Network" address that `npm run dev` prints, or your server's address.
3. Open **Scan**, photograph 20 to 30 books at a time, check the list and add them.

The app has no login, so run it only on a network you trust. How it works: [docs/design/shelf-scan.md](docs/design/shelf-scan.md).

## Import and export

Admin → Import adds to your library. It never removes a book or changes details you have already set.

---

# React + Vite

This template provides a minimal setup to get React working in Vite with HMR and some ESLint rules.

Currently, two official plugins are available:

- [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react) uses [Babel](https://babeljs.io/) (or [oxc](https://oxc.rs) when used in [rolldown-vite](https://vite.dev/guide/rolldown)) for Fast Refresh
- [@vitejs/plugin-react-swc](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react-swc) uses [SWC](https://swc.rs/) for Fast Refresh

## React Compiler

The React Compiler is not enabled on this template because of its impact on dev & build performances. To add it, see [this documentation](https://react.dev/learn/react-compiler/installation).

## Expanding the ESLint configuration

If you are developing a production application, we recommend using TypeScript with type-aware lint rules enabled. Check out the [TS template](https://github.com/vitejs/vite/tree/main/packages/create-vite/template-react-ts) for information on how to integrate TypeScript and [`typescript-eslint`](https://typescript-eslint.io) in your project.
