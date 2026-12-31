# Bank Tracker

[中文说明](README.zh-CN.md)

A local-first personal finance tracker for Canadian bank accounts. It pulls transactions from banks through Plaid, imports CSV and PDF statements, categorizes spending automatically, and shows a monthly dashboard. The interface is in Chinese, and the app is built for one person running it on their own computer.

This repository is a template. It contains no accounts and no real transactions: you run your own copy, use your own Plaid keys, and connect your own banks. Your data stays on your computer.

## Features

- **Bank connection with Plaid Link** (Transactions product). Connect any Canadian bank that Plaid supports for transactions. Bank login happens only inside Plaid or the bank's own page, and all Plaid API calls run on the server.
- **Incremental sync**: imports new, changed and removed transactions without duplicating old ones. Includes reauthorization when a bank connection expires, plus recovery when a completed Link session never reports back to the browser.
- **Statement import**: CSV exports and text-based PDF statements (parsed with pdf.js). The parser is written for BMO and CIBC formats; check the preview carefully for other banks. Duplicates of transactions that are already synced are detected and skipped.
- **Automatic categorization** using Plaid categories and merchant rules. Low-confidence results go to a "needs review" list, and manual changes persist across syncs.
- **Spending rules that avoid double counting**: credit-card payments, transfers between your own accounts, and GIC/TFSA moves are kept visible but excluded from spending. Refunds offset expenses, pending transactions are shown separately, and currencies are never mixed.
- **Dashboard** with monthly net spending, category breakdown, a six-month trend and the most recently synced balances.

## Tech stack

- Next.js 16 (App Router), React 19, TypeScript
- Plaid Node SDK and `react-plaid-link`
- SQLite through Node's built-in `node:sqlite`
- `pdfjs-dist` for PDF statements
- Node's test runner with `tsx` (32 tests)

## Security design

- Bank access tokens are encrypted with AES-256-GCM before they are stored. The key is generated locally, and files are created with owner-only permissions.
- The server listens on `127.0.0.1` only and rejects requests from external hosts and cross-site API requests.
- The browser never receives long-lived access tokens or API secrets.
- Sandbox and Production use separate databases. Real accounts stay disabled until two explicit flags are set.
- `.env*`, the `.data/` directory, databases and build output are git-ignored.

## Getting started

Requires Node.js 22.13 or later.

```sh
npm install
npm run dev             # http://127.0.0.1:3000
```

Without any keys you can already click 「预览演示数据」 to explore the app with fictional data.

### 1. Try it with test banks (Sandbox)

Create a [Plaid account](https://dashboard.plaid.com/signup), copy your client ID and **Sandbox** secret from [Developers > Keys](https://dashboard.plaid.com/developers/keys), then:

```sh
cp .env.example .env    # fill in PLAID_CLIENT_ID and PLAID_SECRET
npm run dev
```

Click 「添加银行账户」, pick any Canadian bank, and log in with the test credentials `user_good` / `pass_good`. Never enter real online-banking details in Sandbox.

### 2. Connect your own bank accounts (Production)

1. In the Plaid Dashboard, check that your account has Production or Trial access to **Transactions** in Canada, and how many connections your plan includes. Disconnecting a bank may not give a connection back.
2. Create the production settings file:

   ```sh
   cp .env.example .env.production.local
   ```

3. Edit `.env.production.local`:

   ```
   PLAID_CLIENT_ID=your client ID
   PLAID_SECRET=your Production secret
   PLAID_ENV=production
   ALLOW_REAL_ACCOUNTS=true
   PLAID_TRIAL_CONFIRMED=true
   ```

4. Build and start, then click 「添加银行账户」 and log in to your bank in the Plaid window:

   ```sh
   npm run build
   npm start
   ```

On macOS you can double-click `启动账本.command` to build and start, and `停止账本.command` to stop.

Only BMO and CIBC have been tested with real accounts. Some other banks use OAuth and may need extra setup in the Plaid Dashboard; see [Plaid's OAuth guide](https://plaid.com/docs/link/oauth/).

### Keep your data private

- Never commit `.env`, `.env.production.local` or `.data/`. They are git-ignored; keep it that way.
- Do not deploy this app to a public server. It has no login, so anyone with the address could read your transactions.
- Back up `.data/` including `.data/key`. Without the key, you have to authorize your banks again.
- If you add tests, use made-up amounts, not lines copied from your own statements.

## Tests

```sh
npm test
npm run typecheck
```

All bank data in the tests and in the built-in demo mode is fictional.

## License

[MIT](LICENSE)
