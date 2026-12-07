// ReachConnect v114 - Google Agenda koppelen en ontkoppelen.
//
// Drie ingangen in één functie (verify_jwt staat uit, want Google komt op de
// callback terug zonder token; de andere twee controleren zelf de login):
//   POST { actie: "start" }        + Authorization: Bearer <login-token>
//        -> geeft de Google-toestemmings-URL terug
//   GET  ?code=...&state=...       (Google stuurt de gebruiker hierheen terug)
//        -> wisselt de code om, maakt de agenda "ReachConnect afspraken" aan
//           in zijn Google-account en bewaart het refresh_token
//   POST { actie: "ontkoppelen" }  + Authorization: Bearer <login-token>
//        -> haalt die agenda weg, trekt de toegang in bij Google en wist alles
//
// v173: een medewerker kan MEERDERE Google-accounts koppelen (max 5).
//   - Het eerste account is het hoofdaccount: daar staat de agenda
//     "ReachConnect afspraken" en daar gaan de afspraken heen.
//   - Elk volgend account is een extra account: alleen de bezette tijd.
//   - Koppelt hij een account dat er al is, dan worden alleen de tokens ververst.
//   POST { actie: "ontkoppelen", account_id }  -> 1 account weg
//   POST { actie: "hoofd", account_id }        -> afspraken voortaan naar dit account
//
// Secrets: GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, APP_URL
// Omleidings-URI die in Google Cloud moet staan:
//   https://<project>.supabase.co/functions/v1/google-agenda-oauth
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import {
  AGENDA_NAAM, GOOGLE_SCOPES, TIJDZONE, accessToken, adminClient, clientIp,
  corsHeaders, googleFetch, redirectUri, sha256Hex, teVeel,
} from "./google.ts";

function b64url(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

// e-mailadres uit het id_token halen (alleen om te tonen wie gekoppeld is)
function mailUitIdToken(idToken: string | undefined): string | null {
  try {
    if (!idToken) return null;
    const deel = idToken.split(".")[1];
    const json = JSON.parse(atob(deel.replace(/-/g, "+").replace(/_/g, "/")));
    return json.email || null;
  } catch { return null; }
}

function terugNaarApp(status: string, melding?: string): Response {
  const app = (Deno.env.get("APP_URL") || "https://leadgendash.netlify.app").replace(/\/$/, "");
  const url = new URL(`${app}/agenda`);
  url.searchParams.set("google", status);
  if (melding) url.searchParams.set("melding", melding);
  return new Response(null, { status: 302, headers: { Location: url.toString() } });
}

const MAX_ACCOUNTS = 5;

// De eigen agenda "ReachConnect afspraken" aanmaken in een Google-account.
async function maakAgenda(token: string): Promise<string> {
  const calRes = await googleFetch(token, "https://www.googleapis.com/calendar/v3/calendars", {
    method: "POST",
    body: JSON.stringify({
      summary: AGENDA_NAAM,
      description: "Afspraken vanuit ReachConnect. Wijzigingen doe je in ReachConnect, niet hier.",
      timeZone: TIJDZONE,
    }),
  });
  const cal = await calRes.json().catch(() => ({}));
  if (!calRes.ok || !cal.id) throw new Error(String(cal?.error?.message || "Kon de agenda niet aanmaken in Google"));
  return cal.id as string;
}

// Bezette tijd meteen ophalen, zodat je niet op de ronde van elk kwartier wacht.
// deno-lint-ignore no-explicit-any
async function busyNu(admin: any, userId: string) {
  try {
    const { data: sleutel } = await admin.rpc("google_agenda_key");
    if (!sleutel) return;
    await fetch(`${Deno.env.get("SUPABASE_URL")}/functions/v1/google-agenda-busy`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-google-agenda-key": String(sleutel) },
      body: JSON.stringify({ user_id: userId }),
      signal: AbortSignal.timeout(8000),
    });
  } catch (e) {
    console.warn("busyNu mislukt (komt bij de volgende ronde)", String(e));
  }
}

