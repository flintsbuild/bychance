# Background chance alerts

The demo shows a system notification on supported browsers after the participant selects **Enable alerts**. Keep the room open for this mode. The optional setup below lets a hosted Supabase project notify both participants while their apps are closed.

1. Apply the base By Chance migration, then execute `supabase/push/schema.sql` once in the hosted project's SQL Editor. It stores browser subscriptions privately and gives the scheduled sender access to pending opportunities.
2. Generate a VAPID key pair with `npx web-push generate-vapid-keys`. Configure the public half as `VAPID_PUBLIC_KEY` on the web host. In the Supabase Edge Function secrets, set `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` (a contact `mailto:` URI), and `BC_PUSH_JOB_KEY` (a random secret). The service role and private VAPID key belong only on the server.
3. Deploy the function with `supabase functions deploy chance-push --no-verify-jwt`. It authenticates scheduler requests with the job key. It uses the project's built-in `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`.
4. Enable Supabase Cron, `pg_net`, and Vault. In Vault, create secrets named `chance_push_job_key` with the same job key and `chance_push_url` with `https://<project-ref>.supabase.co/functions/v1/chance-push`. Schedule a POST every 10 seconds so the sender can catch each 45-second invitation window.

```sql
select cron.schedule(
  'by-chance-push',
  '10 seconds',
  $job$
    select net.http_post(
      url := (select decrypted_secret from vault.decrypted_secrets where name = 'chance_push_url'),
      headers := jsonb_build_object(
        'Content-Type','application/json',
        'X-Chance-Job-Key',(select decrypted_secret from vault.decrypted_secrets where name = 'chance_push_job_key')
      ),
      body := '{}'::jsonb,
      timeout_milliseconds := 10000
    );
  $job$
);
```

5. In an HTTPS app configured with Supabase and the public VAPID key, participants select **Enable alerts** in their own room. The app calls `enableAlerts({vapidPublicKey, adapter, room})` from that tap and opens the Supabase adapter with `rememberSession: true` to restore the same anonymous identity. On supported iPhones, participants must first add the app to the Home Screen and open the installed app. Delivery timing is controlled by the browser and operating system.

An expired invitation is suppressed by the service worker. The sender retries temporary delivery failures until the invitation expires and removes subscriptions rejected as gone by the browser's push provider. To stop the scheduled job, run `select cron.unschedule('by-chance-push');`.
