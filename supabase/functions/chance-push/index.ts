import webpush from "npm:web-push@3.6.7";

type Delivery = {
  room_code:string; member:string; chance:number; expires_ms:number;
  destination:{endpoint:string; keys:{auth:string;p256dh:string}; path:string}
};

const env = (name: string) => Deno.env.get(name) || "";

async function rpc(name: string, body: object) {
  const key = env("SUPABASE_SERVICE_ROLE_KEY");
  const response = await fetch(env("SUPABASE_URL") + "/rest/v1/rpc/" + name, {
    method: "POST",
    headers: {"apikey": key, "Authorization": "Bearer " + key, "Content-Type": "application/json"},
    body: JSON.stringify(body)
  });
  if (!response.ok) throw new Error("Push storage is unavailable");
  return response.status === 204 ? null : await response.json();
}

function isPushProvider(value: string) {
  const url = new URL(value);
  if (url.protocol !== "https:" || url.port || url.username || url.password) return false;
  return ["fcm.googleapis.com","web.push.apple.com","updates.push.services.mozilla.com"].includes(url.hostname)
    || url.hostname.endsWith(".notify.windows.com") || url.hostname.endsWith(".push.apple.com");
}

async function deliver(job: Delivery) {
  const destination = job.destination;
  const finish = (gone: boolean) => rpc("bc_push_finish", {
    room_code:job.room_code, member:job.member, chance:job.chance, endpoint:destination.endpoint, gone
  });
  if (!isPushProvider(destination.endpoint)) { await finish(true); return; }
  const ttl = Math.ceil((Number(job.expires_ms) - Date.now()) / 1000);
  if (ttl < 1) return;
  const payload = JSON.stringify({
    room:job.room_code, attempt:job.chance, expiresAt:job.expires_ms, path:destination.path
  });
  const request = webpush.generateRequestDetails(destination, payload, {
    TTL: ttl, urgency: "high", vapidDetails: {
      subject: env("VAPID_SUBJECT"), publicKey: env("VAPID_PUBLIC_KEY"), privateKey: env("VAPID_PRIVATE_KEY")
    }
  });
  const response = await fetch(destination.endpoint, {
    method:"POST", redirect:"error", headers:request.headers, body:request.body, signal:AbortSignal.timeout(6000)
  });
  if (response.ok) await finish(false);
  if (response.status === 404 || response.status === 410) await finish(true);
}

Deno.serve(async request => {
  if (request.method !== "POST") return new Response(null, {status:405});
  const jobKey = env("BC_PUSH_JOB_KEY");
  if (!jobKey || request.headers.get("X-Chance-Job-Key") !== jobKey) return new Response(null, {status:403});
  if (!env("VAPID_PRIVATE_KEY") || !env("VAPID_PUBLIC_KEY") || !env("VAPID_SUBJECT")) {
    return new Response("Configure VAPID before running this job.", {status:503});
  }
  try {
    const jobs:Delivery[] = await rpc("bc_push_claim", {});
    const results = await Promise.allSettled(jobs.map(deliver));
    return Response.json({claimed:jobs.length, failed:results.filter(r=>r.status==="rejected").length});
  } catch {
    return new Response("Could not run the push job.", {status:503});
  }
});
