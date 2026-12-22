# Deploying Hirzul Amani on Coolify

Everything here is separate from any other product: own GitHub repository, own Coolify project, own database, own domain,
own secrets. Do not reuse a database, secret, Cloudinary account or push key from another product.

## 1. Repository
1. Create an empty private GitHub repository named `hirzul-amani`.
2. In this folder: `git init`, `git add -A`, `git commit -m "Hirzul Amani 1.0"`, `git branch -M main`,
   `git remote add origin <the new repository address>`, `git push -u origin main`.

## 2. Database
1. In Coolify, create a new Project called Hirzul Amani.
2. Add a PostgreSQL resource. Note its internal connection string.
3. Turn on scheduled backups for it. Test a restore once before real schools use it.

## 3. Application
1. Add a new application from the GitHub repository, branch `main`, build pack **Dockerfile**. Port **3000**.
2. Domain: set the product's own domain (for example `hirzulamani.com`) and add `www` if wanted. Point DNS at the server.
3. Build arguments (Coolify: Build > Build Arguments):
   - `VITE_PLATFORM_DOMAIN` = the domain without https://
   - `VITE_PRODUCT_NAME` = `Hirzul Amani`
4. Environment variables: every line marked Required in `server/.env.example`, plus `PLATFORM_DOMAIN`, `CLIENT_URL`,
   `PRODUCT_NAME`, `PRODUCT_MODE=quran`, `NODE_ENV=production`. Make each of `JWT_SECRET`, `LICENSE_SECRET` and `VERIFY_SECRET`
   with `openssl rand -hex 48`, all different, and type them only into the Coolify panel.
5. Deploy. The tables are created automatically at start.

## 4. Owner account
Open the application's terminal in Coolify and run (the password is typed there only):

    SUPERADMIN_USERNAME=<owner name> SUPERADMIN_PASSWORD='<12+ characters, upper, lower, digit>' npm run create-superadmin

Sign in at the domain. You must set a new password at first sign-in.

## 5. First school
1. Platform console > Schools > Add New School. Fill in the name and the web slug.
2. Use the school's License button to activate it and set the expiry and student limit.
3. Create the school's administrator, then sign in as that administrator to add classes, teachers, students and parents.
4. Optional: add the school's own domain in the school settings and point its DNS at the server.

## 6. Recitation audio
Set the three `CLOUDINARY_*` variables (a Cloudinary account of its own) and new recordings go there.
Without them the recordings are kept in the database, which works but makes it grow.

## 7. Android app (later)
The Capacitor settings already use the app id `com.hirzulamani.app`. In `client/`: `npx cap add android`, `npm run mobile:build`.
Create a new upload key for this app. Keep it and its password out of Git and out of chat.

## Updates
Push to `main`; Coolify redeploys. Back up the database before a change that adds tables or columns.
After a deploy, the installed app may show the old version once: close it fully and open it twice.
