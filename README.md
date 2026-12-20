# MILICA GELUK – FOOTBALL TIPS

Statički sajt (`index.html` + `config.js`) za GitHub Pages. Umesto Netlify funkcija koristi Supabase Edge Function `api` i Supabase bazu.

## Struktura

- `index.html` – ceo sajt: dizajn, analiza utakmica (H2H, 3+, GG, GG prvo poluvreme), FREE/VIP tipovi, prijava, registracija i admin panel.
- `config.js` – javni Supabase URL i anon ključ (nije tajna).
- `supabase/schema.sql` – tabele u bazi.
- `supabase/functions/api/index.ts` – backend (registracija, prijava, VIP, admin, tipovi).
- `.github/workflows/pages.yml` – automatsko objavljivanje na GitHub Pages.

## Podešavanje Supabase (jednom)

1. Napravi projekat na supabase.com (ili otvori postojeći).
2. U **SQL Editor** pokreni sadržaj fajla `supabase/schema.sql`.
3. U `config.js` upiši `SUPABASE_URL` i `SUPABASE_ANON_KEY` iz **Project Settings → API**.
   Anon ključ je javni. Service role ključ ne ide u sajt.
4. Postavi backend funkciju (Supabase CLI, prijavljen na svoj nalog):

   ```bash
   supabase link --project-ref <project-ref>
   supabase functions deploy api --no-verify-jwt
   ```

   `supabase/config.toml` već ima `verify_jwt = false` za funkciju `api`, jer sajt koristi sopstvene sesijske tokene.
5. Prva administratorka: registruj se na sajtu, pa u SQL Editor-u pokreni:

   ```sql
   update public.mg_users set role = 'admin' where email = 'tvoja-adresa@primer.com';
   ```

   Alternativa: postavi tajnu `ADMIN_EMAIL` u Supabase (Edge Functions → Secrets). Tada nalog sa tim emailom odmah dobija admin ulogu pri registraciji.

## GitHub Pages (jednom)

1. Repo → **Settings → Pages → Build and deployment → Source: GitHub Actions**.
2. Svaki push na `main` pokreće workflow i objavljuje sajt na `https://<korisnik>.github.io/<repo>/`.

## Napomena o podacima

Analiza utakmica (H2H, 3+, GG, GG prvo poluvreme) se računa u pregledaču iz javnih CSV/JSON izvora (Open Matchday i OpenFootball na GitHubu). To radi na GitHub Pages bez servera.
