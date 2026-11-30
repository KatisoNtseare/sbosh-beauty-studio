# Sbosh's Beauty Studio

Appointment requests and salon management for the Bram Fischerville, Roodepoort studio. Customers request a service and preferred time; the studio reviews every request and confirms it by email.

## Stack and structure

- Next.js 16 App Router, React 19 and TypeScript
- MongoDB Atlas with Mongoose
- Tailwind CSS 4 and React Icons
- Vitest for unit and replica-set integration tests
- Cloudinary REST API for optional service images
- Zoho SMTP through Nodemailer for booking email

Application routes and UI live in `src/app` and `src/components`; MongoDB models are in `src/models`, and scheduling, email, booking integrity and timezone helpers are in `src/lib`.

## Database environments

| Environment | Database |
| --- | --- |
| Local application development | MongoDB Atlas development cluster through `MONGODB_URI` |
| Production application | MongoDB Atlas production cluster through the deployment's `MONGODB_URI` secret |
| Automated integration tests | Dedicated local MongoDB replica set through `MONGODB_TEST_URI` |

The application reads only `MONGODB_URI`. Integration-test setup requires `MONGODB_TEST_URI`, validates that it is a loopback host, the `sbosh_beauty_test` database, and a replica-set URI, then assigns that validated value to the app connector. It never falls back to `MONGODB_URI`. Keep the Atlas development and production credentials in their respective private environments; never copy them into the test URI.

## Install and run

1. Use Node.js 20.9 or newer. Use MongoDB Atlas for local application development.
2. Copy `.env.example` to `.env.local`, then set the Atlas development connection and local values. Keep `.env.local` private.
3. Run `npm install`, then `npm run dev`.
4. Configure the administrator environment variables below, then open `http://localhost:3000/admin`.

## Customer booking flow

Customers select one or more services or packages, then choose optional extras independently in a separate **Optional Extras** section. Active extras are loaded from the database, and each extra shows its per-nail or per-design price, quantity and subtotal. Selecting services does not filter or duplicate extras. Customers choose a date, then select a time returned by the server's current availability calculation. Name, phone and email are required; notes are optional. After saving the request, the customer receives a pending receipt and the configured admin recipients receive a new request alert. The customer receives another email automatically after approval or rejection.

Booking submissions send catalogue IDs and quantities, not prices. For example:

```json
{
  "items": [{ "serviceId": "SERVICE_ID" }],
  "extras": [
    { "extraId": "EXTRA_ID", "quantity": 5 },
    { "extraId": "ANOTHER_EXTRA_ID", "quantity": 2 }
  ],
  "name": "Customer Name",
  "phone": "0812345678",
  "email": "customer@example.com",
  "date": "2026-12-05",
  "time": "10:00"
}
```

The server validates that each selected service, package and extra is active, then loads current catalogue prices and calculates the total. Extras are independent of services and package components. New booking records preserve each extra's ID, name, charging method, unit price, quantity and subtotal; old booking snapshots remain unchanged and readable.

Each request is stored as `PENDING` and receives a sequential reference such as `#SBS1`. A request is not an appointment confirmation. The studio reviews it in `/admin` and approves it at the requested or another available time, or rejects it with an optional reason. Customers receive the decision by email. Pending requests do not reserve appointment time. Approval rechecks availability and retains the MongoDB atomic reservation and overlap protection.

There is no payment step. Email is the official booking communication channel; phone is retained for reference only.

## Administrator authentication

The application has one administrator configured only through server-side environment variables. It does not create, read or write an administrator collection; any legacy records remain untouched. There is no registration, password reset or database credential lookup. Set these values in `.env.local` for local development and in the Vercel project's **Settings → Environment Variables** for each deployment environment:

| Variable | Purpose |
| --- | --- |
| `ADMIN_NAME` | Display name shown in the admin dashboard |
| `ADMIN_EMAIL` | Sign-in email; comparison ignores case and surrounding whitespace |
| `ADMIN_PASSWORD` | Private sign-in password (at least 12 characters), compared directly and never stored in MongoDB |
| `ADMIN_SESSION_SECRET` | Separate random secret used only to sign admin sessions; use at least 32 bytes |

