# By Chance

[Open By Chance](https://by-chance-social-club.flintbuilds.chatgpt.site/) on a phone to create a profile, discover people by personality, and see your matches. The live app uses Supabase Auth, PostgreSQL and Realtime.

Choose a username, add up to three photos and a conversation prompt, then answer ten multiple-choice questions. The **Swipe** tab shows one profile at a time. You can keep browsing after a match and revisit connections in Matches. The rehearsal feed includes fictional people with generated portraits. Their simulated responses are separate from real mutual likes and calls.

Real profiles enter a private directory once published. The service checks the current access token with Supabase, recommends people by personality, and grants each participant their invitation after both have liked each other. A match can receive up to three randomly timed opportunities for a three-minute video call. The two-person invitation route isolates the participants in a dedicated room.

## Run locally

Use Node.js 22.12 or later. The browser client is included in this repository.

```sh
node server.mjs
```

You can also use `npm start`. Open http://localhost:3000. Set `PORT` to change the listening port. With no Supabase settings, the local server stores demo rooms in memory. Restarting it clears them.

## Use Supabase

Supabase Auth supports anonymous guest profiles and email accounts. Email confirmation depends on your project settings. PostgreSQL stores profiles, likes, invitation windows and call state. The database function verifies room membership and applies each change in a transaction. Supabase Realtime tells connected clients when to read updated room state or exchange WebRTC signaling.

### Hosted Supabase project

1. Enable **Allow anonymous sign-ins** in the project's Authentication settings.
2. Run the SQL in `supabase/migrations` in filename order using the project's SQL Editor or your usual migration workflow. The initial migration includes discovery. If you already installed an earlier version that lacks the `bc_find_match` function, apply `supabase/upgrades/open-discovery.sql` once. The client also supports profile details on the original schema. The optional `supabase/upgrades/profile-details.sql` stores them in separate JSON fields.
3. Copy the project URL and its publishable key (or legacy anon key). Start the app with both values in its environment.

```sh
export SUPABASE_URL='https://YOUR_PROJECT.supabase.co'
export SUPABASE_ANON_KEY='YOUR_PUBLISHABLE_KEY'
node server.mjs
```

The app serves this configuration to the browser. Only supply a publishable or anon key here. Keep the secret key, service-role key and database password private.

### Self-hosted Supabase rehearsal

With Docker Engine and the Compose plugin available, run the following from the repository root on Linux or macOS.

```sh
sh infra/start.sh
node server.mjs
```

The script starts PostgreSQL, GoTrue, PostgREST, Realtime and an HTTP gateway. It generates credentials outside the checkout and runs the migration. The app proxies Supabase requests and WebSockets through its own origin. The local gateway listens on port 54321. Keep the generated state directory for later runs.

## Rehearse the two-person flow

Use two phones with camera and microphone permissions on an HTTPS origin. Give each participant a separate seat link with the same new, unguessable pair ID. For example, generate a fresh pair of links with this command.

```sh
node -e "const id=crypto.randomUUID(); for(const seat of ['a','b']) console.log('https://by-chance-social-club.flintbuilds.chatgpt.site/?pair='+id+'&seat='+seat)"
```

Open one link on each phone. Each participant signs up, chooses their own profile details and photos, and answers the quiz. Both participants open **Swipe** and like their partner. Their connection appears in **Matches**; tap it and choose **Open a demo chance** to send the invitation immediately. Keep both pages open. Once both participants join, they share one three-minute deadline. Either person can hang up early. Leave all three invitations unanswered to see a connection close.

For alerts after a page closes, see [hosted Web Push setup](supabase/push/README.md). Video travels between browsers over WebRTC. Some networks require a TURN relay. The personality score is a playful compatibility estimate.

## Worker build

Run `npm ci` followed by `npm run build` to create `dist/server/index.js`. The Worker serves the same mobile interface and uses hosted Supabase. To use your own project, configure `SUPABASE_URL` and `SUPABASE_ANON_KEY` on the Worker. Bind a private R2 bucket named `BUCKET` for the multi-person swipe directory. Raw profiles and one-sided likes stay in the bucket. The Worker verifies Supabase identity on each directory request. R2 conditional writes keep simultaneous likes and matches consistent. With no bucket, the normal flow uses the existing database introduction queue. Real-time invitation state and calls use Supabase in both modes.

For a separate rehearsal deployment backed by D1, set `BACKEND=demo`, bind the database as `DB` and apply the migrations under `site-backend/drizzle` in order. A Sites hosting manifest can be supplied in `.openai/hosting.json`.

## Source

- `accounts.js` and `onboarding.js` handle sign-in, profile creation, photos and editing. `quiz.js` handles the ten questions.
- `feed.js` renders swipe cards. `directory.js` and `site-backend/directory.js` implement authenticated real profiles and multi-person matching.
- `supabase-adapter.js` and `supabase/migrations/` implement the Supabase room workflow.
- `call.js` handles camera, microphone, WebRTC and the shared deadline.
- `server.mjs`, `demo-adapter.js` and `room-engine.js` support the local rehearsal server.
- `site-backend/` implements the room API for the hosted demo worker.