// Afspraken voortaan naar DIT account. Volgorde is bewust: eerst de agenda in
// het nieuwe account (mislukt dat, dan verandert er niets), dan wisselen, dan
// de komende afspraken opnieuw naar Google sturen. google-agenda-push haalt het
// oude event zelf weg uit de vorige agenda.
// deno-lint-ignore no-explicit-any
async function maakHoofd(admin: any, account: Record<string, any>): Promise<number> {
  let calendarId: string | null = account.calendar_id || null;
  if (!calendarId) {
    const token = await accessToken(admin, account);
    calendarId = await maakAgenda(token);
    await admin.from("google_agenda_accounts").update({ calendar_id: calendarId }).eq("id", account.id);
  }
  const { error } = await admin.rpc("google_agenda_hoofd_zetten", { p_user: account.user_id, p_id: account.id });
  if (error) throw new Error(error.message);

  const vanaf = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const { data: leads } = await admin
    .from("leads").select("id")
    .eq("assigned_to", account.user_id)
    .is("deleted_at", null)
    .in("status", ["afspraak_gemaakt", "deal"])
    .gte("appointment_at", vanaf)
    .order("appointment_at", { ascending: true })
    .limit(200);
  let n = 0;
  for (const l of leads || []) {
    const { error: pushFout } = await admin.rpc("google_agenda_push", { p_lead: l.id });
    if (!pushFout) n++;
  }
  return n;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

  const admin = adminClient();
  const clientId = Deno.env.get("GOOGLE_CLIENT_ID");
  const clientSecret = Deno.env.get("GOOGLE_CLIENT_SECRET");
  const url = new URL(req.url);

  // ---------------------------------------------------------------- callback
  if (req.method === "GET" && (url.searchParams.has("code") || url.searchParams.has("error"))) {
    if (await teVeel(`google-agenda-cb:${clientIp(req)}`, 30, 600)) {
      return terugNaarApp("fout", "Te veel pogingen, probeer het straks opnieuw");
    }
    if (url.searchParams.get("error")) return terugNaarApp("geannuleerd");
    if (!clientId || !clientSecret) return terugNaarApp("fout", "Google-sleutels ontbreken");

    const state = url.searchParams.get("state") || "";
    const stateHash = await sha256Hex(state);
    const { data: rij } = await admin
      .from("google_agenda_oauth_states")
      .select("user_id, expires_at")
      .eq("state_hash", stateHash)
      .maybeSingle();
    if (!rij) return terugNaarApp("fout", "Koppelverzoek niet herkend, probeer opnieuw");
    await admin.from("google_agenda_oauth_states").delete().eq("state_hash", stateHash);
    if (new Date(rij.expires_at).getTime() < Date.now()) {
      return terugNaarApp("fout", "Koppelverzoek verlopen, probeer opnieuw");
    }

    // 1. code omwisselen voor tokens
    const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code: url.searchParams.get("code") || "",
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: redirectUri(),
        grant_type: "authorization_code",
      }),
    });
    const tok = await tokenRes.json().catch(() => ({}));
    if (!tokenRes.ok || !tok.access_token) {
      return terugNaarApp("fout", String(tok?.error_description || tok?.error || "Google gaf geen toegang"));
    }
    if (!tok.refresh_token) {
      return terugNaarApp("fout", "Google gaf geen blijvende toegang. Haal ReachConnect weg bij je Google-accountinstellingen en koppel opnieuw.");
    }

    // 2. (v173) Welk Google-account is dit, en heeft deze medewerker het al?
    const email = mailUitIdToken(tok.id_token);
    if (!email) return terugNaarApp("fout", "Google gaf geen e-mailadres door. Probeer het opnieuw.");

    const { data: alle } = await admin
      .from("google_agenda_accounts").select("id, google_email, calendar_id, is_hoofd").eq("user_id", rij.user_id);
    const lijst = alle || [];
    const zelfde = lijst.find((a) => String(a.google_email || "").toLowerCase() === email.toLowerCase()) || null;
    if (!zelfde && lijst.length >= MAX_ACCOUNTS) {
      return terugNaarApp("fout", `Je kunt maximaal ${MAX_ACCOUNTS} Google-accounts koppelen.`);
    }
    // Eerste account = hoofdaccount. Een bestaand account houdt zijn rol.
    const wordtHoofd = zelfde ? !!zelfde.is_hoofd : !lijst.some((a) => a.is_hoofd);

    // 3. Alleen het hoofdaccount krijgt de agenda "ReachConnect afspraken".
    let calendarId: string | null = zelfde?.calendar_id || null;
    if (wordtHoofd && !calendarId) {
      try { calendarId = await maakAgenda(tok.access_token); }
      catch (e) { return terugNaarApp("fout", e instanceof Error ? e.message : "Kon de agenda niet aanmaken in Google"); }
    }

    const tokens = {
      refresh_token: tok.refresh_token,
      access_token: tok.access_token,
      access_token_expires_at: new Date(Date.now() + Number(tok.expires_in || 3600) * 1000).toISOString(),
      calendar_id: calendarId,
      opnieuw_koppelen: false,
      last_error: null,
      last_error_at: null,
    };

    if (zelfde) {
      const { error: opslagFout } = await admin.from("google_agenda_accounts").update(tokens).eq("id", zelfde.id);
      if (opslagFout) return terugNaarApp("fout", "Kon de koppeling niet opslaan");
    } else {
      const { data: prof } = await admin
        .from("profiles").select("organization_id").eq("id", rij.user_id).maybeSingle();
      const { error: opslagFout } = await admin.from("google_agenda_accounts").insert({
        ...tokens,
        user_id: rij.user_id,
        organization_id: prof?.organization_id || null,
        google_email: email,
        is_hoofd: wordtHoofd,
        connected_at: new Date().toISOString(),
      });
      if (opslagFout) return terugNaarApp("fout", "Kon de koppeling niet opslaan");
    }

    await busyNu(admin, rij.user_id);

    return terugNaarApp("gekoppeld");
  }

  // ------------------------------------------------------------ ingelogd deel
  const jwt = (req.headers.get("Authorization") || "").replace(/^Bearer /i, "");
  if (!jwt) return json({ error: "Niet ingelogd" }, 401);
  const { data: userData, error: userErr } = await admin.auth.getUser(jwt);
  const gebruiker = userData?.user;
  if (userErr || !gebruiker) return json({ error: "Niet ingelogd" }, 401);

  let body: Record<string, unknown> = {};
  try { body = await req.json(); } catch { /* leeg */ }
  const actie = String(body.actie || "start");

  if (await teVeel(`google-agenda-oauth:${gebruiker.id}`, 20, 600)) {
    return json({ error: "Te veel pogingen. Probeer het over tien minuten opnieuw." }, 429);
  }

  // -------------------------------------------------------------- koppelen
  if (actie === "start") {
    if (!clientId) return json({ error: "De Google-koppeling is nog niet ingesteld (GOOGLE_CLIENT_ID ontbreekt)." }, 400);
    const state = b64url(crypto.getRandomValues(new Uint8Array(32)));
    const { error } = await admin.from("google_agenda_oauth_states").insert({
      state_hash: await sha256Hex(state),
      user_id: gebruiker.id,
      expires_at: new Date(Date.now() + 15 * 60 * 1000).toISOString(),
    });
    if (error) return json({ error: "Kon het koppelverzoek niet klaarzetten" }, 500);

    const auth = new URL("https://accounts.google.com/o/oauth2/v2/auth");
    auth.searchParams.set("client_id", clientId);
    auth.searchParams.set("redirect_uri", redirectUri());
    auth.searchParams.set("response_type", "code");
    auth.searchParams.set("scope", GOOGLE_SCOPES);
    auth.searchParams.set("access_type", "offline");
    auth.searchParams.set("prompt", "consent select_account"); // v173: altijd kiezen welk account
    auth.searchParams.set("include_granted_scopes", "true");
    auth.searchParams.set("state", state);
    return json({ url: auth.toString() });
  }

  // ------------------------------------------------------------ ontkoppelen
  if (actie === "ontkoppelen") {
    const { data: eigen } = await admin
      .from("google_agenda_accounts").select("*").eq("user_id", gebruiker.id).order("connected_at", { ascending: true });
    const lijst = eigen || [];
    if (lijst.length === 0) return json({ ok: true, melding: "Er was geen koppeling" });

    // v173: per account. Zonder account_id (oude versie van de app) alleen als er maar 1 is.
    const accountId = body.account_id ? String(body.account_id) : null;
    const account = accountId ? lijst.find((a) => a.id === accountId) : (lijst.length === 1 ? lijst[0] : null);
    if (!account) {
      return json({ error: accountId ? "Dit Google-account is niet van jou" : "Ververs de pagina en kies welk account je wilt ontkoppelen." }, 400);
    }

    // Best effort: onze eigen agenda weghalen en de toegang intrekken.
    try {
      const token = await accessToken(admin, account);
      if (account.calendar_id) {
        await googleFetch(token, `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(account.calendar_id)}`, { method: "DELETE" });
      }
      await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(account.refresh_token)}`, { method: "POST" });
    } catch (e) {
      console.warn("ontkoppelen: opruimen bij Google mislukt", String(e));
    }

    if (account.calendar_id) {
      await admin.from("google_agenda_events").delete().eq("user_id", gebruiker.id).eq("calendar_id", account.calendar_id);
    }
    await admin.from("agenda_blocks").delete().eq("user_id", gebruiker.id).eq("bron", "google").eq("google_account_id", account.id);
    await admin.from("agenda_blocks").delete().eq("user_id", gebruiker.id).eq("bron", "google").is("google_account_id", null);
    await admin.from("google_agenda_accounts").delete().eq("id", account.id);

    // Was dit het hoofdaccount en is er nog een ander? Dan wordt het oudste
    // werkende account het nieuwe hoofdaccount, zodat afspraken blijven aankomen.
    let nieuwHoofd: string | null = null;
    if (account.is_hoofd) {
      const opvolger = lijst.find((a) => a.id !== account.id && !a.opnieuw_koppelen);
      if (opvolger) {
        try { await maakHoofd(admin, opvolger); nieuwHoofd = opvolger.google_email || null; }
        catch (e) { console.warn("ontkoppelen: nieuw hoofdaccount zetten mislukt", String(e)); }
      }
    }
    return json({ ok: true, nieuw_hoofd: nieuwHoofd });
  }

  // ------------------------------------------------- afspraken naar dit account
  if (actie === "hoofd") {
    const accountId = String(body.account_id || "");
    const { data: account } = await admin
      .from("google_agenda_accounts").select("*").eq("id", accountId).eq("user_id", gebruiker.id).maybeSingle();
    if (!account) return json({ error: "Dit Google-account is niet van jou" }, 400);
    if (account.opnieuw_koppelen) return json({ error: "Koppel dit account eerst opnieuw." }, 400);
    if (account.is_hoofd) return json({ ok: true, verplaatst: 0 });
    try {
      const n = await maakHoofd(admin, account);
      return json({ ok: true, verplaatst: n });
    } catch (e) {
      return json({ error: e instanceof Error ? e.message : "Wisselen is niet gelukt" }, 400);
    }
  }

  return json({ error: "Onbekende actie" }, 400);
});
