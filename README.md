# By Chance

[Open the live app](https://by-chance-social-club.flintbuilds.chatgpt.site/). The public app uses hosted Supabase Auth, PostgreSQL and Realtime. Select **Try the demo** to create a fresh pair of participant links.

By Chance is a mobile dating prototype for two people. Each person answers ten quick personality questions. They see one introduction at a time, can like or pass, and get a match when both choose each other. A match opens a chance to talk on video for three minutes.

Normal signup introduces the person to a compatible participant already waiting, using waiting time to break ties. A participant sees one introduction at a time and can return to their current room. Private invitations and the two-person demo keep their participants together. Four fictional profiles let participants try swipes before their live introduction. Each profile includes interests, a conversation prompt and a personal answer. Choices on sample cards are practice.

## Run locally

Use Node.js 22.12 or later. The browser client is included in this repository.

```sh
node server.mjs
```

You can also use `npm start`. Open http://localhost:3000. Set `PORT` to change the listening port. With no Supabase settings, the local server stores demo rooms in memory. Restarting it clears them.

## Use Supabase

Supabase Auth gives each browser session an anonymous identity. PostgreSQL stores profiles, likes, invitation windows and call state. The database function verifies room membership and applies each change in a transaction. Supabase Realtime tells connected clients when to read updated room state or exchange WebRTC signaling.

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

1. Use two phones, or two separate browser profiles for a dry run. For actual phones, serve the app at an HTTPS address both phones can open. Camera and microphone access also work on localhost when rehearsing on one computer.
2. Choose **Try the demo** and copy the partner link to the second device. Continue as Maya on one device and Leo on the other. Each person can also take the quiz and build their own profile.
3. Swipe or tap through the four labeled sample profiles. Like the live introduction on each device. The app shows the mutual match and waits before inviting the pair to talk. Keep both pages open to see the invitation.
4. For a faster pitch, select **Open a demo chance**. Join on both devices within the invitation window. Allow camera and microphone access. The shared three-minute timer begins when both participants join. Either participant can hang up early.
5. To demonstrate a missed connection, leave the invitation unanswered. After three missed chances, the connection closes.

The short invitation schedule is tuned for a live demonstration. For the default demo, leave both rooms open to receive invitations. For notifications after the page has closed, follow the [hosted Web Push setup](supabase/push/README.md). Video travels between browsers over WebRTC. On networks that prevent direct connections, a TURN relay may be needed. Personality scores are playful compatibility estimates.

## Worker build

Run `npm ci` followed by `npm run build` to create `dist/server/index.js`. The Worker serves the same mobile interface and uses hosted Supabase. To use your own project, configure `SUPABASE_URL` and `SUPABASE_ANON_KEY` on the Worker.

For a separate rehearsal deployment backed by D1, set `BACKEND=demo`, bind the database as `DB` and apply the migrations under `site-backend/drizzle` in order. A Sites hosting manifest can be supplied in `.openai/hosting.json`.

## Source

- `quiz.js` handles the ten questions, personality result and adult profile form.
- `supabase-adapter.js` and `supabase/migrations/` implement the Supabase room workflow.
- `call.js` handles camera, microphone, WebRTC and the shared deadline.
- `server.mjs`, `demo-adapter.js` and `room-engine.js` support the local rehearsal server.
- `site-backend/` implements the room API for the hosted demo worker.
