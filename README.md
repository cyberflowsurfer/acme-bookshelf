# Bookshelf

Track the books you own, have read and want to read.

```bash
npm install
npm run dev
```

Needs Node 22.13 or later. Your books are stored in `server/bookshelf.db`, a SQLite database made from `server/db.json` the first time the app starts. Run the tests with `npm test`.

For an always-on home server, see [deploy/README.md](deploy/README.md). To run a built copy yourself: `npm run build`, then `NODE_ENV=production npm start` (port 3001, or set `PORT`; `DB_FILE` sets where data is kept).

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