Use unique private values; never add real credentials to `.env.example`, source control, or `NEXT_PUBLIC_*` variables. A missing or invalid setting disables sign-in. `AUTH_SECRET` is a separate server-only secret used for booking idempotency fingerprints, not admin sessions. After changing admin configuration in Vercel, redeploy so the server receives the new values. Sign in at `/admin`; the server issues an eight-hour, HttpOnly, SameSite=Strict cookie that is Secure in production. Login attempts are rate limited.

## Zoho SMTP configuration

Use the existing private environment keys in `.env.local` and the hosting secret store:

| Variable | Purpose |
| --- | --- |
| `ZOHO_SMTP_HOST` | Zoho SMTP host for the account and region |
| `ZOHO_SMTP_PORT` | SMTP port; port 465 uses implicit TLS, other configured ports use STARTTLS |
| `ZOHO_SMTP_USER` | Zoho mailbox used to authenticate with SMTP |
| `ZOHO_SMTP_PASS` | Zoho mailbox password or app-specific password |
| `CONTACT_RECEIVER` | Administrator booking notification recipient; falls back to `ADMIN_EMAIL` |
| `NEXT_PUBLIC_APP_URL` | Public application URL used for the dashboard link |
| `ADMIN_EMAIL` | Administrator sign-in identity and fallback notification recipient |

The authenticated mailbox is used as the sender unless `ZohoSmtp_FromEmail` is set; `ZohoSmtp_FromName` can set the display name. Existing deployments using the older `ZohoSmtp_*` variables continue to work. Set `CONTACT_RECEIVER` to one or more comma-separated admin recipients; it falls back to `ADMIN_EMAIL`. Customer and admin messages use separate Pug templates in `src/lib/email-templates`; customer messages contain studio contact details and never include the admin dashboard link. SMTP delivery happens after booking state is saved. Failed notices remain visible in the dashboard and can be retried; delivery errors do not undo a booking or approval. Notification records prevent routine duplicate sends and track attempts, delivery time and a safe failure message.

## Availability and booking reservations

In `/admin`, select a reference date to identify a weekday, set opening and closing times, and save a recurring weekly schedule. The interface states which weekday will repeat. Editing a weekday replaces its current schedule. Add specific dates under **Closed dates**; the recurring hours resume the following week. The old one-off opening interface is removed. Old closed dates are retained, and old one-off openings are preserved for review by the migration.

Scheduling uses `Africa/Johannesburg` calendar dates and times. It respects weekly periods, closed dates, breaks, blocked periods, reservations and the configured 30-minute start-time interval and buffer. Each booking reserves one standard 30-minute block, regardless of selected services, packages or extras. The backend reservation policy caps any reservation window at two hours, and a time is offered only if its block fits before closing.

Services and packages do not require appointment-length configuration or confirmation. Older duration fields may remain in MongoDB records for compatibility, but they do not affect new bookings or availability.

## Admin and service setup

Admin pages and APIs verify the signed session on the server. Cookie-authenticated mutations reject cross-origin requests. Logging out clears the session cookie.

### Catalogue data and seed

The catalogue seed targets only the application's `MONGODB_URI`. It defaults to a read-only dry run:

```powershell
npm run seed:catalogue
```

Review the report and confirm the database before applying. `--apply` is required for writes to a local MongoDB instance:

```powershell
npm run seed:catalogue -- --apply
```

Applying to **any remote MongoDB target** (including Atlas development), or with `NODE_ENV=production`, requires both an explicit flag and environment confirmation:

```powershell
$env:CONFIRM_PRODUCTION_CATALOGUE_SEED = "yes"
npm run seed:catalogue -- --apply --confirm-production
```

The repeatable seed updates the specifically managed services and extras in place, preserving their IDs, package references and historical booking snapshots. It inserts missing managed records, safely renames the prior `Plain Set`, `Ombré Set`, `French Set`, `Plain Gel Set` and `Buff N' Shine` records, and configures inactive setup placeholders. Other existing services and package records are preserved; packages continue to calculate their price from current service prices. The seed never deletes collections or bookings. Back up the intended database before applying, and do not run it until the report confirms the correct target.

