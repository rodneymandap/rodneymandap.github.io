This is a [Next.js](https://nextjs.org/) project bootstrapped with [`create-next-app`](https://github.com/vercel/next.js/tree/canary/packages/create-next-app).

[![Build](https://github.com/rodneymandap/rodneymandap.github.io/actions/workflows/build.yml/badge.svg)](https://github.com/rodneymandap/rodneymandap.github.io/actions/workflows/build.yml)

## Features

- 📧 **Contact Form** - Production-ready contact form with Resend email integration
- 🛡️ **Spam Protection** - Honeypot field to prevent bot submissions
- ⏱️ **Rate Limiting** - In-memory rate limiting (3 submissions per hour per IP)
- ✅ **Validation** - Client-side and server-side validation
- 🎨 **Modern UI** - Responsive design with Tailwind CSS
- ✨ **Toast Notifications** - User-friendly success/error feedback

## Private budget tracker

The redesigned experience is available at `/budget` and `/budget-redesign`.
The original interface remains available at `/budget-classic`; all three use
the same budget data.

The `/budget` route supports cash, checking, savings, e-wallet, credit card,
loan, and other accounts, each with a currency and manually maintained rate to
the default currency. Existing accounts default to PHP; new accounts default to
the configured currency. Transaction amounts remain in their account currency;
at entry, the tracker also records their converted default-currency amount,
manual rate, and rate date. Budgets, cashflow, and historical net-worth reports
use those recorded conversions, while current account balances use the current
manual rates. Cross-currency transfers store the exact rounded amount credited
to the destination account and both sides' default-currency conversions, so
later rate changes do not change historical balances or reports. Currency-
specific minor-unit precision is used when converting amounts.

Migration `0017_historical_exchange_rates` backfills existing transactions
using each account's current manual rate when the migration runs. These values
are marked as estimated legacy conversions because the original historical
rates are unknown; they are not represented as actual historical rates.
Transaction details show the recorded or estimated conversion and rate date.
User settings control the default currency, number/date locale, and first day
of the week.
The tracker also supports manual income, expenses and transfers, monthly category
assignments, rollover, and overspending warnings. For non-liability accounts,
positive opening balances are recorded as income; negative opening balances are
recorded as expenses in a chosen category. Category balances, including negative
balances, carry forward; assigning more than recorded income is allowed and
shown as a negative ready-to-assign balance. The route is not linked from the
public portfolio.

Import and restore formats, limitations, and empty-budget behavior are
documented in [Budget import and export](docs/budget/import-export.md).

Categories belong to groups. Existing categories are moved into a General group;
add groups or drag categories between them, including into empty groups. Keyboard
users can focus a category and use the left and right arrow keys to move it to an
adjacent group. Categories can also be moved from their details. Each category can store a
description, notes, and an optional weekly, monthly, or one-time target. Targets
are planning references and do not automatically change assignments or transactions.
Select a category to set its assignment for the selected month. Target progress
compares its available balance with the target amount; weekly targets are shown
without converting them to monthly amounts. A separate spending bar compares this
month's expenses and loan principal payments with the funds available for the
month (including carryover), or the target if no funds are available. Categories
warn at 75% by default; change the warning percentage in category details.
Overspent categories can be covered from another category with enough available
funds. This moves the shortfall between the categories' monthly assignments,
which can be negative when moving carried-over funds.
Use the month picker on the Dashboard or Budget to choose a month and year or
return to the current month. The Budget arrows also step one month at a time.

The Dashboard opens by default and shows month-end net worth, assets and debts,
income, expenses, savings rate, net cashflow, and spending by category for a selectable month, plus
the five most recent transactions and shortcuts to Accounts. The Recharts cashflow
chart uses grouped vertical bars to compare income and expenses over the six months
ending in the selected month, including months without activity. Its tooltips show
exact amounts in the configured default currency and locale; the same values are available in a
screen-reader table. A donut chart shows the selected month's spending by category,
with exact default-currency amounts and localized percentages in its legend. Transfers are
excluded from cashflow. Existing opening balances and reconciliation adjustments
remain included according to their original transaction type. A line chart shows
historical month-end net worth using recorded transaction-date conversions over
the same six-month window, starting with the first recorded balance activity;
the current net-worth total uses today's manual rates. KPI trends compare with
the previous month; savings-rate changes
are in percentage points, and net-worth changes are in pesos. Category insights
appear only when both months have spending in that category. Recent transactions
are independent of the selected month.

Use the theme switch in the tracker header to choose light or dark mode. The
preference is saved in the current browser and does not change the portfolio.
The tracker uses a responsive workspace layout with mobile navigation,
consistent form controls, and side-by-side dashboard charts on wide screens.

In Accounts, review net worth, select an account to see its
type and transactions, and add or delete transactions from its details. Existing
accounts are classified as Other until changed; changing an account type does not
reclassify historical transactions. Credit cards and loans display amounts owed
as positive; credit balances are labeled separately. Assets include positive
balances and debts include negative balances, including overdrafts.
Transfers use the
selected account as the source and another account as the destination; deleting
a transfer removes it from both accounts. New income and expenses require a
source or payee, shown in account history and recent transactions. Existing
transactions and automatic balance adjustments do not require one.
Transaction descriptions are optional; transactions without one are labeled by type.
You can also rename or delete an
account. An account with transactions cannot be
deleted until those transactions are removed, including transfers to it. When
adding an account, optionally enter an initial balance: zero or blank creates
no transaction. For credit cards and loans, enter a positive amount owed or a
negative credit balance; the opening entry is a balance adjustment and does not
affect the budget or cashflow.

Reconcile an account by entering its current actual balance. The
tracker records the difference as a transaction dated today. For non-liability
accounts, an increase is income ready to assign, while a decrease is an expense
in the selected category. Credit card and loan reconciliations use balance
adjustments excluded from the budget and cashflow.
Existing transactions are not changed; delete the adjustment if it was entered
in error. Review the updated difference if the tracked balance changes during
reconciliation.

For transfers from a loan to a spending account, choose Loan funding to make the
funds available to assign without treating them as income. For transfers from a
spending account to a loan, choose Loan principal payment and a category; the
principal reduces that category's available balance without becoming a cashflow
expense. Ordinary transfers do not affect the budget. Record actual loan interest
separately as a categorized expense on the loan account.

Loan details can generate and save an editable monthly repayment estimate from
the current amount owed, a fixed annual rate, term, and first due date. Editing
the dates does not change the monthly interest calculation; estimated amounts
exclude fees and variable-rate changes. Regeneration replaces edits only after
confirmation. The schedule is a reference: it does not post transactions, link
payments, or send reminders.

To configure the existing Supabase and Vercel GitHub integrations:

1. Set `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` to the
   project's URL and publishable/anon key in `.env.local` and in the deployment
   environment. Never put a service-role key in a `NEXT_PUBLIC_` variable.
2. In Vercel, configure those two variables for the production environment.
   Keep the existing contact form environment variables intact. Redeploy after
   changing Vercel environment variables.
3. In the Supabase GitHub integration, set the working directory to `.` and
   enable **Deploy to production** for the production branch. Once the changes
   are merged, Supabase applies `supabase/migrations/` automatically and Vercel
   deploys the application. Check the Supabase deployment logs before using the
   tracker; the two integrations run independently and may finish at different
   times.
4. After the migration succeeds, create or identify your password-enabled
   Supabase Auth user. In the SQL editor, add that user's UUID to the private
   allowlist:

   ```sql
   insert into public.budget_owners (user_id) values ('YOUR-AUTH-USER-UUID');
   ```

5. To manage invitations, configure `SUPABASE_SERVICE_ROLE_KEY` with the
   Supabase service-role key and `NEXT_PUBLIC_SITE_URL` with the canonical
   application URL in Vercel and the local environment. Also configure
   `RESEND_API_KEY` and `FROM_EMAIL` for delivery. The service-role key is
   server-only: never prefix it with `NEXT_PUBLIC_` or expose it in browser
   code. For local Supabase, retrieve the key with `yarn supabase status -o env`.
6. Add the UUID of an existing Supabase Auth user to the separate invitation
   administrator list:

   ```sql
   insert into public.invite_admins (user_id) values ('YOUR-AUTH-USER-UUID');
   ```

   `invite_admins` controls who can manage invitations; it is separate from
   `budget_owners`, which controls budget access. An invitee receives budget
   access when the invitation is accepted. Administrators may invite either a
   budget user or another administrator. Open `/admin/invites` while signed in
   as an invitation administrator to create, resend, and revoke invitations.
   Invitation links expire after seven days, and creating invitations is
   limited to five per administrator per hour.
7. Open `/budget` and sign in with that user's email and password. Only
   explicitly allowlisted users can access their own budget data; signing in
   alone does not grant access. Protect access to the Supabase dashboard and
   SQL editor, and disable public signups if they are not needed by your other
   applications.

The tracker requires a network connection. Its data is stored in Supabase, not
in the browser; configure backups in Supabase as appropriate for your data.

### MCP connections

The MCP endpoint allows a connected AI application to read the signed-in
owner's accounts, transactions, monthly budget and recurring entries. The
`get_financial_summary` and `get_budget_alerts` tools provide consolidated
cashflow, balances, category health, upcoming recurring bills and projected
cash-shortage alerts. They accept a reporting month or date range, timezone and
as-of timestamp. Amounts are integer minor units; consolidated activity uses
the configured default currency and recorded transaction conversions. These
read-only tools do not send notifications. Give access only to an application
you trust: it may retain or share the financial information it receives.
`get_upcoming_bills` returns recurring bills and loan-schedule installments for
an inclusive date range (30 days by default), with statuses for recorded,
skipped, pending and estimated items. Totals include only pending and estimated
items and are grouped by native account currency, month, account and category;
set `include_income` to return scheduled income separately. To preserve the
dashboard's overdue behavior, only the earliest unresolved overdue occurrence
per recurring series is included, while each overdue loan installment is
listed. Recorded and skipped occurrences remain visible but are not counted in
due totals.
`get_liabilities` returns signed ledger balances, incoming transfer payments,
and estimated loan schedules in each account's currency. A positive liability
balance is a credit, not available cash. Installments and the final scheduled
payment are projections, not proof of settlement: transfers are not allocated
to installments, and refunds cannot be distinguished from other credits.
Consult [debt payoff planning](https://github.com/rodneymandap/rodneymandap.github.io/issues/125)
for the separate planner. Avoid double-counting schedules and recurring bills.

Card statement metadata is an optional **latest snapshot** on `budget_accounts`:
`statement_balance` (signed amount owed, negative for a credit),
`statement_minimum_due`, `statement_date`, `statement_due_date`, and
`credit_limit`. Amounts are integer minor units of the account currency. These
fields are separate from the current ledger balance and can be maintained by
the owner through the database; the app does not yet have a statement editor.
Null means unknown, not zero. The tool lists missing fields and flags snapshots
older than 45 days or past their due date as stale. It cannot reconstruct prior
snapshots; a snapshot dated after the requested as-of date is withheld.

`get_cashflow_forecast` projects daily liquid-account balances for 30 days by
default; set `days` from 1 to 366 for a custom horizon (including 60 or 90 days).
It includes recorded future transactions, recurring items and loan installments,
identifies shortfalls and high-impact obligations, and reports assumptions and
data quality. Credit limits are excluded, transfers remain transfers, and
balances in other currencies use current account rates. Loan installments
without an identifiable cash repayment account are returned as unallocated
obligations rather than applied to an arbitrary account.
`simulate_cashflow` compares the same baseline with additive hypothetical
income, expense or repayment entries. Both forecast tools are read-only and do
not change budget records.

The OAuth token can also read other budget tables permitted by owner RLS, even
when no MCP tool exposes them.

Before enabling connections:

1. Deploy and verify the `0014_nice_ken_ellis` database migration **before**
   enabling Supabase OAuth. It prevents OAuth-client tokens from writing directly
   to budget tables, including through invoker-security RPCs, and prevents them
   from administering invitations. This restriction applies to **all OAuth
   clients in the project**, not only this MCP endpoint; ordinary user sessions
   retain existing access.
2. Set `MCP_RESOURCE_URL` in the application deployment to its canonical URL,
   for example `https://example.com/api/mcp`, with no trailing slash. Set the
   existing Supabase URL and public key variables, and use Node.js 22 or later.
   The endpoint accepts asymmetric Supabase JWT signing keys (ES256/RS256);
   legacy HS256 tokens cannot authenticate.
3. In Supabase Authentication, set the Site URL to the application's origin,
   enable OAuth Server, and set its authorization path to `/oauth/consent`.
   Enable dynamic client registration if your AI client requires it. This
   allows clients to register themselves, so check the client details on the
   consent screen and approve only trusted applications.
4. In your AI application's custom MCP connector settings, enter the
   `MCP_RESOURCE_URL`, connect, sign in with the allowlisted budget account,
   and approve access. Connector availability and setup vary by provider; the
   end-to-end ChatGPT flow has not yet been verified.

Open `/oauth/consent` while signed in to see and revoke connected applications.
Revocation invalidates refresh tokens; issued access tokens can remain valid
until they expire. OAuth identity scopes do not restrict access to this
particular resource: Supabase's resource-audience binding remains an
[open limitation](https://github.com/supabase/auth/issues/2610), so a token
may also be accepted by other services in the same project. Review those
services' permissions before enabling OAuth and do not treat these tokens as
MCP-only credentials.

#### MCP contracts and safe smoke testing

The canonical endpoint is `/api/mcp` (no trailing slash); discovery is at
`/.well-known/oauth-protected-resource/api/mcp`. OAuth identity scopes do not
grant resource-specific permissions: the endpoint requires an authenticated
Supabase OAuth client token and an allowlisted budget owner. Reads are limited
by owner RLS. Direct OAuth writes are blocked, but the
`preview_create_transaction` and `confirm_create_transaction` tools can write
through security-definer RPCs when a separate, unexpired, unrevoked
`create_transaction` grant exists for the client and budget or account.
Preview returns a five-minute confirmation token; confirmation requires that
token, the unchanged payload, and an idempotency key (8–200 characters).
Retry an uncertain result with the same key and payload. The preview creates
confirmation/audit records but does not create a transaction.

| Example request | Tool |
| --- | --- |
| List my balances | `list_accounts` |
| Show December's category budget | `get_budget` (`month`: `YYYY-MM`) |
| Summarize my finances or alerts | `get_financial_summary`, `get_budget_alerts` |
| Show upcoming bills | `get_upcoming_bills` |
| Find transactions by date, account, category or payee | `list_transactions` (`limit`, `offset`) |
| Show recurring rules and occurrences | `list_recurring` |
| Record a transaction after explicit confirmation | `preview_create_transaction`, then `confirm_create_transaction` |

Amounts are integer minor units, not decimal currency amounts. Transaction
pagination returns `next_offset`, or `null` at the end. Tool validation failures
are MCP error results; write RPC results use `ok: false` with error codes
`authentication`, `validation`, `conflict`, `retryable`, or `server`.
Requests without valid authentication receive HTTP 401; a non-OAuth token or
non-owner receives 403, and configuration or owner-check failures return 503.

For a repeatable **local-only** Inspector smoke test:

1. Start the isolated local stack as described below, enable its OAuth server
   and dynamic client registration, and set `MCP_RESOURCE_URL` to
   `http://localhost:3000/api/mcp` before starting `yarn dev`. Configure the
   local OAuth consent path as described above. Use only the local test user;
   never copy production credentials or data.
2. Launch [MCP Inspector](https://github.com/modelcontextprotocol/inspector)
   using its documented installation instructions. Select Streamable HTTP,
   enter the canonical endpoint and complete OAuth consent.
3. Initialize and list tools, then call `list_accounts`, `list_transactions`
   and `list_recurring` with test data. Check empty results and pagination.
   Do not call write tools during a read-only smoke test. To test writes, use
   only disposable local data, create an explicit local write grant, preview,
   confirm, and retry with the same idempotency key.

CI runs the HTTP protocol tests using an in-memory data fixture, and applies the
checked-in migrations to a separate disposable PostgreSQL database for RLS and
write RPC checks. It does not use production credentials. The SQL test emulates
Supabase JWT claims; it does not replace an end-to-end OAuth login test.

### Local budget development

The local stack uses Docker and the checked-in Supabase migrations; it does not
connect to the cloud project. Install Node.js 22, Yarn, and a running Docker
daemon, then run:

```bash
yarn install
yarn supabase:start
yarn budget:local
yarn dev
```

Open `http://localhost:3000/budget` and sign in with the local-only account:

- Email: `budget-local@example.test`
- Password: `local-budget-only`

These are public development credentials; never use them in production or
expose the local Supabase services publicly. The setup creates an allowlisted
local account and writes the local public API URL and anon key to
`.env.development.local`, preserving other entries and refusing to overwrite
conflicting Supabase values. Restart the dev server after setup. The local
database persists across restarts; `yarn supabase:stop` stops the services.

#### Responsive verification

The tracker was checked in Chromium at 320×700, 768×1024, and 1440×900
CSS pixels. All seven sections stayed within the page width with a local
account and opening transaction, and at 320 pixels with an empty budget; the
phone light and desktop dark dashboard screenshots were reviewed. Navigation,
transaction filters, and account creation were exercised. Report tables,
loading, and error states are covered by component tests.

This is not a full device or accessibility audit: other browser engines, real
mobile devices, 200% browser zoom, screen readers, print output, and more
complex populated and error states still require manual verification.

The devcontainer includes Docker-in-Docker and forwards ports 3000, 54321
(Supabase API), and 54323 (Studio) when using VS Code. For the GitHub Copilot
app, choose **Run in devcontainer** from the play button instead: it starts
local Supabase, applies pending migrations, prepares the local user, and
starts the app at `http://localhost:3001`. Auth and budget API requests use a
development-only proxy on that port, so no separate Supabase port forwarding
or environment-file changes are needed. Stopping the run leaves Supabase and
its data available for reuse; rebuilding or removing the devcontainer can
delete that data. See the
[devcontainer instructions](.devcontainer/README.md#github-copilot-app).
`yarn supabase db reset` destroys local database data and reapplies migrations;
after a deliberate reset, rerun `yarn budget:local` to restore the local user.

For later schema changes, edit `lib/db/schema.ts` and run `yarn db:generate`.
review and commit both the Drizzle files and their generated copies in
`supabase/migrations/`. CI checks for schema drift and verifies the copies match.
Use `yarn db:export` after generating a custom Drizzle SQL migration. Never edit
an exported migration; add another migration instead.

Supabase owns the migration history. Do not run `drizzle-kit migrate` or
`drizzle-kit push` on this database, as that would create a second migration
history. The initial migration includes the manually maintained
`is_budget_owner()` function and grants, which are not represented by Drizzle's
schema model. Use custom Drizzle migrations for future changes to them.

Vercel and Supabase deploy independently, so a failed or slower database
deployment does not stop Vercel. Use backward-compatible migrations and review
both deployment statuses. Configure the repository's CI and Supabase checks as
required branch checks to prevent merging unverified changes. Branch checks do
not order production deployments; release database changes first and verify
them before deploying application code that requires them.

### Recovering a missing budget column

If the tracker reports that `budget_accounts.exchange_rate_updated_at` is
missing, do not add the column manually: migration 0017 also backfills data and
creates triggers, and 0018 depends on it.

1. Compare Vercel's production `NEXT_PUBLIC_SUPABASE_URL` project reference with
   the intended Supabase project and the project selected in its GitHub
   integration. Review that project's production deployment logs and confirm
   the integration uses the production branch, working directory `.`, and
   **Deploy to production**. Do not expose keys while checking configuration.
2. Back up the database, then authenticate the Supabase CLI and link this
   repository to the confirmed project. Run `yarn db:check` and
   `yarn supabase migration list`. Check the remote history for
   `20261223162700` (0017) and `20261223164836` (0018), as well as any
   earlier pending migrations. If local and remote history disagree unexpectedly
   or the schema has been modified manually, stop and investigate before
   proceeding; do not repair migration history merely to bypass the discrepancy.
3. If migrations are pending, run `yarn supabase db push --dry-run` and review
   the ordered changes and any deployment errors. With the correct project
   confirmed, run `yarn supabase db push` to apply the pending migrations in
   order. Do not run a database reset against production.
4. Rerun `yarn supabase migration list` and confirm both versions are present
   remotely. In the project's SQL editor, verify the column exists:

   ```sql
   select column_name, data_type, is_nullable
   from information_schema.columns
   where table_schema = 'public' and table_name = 'budget_accounts'
     and column_name = 'exchange_rate_updated_at';
   ```

   Then load the deployed budget tracker and check the application and
   Supabase logs for errors. A matching migration history alone does not prove
   the application is connected to that database.

## Getting Started

### Prerequisites

- Node.js 22.6+ and Yarn
- A [Resend](https://resend.com) API key for email functionality

### Installation

1. Clone the repository:

```bash
git clone https://github.com/rodneymandap/rodneymandap.github.io.git
cd rodneymandap.github.io
```

2. Install dependencies:

```bash
npm install
# or
yarn install
```

3. Set up environment variables:

Copy `.env.example` to `.env.local` and configure:

```bash
cp .env.example .env.local
```

Edit `.env.local` with your settings:

```env
# Required: Get your API key from https://resend.com/api-keys
RESEND_API_KEY=re_your_api_key_here

# Optional: Email where contact form submissions will be sent
CONTACT_EMAIL=your-email@example.com

# Optional: The "from" email address (must be verified in Resend)
FROM_EMAIL=onboarding@resend.dev

# Optional: Enable auto-reply to form submitters
SEND_AUTO_REPLY=false
```

### Running Development Server

```bash
npm run dev
# or
yarn dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `pages/index.tsx`. The page auto-updates as you edit the file.

### Contact Form API

The contact form API is available at `/api/contact`. It accepts POST requests with the following body:

```json
{
  "name": "John Doe",
  "email": "john@example.com",
  "projectType": "Web Development",
  "message": "Your project details here..."
}
```

**Features:**
- ✅ Server-side validation (name, email, message)
- 🛡️ Honeypot spam protection
- ⏱️ Rate limiting (3 requests per hour per IP)
- 📧 Email notification via Resend
- 🔒 Input sanitization (HTML removal)

### Testing

Run the test suite:

```bash
npm test
# or
yarn test
```

Run specific tests:

```bash
npm run test -- __tests__/contact.test.ts
```

### Building for Production

```bash
npm run build
# or
yarn build
```

This builds the app for production with support for API routes as serverless functions.

**Important:** This project uses Next.js API routes for the contact form. Do NOT use `next export` as it creates a static site without API route support, which will cause the contact form to fail with 405 errors in production.

## Deployment

### Vercel (Recommended)

The easiest way to deploy is using the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme):

1. Push your code to GitHub
2. Import the project on Vercel
3. Add environment variables in Vercel dashboard:
   - `RESEND_API_KEY`
   - `CONTACT_EMAIL`
   - `FROM_EMAIL` (optional)
   - `SEND_AUTO_REPLY` (optional)
4. Deploy - Vercel will automatically detect Next.js and deploy API routes as serverless functions

**Deployment Notes:**
- The `vercel.json` configuration ensures the contact API route is deployed as a serverless function
- API routes are automatically deployed to the `iad1` (US East) region
- Contact form API has a 10-second timeout and 1GB memory allocation
- Check function logs in Vercel dashboard under "Functions" tab for debugging

**Troubleshooting:**
- If you get 405 errors, verify the build command is `next build` (not `next build && next export`)
- Ensure all environment variables are set in Vercel's dashboard
- Check the Vercel function logs for detailed error messages
- Verify your Resend API key is valid and your sender domain is configured

Check out the [Next.js deployment documentation](https://nextjs.org/docs/deployment) for more details.

### Environment Variables Setup in Vercel

1. Go to your project settings on Vercel
2. Navigate to "Environment Variables"
3. Add the following variables:

| Variable | Description | Required |
|----------|-------------|----------|
| `RESEND_API_KEY` | Your Resend API key from [resend.com/api-keys](https://resend.com/api-keys) | Yes |
| `CONTACT_EMAIL` | Email address to receive contact form submissions | Yes |
| `FROM_EMAIL` | Sender email address (must be verified in Resend) | No (defaults to onboarding@resend.dev) |
| `SEND_AUTO_REPLY` | Set to `true` to send auto-reply to submitters | No (defaults to false) |
| `SUPABASE_SERVICE_ROLE_KEY` | Server-only Supabase service-role key for invitation management | Yes, for invitations |
| `NEXT_PUBLIC_SITE_URL` | Canonical site URL used to construct invitation links | Yes, for invitations |

## Security Features

The contact form includes several security measures:

1. **Rate Limiting**: Prevents abuse by limiting submissions to 3 per hour per IP address
2. **Honeypot Protection**: Hidden field that bots typically fill out, humans don't see
3. **Input Validation**: Both client-side and server-side validation
4. **Input Sanitization**: Removes HTML tags to prevent XSS attacks
5. **CORS Protection**: API route only accepts POST requests

## Project Structure

```
.
├── pages/
│   ├── api/
│   │   ├── contact.ts     # Contact form API endpoint
│   │   └── hello.ts       # Example API route
│   ├── _app.tsx           # App component with analytics
│   └── index.tsx          # Main landing page with contact form
├── components/
│   └── email-template.ts  # Email template (if needed)
├── __tests__/
│   ├── contact.test.ts    # API endpoint tests
│   └── navigation.test.jsx
├── .env.example           # Environment variables template
└── README.md
```

## API Routes

[API routes](https://nextjs.org/docs/api-routes/introduction) can be accessed on [http://localhost:3000/api/hello](http://localhost:3000/api/hello). This endpoint can be edited in `pages/api/hello.ts`.

The `pages/api` directory is mapped to `/api/*`. Files in this directory are treated as [API routes](https://nextjs.org/docs/api-routes/introduction) instead of React pages.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.
- [Resend Documentation](https://resend.com/docs) - email sending service documentation.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js/) - your feedback and contributions are welcome!

## License

This project is open source and available under the MIT License.
