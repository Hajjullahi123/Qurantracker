# Hirzul Amani

Multi-tenant Qur'an memorisation, revision and recitation platform for schools, madrasas and halaqat.
Each school is a tenant with its own students, teachers, parents and records. One installation serves many schools.

This is a standalone product. It has its own database, domain, licence keys, secrets, PWA identity and Android app id.
It shares nothing at run time with any other product.

## What it does
- Daily Hifz sheet, lesson entries (new memorisation, revision, recitation), surah and ayah ranges, juz and page tracking
- Targets per class and term, revision tracking, pace projection, streaks and milestones
- Assessments, certificates, report cards, homework, recitation recordings
- Parent digest and a parent view, student view, teacher and admin dashboards, platform owner console
- Installable on phones and desktops (PWA)

## Layout
| Path | Contents |
|---|---|
| `client/` | React + Vite app (PWA) |
| `server/` | Express API, Prisma schema (PostgreSQL) |
| `server/config/brand.js` | Server-side name, domain and product mode |
| `client/src/brand.js` | Browser-side name and domain |
| `docs/DEPLOYMENT.md` | Step-by-step hosting guide |

## Product mode
`PRODUCT_MODE=quran` (default) limits every school to the Qur'an pages and basic setup, in the menus and in the API.
The platform owner account is exempt. `PRODUCT_MODE=full` turns the limit off; it is not meant for this product.

## Local run
1. `npm run install:all`
2. Copy `server/.env.example` to `server/.env` and fill it in (a local PostgreSQL database is needed).
3. `cd server && npx prisma db push`
4. `npm run dev`
5. Create the owner account: `SUPERADMIN_USERNAME=owner SUPERADMIN_PASSWORD='<passphrase>' npm run create-superadmin`

## Licence keys
Keys look like `HA-...`. They are signed with this installation's `LICENSE_SECRET` and carry a product marker,
so a key from any other product is refused. Without `LICENSE_SECRET` (32+ characters) no key can be issued or accepted.

See `docs/DEPLOYMENT.md` for hosting.