| Category | Services and prices |
| --- | --- |
| Acrylic Nail Sets | Plain Short Set R150 · Plain Medium Set R180 · Plain Long & Extra Long Set R200 · Ombré R230 · French R250 |
| Gel Nail Sets | Plain Gel X Set R140 · Plain Gel Overlay R130 · Gel French Set R130 |
| Pedicures | Plain Pedicure R120 · French Pedicure R150 · Plain Gel Pedicure R100 · Gel French Pedicure R120 |
| Nail Care | Buff & Shine R100 |
| Additional Services | Acrylic Infills, Acrylic Removal / Soak-Off, Gel Removal and Nail Repair - prices to be confirmed |

Extras live in their own `extras` collection and are managed independently under **Admin → Services → Extras**. Admins can create, view, edit, activate, deactivate or remove extras without editing services. The seeded prices are Nail Art R10 per nail, Rhinestones R10 per nail, Chrome R10 per nail and 3D Effect R15 per design. Marble Effect has no supplied price, so it remains inactive and unpriced until configured. These are database records, not hardcoded booking UI options. Customers can choose any active, priced extra with any service or package. The server validates the extra and quantity and calculates all prices; browser-submitted prices are ignored.

The five initial combinations are Plain Short Set + Plain Pedicure (R270), Ombré + Plain Pedicure (R350), French + French Pedicure (R400), Plain Gel X Set + Plain Gel Pedicure (R240), and Gel French Set + Gel French Pedicure (R250). Package prices are calculated from current component prices, with no discount or separate package price field. Edit services, images and active state under **Admin → Services**; manage packages and extras in their own sections.

Each service supports one primary image and up to two ordered gallery images. The customer-facing catalogue uses local files in `public/data/services_images/`; these static images are not uploaded to Cloudinary. The admin editor can upload/manage service photos, promote a gallery photo to primary, change gallery order and remove images. Existing service gallery behavior is retained for Cloudinary images. Services without a verified photo use the studio logo placeholder rather than an unrelated photograph. The long-set photos are explicitly identified as length examples, and the ombré gallery uses only the supplied verified ombré photo.

Extras also support optional local primary/gallery images and full descriptions. The extra editor previews images, changes the primary and gallery order, and removes images without linking extras to services. Missing/unverified photos are left empty. Legacy services with only `image` and `imagePublicId` are normalized as a primary image when read; their existing image is preserved without a data migration.

Services and packages with booking history or package references are archived instead of deleted. Each booking keeps the service/package name, component prices, extra quantities, per-unit prices and total as a snapshot; later catalogue edits do not change existing booking records. Extras referenced by historical bookings are archived on removal, preserving every booking snapshot.

Cloudinary image management is disabled unless all three Cloudinary settings are present. JPG, PNG and WebP uploads are limited to 5 MB and validated server-side. Gallery assets are only deleted after the service record has been saved; if Cloudinary cleanup fails after a successful database update, the admin receives a cleanup warning.

The public booking endpoint limits requests to five per source IP per minute. Forwarded headers are ignored unless `TRUST_PROXY_HEADERS=true` is configured behind a trusted proxy that overwrites them and prevents direct origin access.

## Safe data migration

### Separate legacy service extras

Back up the intended database before running the migration. Keep the backup outside the repository and verify that it can be restored to an isolated database. For example, in PowerShell with MongoDB Database Tools installed:

```powershell
$backupDirectory = "$env:LOCALAPPDATA\SboshBeautyStudio\backups"
New-Item -ItemType Directory -Force $backupDirectory | Out-Null
$backupPath = Join-Path $backupDirectory "before-independent-extras.archive.gz"
mongodump --uri $env:MONGODB_URI --archive="$backupPath" --gzip
if ($LASTEXITCODE -ne 0 -or -not (Test-Path $backupPath) -or (Get-Item $backupPath).Length -eq 0) {
  throw "Database backup failed or produced an empty archive."
}
```

The command is read-only by default. Run it first with `MONGODB_URI` set to the intended development database:

```powershell
npm run migrate:independent-extras
```

Review the dry-run report for existing extras, new extras to create, duplicate definitions to merge, service records to update and conflicts. The dry run makes no database writes. To apply a conflict-free plan to a local development database, explicitly pass `--apply`:

```powershell
npm run migrate:independent-extras -- --apply
```

Applying to **any remote MongoDB target** (including Atlas development) or from an environment with `NODE_ENV=production` requires both a production confirmation flag and environment variable. This intentionally conservative check still protects production if `NODE_ENV` is unset:

