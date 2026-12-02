# Set up the notebook on Supabase and GitHub

This guide deploys the notebook using **Supabase Free** and **GitHub Pages**. The build needs Node.js 22 and npm. The configured Git remote is `AbdennourKerPro/note-everything`. The URLs below assume that repository publishes the site. If you publish from a separate repository, substitute its name everywhere you see the Pages URL.

## Publier sur notes.abdennour.tech

Ces étapes s’appliquent au carnet déjà publié depuis `AbdennourKerPro/note-everything` avec GitHub Actions. Termine les modifications Supabase avant de basculer le site.

1. Dans le projet Supabase `kyucdqavhpzjlnxgwazq`, ouvre **Authentication → URL Configuration**. Ajoute `https://notes.abdennour.tech/` aux **Redirect URLs** et saisis la même adresse dans **Site URL**. Conserve `https://abdennourkerpro.github.io/note-everything/` pendant la transition. [Configuration Supabase](https://supabase.com/dashboard/project/kyucdqavhpzjlnxgwazq/auth/url-configuration) · [Documentation des redirections](https://supabase.com/docs/guides/auth/redirect-urls)
2. Dans **GitHub → Settings → Developer settings → OAuth Apps**, ouvre l’application **Note Everything**. Mets **Homepage URL** à `https://notes.abdennour.tech/`. Le champ **Authorization callback URL** doit pointer vers `https://kyucdqavhpzjlnxgwazq.supabase.co/auth/v1/callback`. Supabase utilise le projet existant, ses identifiants OAuth et les migrations déjà appliquées. [Applications OAuth GitHub](https://github.com/settings/developers) · [Intégration GitHub de Supabase](https://supabase.com/docs/guides/auth/social-sign-in/auth-github)
3. Dans les réglages **Pages** de ton compte GitHub, vérifie `notes.abdennour.tech` en ajoutant dans Cloudflare l’enregistrement **TXT** fourni par GitHub. Utilise le nom et la valeur affichés par GitHub et conserve le TXT après validation. Si `abdennour.tech` est déjà vérifié sur ce compte, la vérification couvre ce sous-domaine direct. [Vérifier un domaine](https://docs.github.com/en/pages/configuring-a-custom-domain-for-your-github-pages-site/verifying-your-custom-domain-for-github-pages)
4. Dans **AbdennourKerPro/note-everything → Settings → Pages**, saisis `notes.abdennour.tech` dans **Custom domain**, puis enregistre. La source de publication est **GitHub Actions**. [Réglages Pages du dépôt](https://github.com/AbdennourKerPro/note-everything/settings/pages)
5. Dans **Cloudflare → abdennour.tech → DNS → Records**, recherche `notes`. Si un CNAME existe pour ce nom, modifie-le. Si aucun enregistrement spécifique à `notes` n’existe, crée celui-ci.

   | Champ | Valeur |
   |---|---|
   | Type | `CNAME` |
   | Nom | `notes` |
   | Cible | `abdennourkerpro.github.io` |
   | Proxy | **DNS only** (nuage gris) |
   | TTL | Auto |

   La cible est le nom d’hôte GitHub Pages du compte. Si Cloudflare liste des enregistrements A ou AAAA au nom exact `notes`, identifie d’abord leur destination. Un CNAME au même nom exige leur remplacement. [Configurer un sous-domaine GitHub Pages](https://docs.github.com/en/pages/configuring-a-custom-domain-for-your-github-pages-site/managing-a-custom-domain-for-your-github-pages-site) · [Modes proxy Cloudflare](https://developers.cloudflare.com/dns/proxy-status/)
6. Après validation du DNS et émission du certificat par GitHub, active **Enforce HTTPS** dans **Settings → Pages**. Lance **Actions → Deploy daily log to Pages → Run workflow → main**. Le workflow lit le chemin publié par GitHub Pages et génère les ressources à la racine du sous-domaine. Pour un build manuel, laisse `NEXT_PUBLIC_BASE_PATH` vide. [Configuration officielle du workflow](https://github.com/actions/configure-pages/blob/v5/action.yml)
7. Ouvre `https://notes.abdennour.tech/` et reconnecte-toi avec GitHub. Vérifie que le retour ouvre le carnet sur ce même domaine et qu’une note enregistrée est visible. Les sessions et brouillons locaux appartiennent à leur adresse d’origine. Enregistre tes brouillons ouverts sur l’ancienne adresse avant la bascule.

Pour contrôler le DNS, `dig +short notes.abdennour.tech CNAME` doit renvoyer `abdennourkerpro.github.io.`. Si le carnet s’affiche sans styles ou si des fichiers sous `/note-everything/_next/` renvoient une 404, relance le workflow après l’enregistrement du domaine et vérifie que le build charge ses fichiers sous `/_next/`.

Si `curl -I https://notes.abdennour.tech/` renvoie `x-vercel-error: DEPLOYMENT_NOT_FOUND`, le trafic arrive encore chez Vercel. Vérifie la cible et le mode proxy de l’enregistrement `notes` dans Cloudflare. Si une entrée générique `*` couvre le sous-domaine, ajoute l’entrée spécifique `notes` et garde la générique pour les autres hôtes.

## Upgrade an existing daily log

1. In your existing Supabase project, open **SQL Editor → New query**. Run the entire [folder notebook migration](../supabase/migrations/20261202230000_folder_notebook.sql) once. It adds folders, formatting and search. Existing notes appear at the root of their current space with their dates and contents.
2. Deploy the new GitHub Pages build after the migration succeeds. For GitHub Actions, pushing the changes to `main` triggers the workflow. With a separate public publishing repository, rebuild and copy the new static export as described in step 3.
3. Open an existing note from **Racine** and search for it by its displayed date. Create a test folder and a formatted note, and reload the app to verify that the note and its formatting were saved.

## 1. Create the Supabase project

1. In the [Supabase dashboard](https://supabase.com/dashboard), create a project in a **Free** organization. Choose a nearby region and save the generated database password in your password manager.
2. Open **SQL Editor → New query**. Run the [daily log migration](../supabase/migrations/20261202210000_daily_log.sql) first, then the [folder notebook migration](../supabase/migrations/20261202230000_folder_notebook.sql). Run each file in full once.
3. Open **Integrations → Data API → Settings**. Ensure that the Data API is enabled. Under **Exposed schemas**, add `notes_api`. Keep `notes_private` out of this list. Leave the existing schemas alone if this is a project you already use.
4. Copy the project URL from **Connect** and the **Publishable key** from **Project Settings → API Keys**. The key must start with `sb_publishable_`. You’ll use these two values when building the app. Keep the Supabase secret key, service-role key and database password out of the web build. [Custom schemas](https://supabase.com/docs/guides/api/using-custom-schemas) · [API keys](https://supabase.com/docs/guides/api/api-keys)

## 2. Configure GitHub sign-in

1. Open [GitHub → Settings → Developer settings → OAuth Apps](https://github.com/settings/developers). Select **New OAuth App**.
2. Enter these values and register the app. Replace `PROJECT_REF` with the identifier in your Supabase project URL.

   | GitHub OAuth field | Value |
   |---|---|
   | Application name | `Note Everything` |
   | Homepage URL | `https://abdennourkerpro.github.io/note-everything/` |
   | Authorization callback URL | `https://PROJECT_REF.supabase.co/auth/v1/callback` |
   | Enable Device Flow | Unchecked |

3. Copy the **Client ID**, then select **Generate a new client secret**. In Supabase, go to **Authentication → Sign In / Providers → GitHub**. Enable GitHub, paste the Client ID and Client Secret, and save. Store the secret in Supabase and your password manager. [GitHub sign-in with Supabase](https://supabase.com/docs/guides/auth/social-sign-in/auth-github)
4. In Supabase **Authentication → URL Configuration**, set **Site URL** to `https://abdennourkerpro.github.io/note-everything/`. Under **Redirect URLs**, add that same URL with the trailing slash. Add `http://localhost:3000/` if you want to test locally. Keep user sign-ups enabled until your first sign-in creates your Supabase user. [Redirect URLs](https://supabase.com/docs/guides/auth/redirect-urls)

## 3. Publish on GitHub Pages

On GitHub Free, the publishing repository must be public. The site serves the compiled app. Sign-in, notes and database access rules live in Supabase. [GitHub Pages availability](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages)

### If the source repository is public

1. In the repository, open **Settings → Secrets and variables → Actions → Variables**. Add the following **repository variables**. [GitHub Actions variables](https://docs.github.com/en/actions/how-tos/write-workflows/choose-what-workflows-do/use-variables)

   | Name | Value |
   |---|---|
   | `NEXT_PUBLIC_SUPABASE_URL` | `https://PROJECT_REF.supabase.co` |
   | `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Your `sb_publishable_…` key |

2. Open **Settings → Pages**. Under **Build and deployment**, choose **GitHub Actions** as the source.
3. Push the implementation to `main`. The included [Pages workflow](../.github/workflows/pages.yml) builds and deploys the static export. You can also run **Actions → Deploy daily log to Pages → Run workflow → main**. When the deployment completes, open the URL shown under **Settings → Pages**. [Pages publishing settings](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)

### If the source repository stays private

1. Create a separate **public** GitHub repository such as `note-everything-web`. Initialize it with a README so the `main` branch exists. In **Settings → Pages**, choose **Deploy from a branch**, then **main → / (root)**.
2. Copy [.env.example](../.env.example) to `.env.local` in the source checkout. Set the project URL and publishable key. For this build, set the base path to the name of the public publishing repository.

   ```bash
   npm ci
   NEXT_PUBLIC_BASE_PATH=/note-everything-web npm run build
   ```

3. Clone the publishing repository into a sibling directory. Copy the **contents** of `out/` into that checkout, including `.nojekyll`, then commit and push to its `main` branch. From the source checkout, for the example repository name:

   ```bash
   git clone https://github.com/AbdennourKerPro/note-everything-web.git ../note-everything-web
   cp -a out/. ../note-everything-web/
   git -C ../note-everything-web add .
   git -C ../note-everything-web commit -m "Publish Note Everything"
   git -C ../note-everything-web push origin main
   ```

4. Use `https://abdennourkerpro.github.io/note-everything-web/` in both Supabase URL Configuration fields and the OAuth app’s **Homepage URL**. The GitHub OAuth **callback URL** still points to Supabase.

## 4. Enroll your account and verify

1. Open the published app and choose **Se connecter avec GitHub**. Sign in with your own GitHub account. The app will show **Accès propriétaire requis** until enrollment.
2. In Supabase **Authentication → Users**, verify the GitHub identity of the user you just created and copy its **User UID**. In **SQL Editor**, run this statement with that UUID:

   ```sql
   insert into notes_private.profiles (owner_id)
   values ('REPLACE_WITH_YOUR_SUPABASE_USER_UUID'::uuid)
   on conflict (owner_id) do nothing;
   ```

3. Return to the app, select **Réessayer**, and confirm your timezone. Travail and Personnel appear after setup. In Supabase **Authentication → Sign In / Providers**, turn off **Allow new users to sign up** after your account is enrolled if this project is dedicated to Note Everything.
4. Sign in on a second device. Save a sample note in **Travail** and open it on both devices. Edit it on one device, then try saving a different edit from the older tab. Verify that the app shows the latest saved note and keeps the older draft. Check that the note is absent from **Personnel** and that trash and restore work.
5. Before relying on the app for work notes, run the initial encrypted backup and isolated restore in the [implementation plan](implementation-plan.md#6-verify-portability-and-recovery).

For local development, set the two Supabase values in `.env.local`, leave `NEXT_PUBLIC_BASE_PATH` blank, and run `npm ci` followed by `npm run dev`. Open `http://localhost:3000/` using the exact hostname you allowlisted in Supabase.

## If Supabase says the GitHub provider is disabled

If **Se connecter avec GitHub** opens a Supabase page with `Unsupported provider: provider is not enabled`, check the project reference in that page's hostname. Open that project in Supabase, then go to **Authentication → Sign In / Providers → GitHub**. Turn on **GitHub Enabled**, confirm the OAuth Client ID and Client Secret are filled in, and select **Save**. Reopen the settings to confirm the toggle stayed on. Return to the app and click **Se connecter avec GitHub** again. [Supabase GitHub provider setup](https://supabase.com/docs/guides/auth/social-sign-in/auth-github)

## If the app says to add notes_api to Exposed schemas

This message means the app received `PGRST106` from the Data API. To see the API's response, open your browser's **Network** panel and select **Retry** in the app. Find the request to `/rest/v1/rpc/workspace` and check its hostname and **Response** tab. In Supabase, open that same project and check **Integrations → Data API → Settings → Exposed schemas** for `notes_api`. Save the settings and retry. [Supabase PostgREST error codes](https://supabase.com/docs/guides/api/rest/postgrest-error-codes)

If the dashboard already lists the schema, use **SQL Editor** to verify the migration and check for a role-level override.

```sql
select to_regnamespace('notes_api') as api_schema,
       to_regprocedure('notes_api.workspace(text)') as workspace_function;

select rolconfig from pg_roles where rolname = 'authenticator';
```

If both objects are missing, apply the daily log migration to this project. If the schema exists but the function is missing, check the migration result for an error. If `rolconfig` contains a `pgrst.db_schemas` override that omits `notes_api`, compare it with the dashboard list. When the dashboard list contains every schema you intend to expose, reset the override to let the dashboard manage it. [Supabase troubleshooting guide](https://supabase.com/kb/troubleshooting/pgrst106-the-schema-must-be-one-of-the-following-error-when-querying-an-exposed-schema)

```sql
alter role authenticator reset pgrst.db_schemas;
notify pgrst, 'reload config';
notify pgrst, 'reload schema';
```

If no override exists, run just the two `notify` statements after saving the dashboard settings. Then select **Réessayer** in the app. A successful response opens timezone setup or the notebook. **Accès propriétaire requis** means the API call reached the function and the owner enrollment step is still pending.