```powershell
$env:CONFIRM_PRODUCTION_EXTRA_MIGRATION = "yes"
npm run migrate:independent-extras -- --apply --confirm-production
```

Only use the production confirmation after verifying and testing the backup and scheduling a maintenance window. The migration is never run by application startup, deployment or catalogue seeding. It deduplicates legacy definitions by normalized name, refuses conflicting prices or charging methods, creates and verifies independent Extra records before removing embedded service arrays, and never modifies bookings or resets/deletes collections. If it reports a conflict, resolve the catalogue conflict and run the dry run again. Repeated successful runs do not create duplicates. Do not point integration tests at any Atlas database.

### Booking workflow and availability

After taking a database backup, run the idempotent migration:

```powershell
npm run migrate:booking-workflow
```

It classifies existing services using their category and name, copies legacy closed-date exceptions into `blockedDates`, preserves legacy one-off opening rules in `legacyOpeningRules` for administrator review, migrates old break fields, and clears the obsolete exceptions. It never resets collections or changes historical bookings or reservations. Re-running it is safe.

After migration, review the warning in the admin availability screen and add any useful regular weekdays as recurring schedules. Existing service duration values remain stored for audit but are no longer used to calculate new appointments.

## Tests and checks

```bash
npm test
npm run test:integration
npm run lint
npx tsc --noEmit
npm run build
```

MongoDB integration tests run locally and do not run in GitHub Actions. Install MongoDB Community Server natively for tests only; the application continues to use Atlas. Start a separate local test server on port 27018 with a dedicated data directory. In PowerShell terminal 1:

```powershell
New-Item -ItemType Directory -Force "$env:LOCALAPPDATA\SboshBeautyStudio\test-mongodb" | Out-Null
$mongod = Get-ChildItem "$env:ProgramFiles\MongoDB\Server\*\bin\mongod.exe" | Sort-Object FullName -Descending | Select-Object -First 1 -ExpandProperty FullName
if (-not $mongod) { throw "Install MongoDB Community Server or add mongod to PATH." }
& $mongod --replSet rs0 --port 27018 --dbpath "$env:LOCALAPPDATA\SboshBeautyStudio\test-mongodb" --bind_ip 127.0.0.1
```

Keep that terminal open. In terminal 2, set the local test URI in `.env.local` or the shell, then initialize and run the suite:

```powershell
# Set this in .env.local (already ignored by Git) or in the shell:
$env:MONGODB_TEST_URI = "mongodb://127.0.0.1:27018/sbosh_beauty_test?replicaSet=rs0"
npm run test:db:init
npm run test:integration
```

`test:db:init` only initializes the local replica set; it does not delete data. The test suite serializes concurrent runs with a run-owned lock, requires its application collections to be empty, refuses nonlocal or non-replica-set URIs, uses unique run IDs, mocks Nodemailer, and cleans only documents created by that run. It never drops the database or falls back to `MONGODB_URI`. Stop the test server with Ctrl+C in terminal 1. Never point tests at an application or production database.

## Database reset and backup

Database resets are destructive. First verify the private `MONGODB_URI` target and take a verified backup with MongoDB Database Tools (`mongodump`) or an approved native export of the application collections. Record collection names and counts, then clear only the application's model-owned collections with `deleteMany({})`; preserve indexes and unrelated collections. Verify each cleared collection is empty. Admin access is configured through environment variables and does not require seeding or deleting administrator records. Keep backups outside the repository and never commit database exports or `.env.local`.

## Production configuration

- Set a dedicated production MongoDB URI, replica-set transactions, `ADMIN_NAME`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`, a random 32+ byte `ADMIN_SESSION_SECRET`, and a separate random 32+ character `AUTH_SECRET` in the deployment secret store.
- Configure Zoho SMTP, `CONTACT_RECEIVER`, and the public `NEXT_PUBLIC_APP_URL`.
- Configure HTTPS and a trusted proxy before enabling proxy header trust.
- Review real service pricing, classifications, descriptions, photos, weekly schedules, breaks and buffers in the admin area.
- Run migration after backup, review preserved one-off opening rules, and test booking approval/rejection and email delivery against non-production services first.
- Back up the database and define retention/access rules for customer information.
