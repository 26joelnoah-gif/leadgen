# ReachConnect — Project Visie & Context

> Werk je hier vanuit Antigravity (Minimax of Gemini)? Lees eerst `.agents/rules/00-start-here.md`, dat wordt automatisch geladen en verwijst hierheen terug. Dit bestand blijft de volledige bron van waarheid voor alle AI's op dit project.

## Eigenaar
Noah Ando — info@reachconnect.nl

## Hoe er gewerkt wordt
- Claude Code is de standaard voor bouwen aan dit project.
- Antigravity wordt erbij gepakt als de Claude-usage vol zit, en om door de code te bladeren of even een .env-bestand erbij te halen.
- Noah bouwt zelf, zonder programmeerachtergrond. Leg keuzes kort uit in gewone taal, niet in jargon.

## Huidige Status
Werkend CRM/belsysteem voor eigen gebruik:
- Lead management + dialer (WorkInterface)
- Supabase backend (auth, realtime, PostgreSQL)
- Netlify deploy
- Multi-user met rollen (admin/employee)
- Teams, lijsten, flows, payouts

## Visie — Waar naartoe

### Fase 1 (Nu): Intern werkend CRM
Stabiel en betrouwbaar systeem voor eigen sales team.
Prioriteit: bugs fixen, core flows werkend, data betrouwbaar.

### Fase 2: SaaS — Bedrijven als klanten
ReachConnect wordt een platform waar **bedrijven zich aanmelden**.
- Elk bedrijf krijgt eigen omgeving (multi-tenant)
- Eigen leads, eigen team, eigen flows
- Maandelijks abonnement

### Fase 3: Marketplace
Twee-zijdig platform:
- **Bedrijven** plaatsen klussen (lead lijsten die gebeld moeten worden)
- **Freelance appointment setters / sales freelancers** schrijven in op klussen
- Freelancers verdienen **per lead** (deal/afspraak = uitbetaling)
- Platform verdient commissie op elke transactie

### Fase 4: Data Verrijking
- Integraties: Apollo, LinkedIn, KVK, scrapers
- Bedrijven kunnen ruwe data uploaden → platform verrijkt automatisch
- Verrijkte data direct inzetbaar voor bellers

## Kernwaarden van het Platform
- Snelheid voor bellers (minimale clicks per dispositie)
- Transparantie voor opdrachtgevers (realtime stats)
- Eerlijke uitbetaling voor freelancers (per resultaat)

## Tech Stack
- Frontend: React + Vite + Framer Motion
- Backend: Supabase (PostgreSQL + Auth + Realtime)
- Deploy: Netlify
- Styling: Custom CSS dark theme (--bg-dark: #0F1117, --primary: #22C55E, --secondary: #F59E0B)

## Agent Taakverdeling
- **Minimax** (Claude terminal Antigravity): complexe refactors, hooks, logica
- **Gemini Flash** (apart venster Antigravity): snelle targeted fixes, CSS, simpele wijzigingen
- **Claude (Cowork)**: architectuur, bugs vinden, directe fixes, visie bewaken

**2026-09-22:** regels voor Antigravity staan nu ook los in `.agents/rules/` (wordt automatisch geladen, geen copy-paste meer nodig). Losse taak-briefings gaan in `.claude/shared/STATUS.md` (korte momentopname, overschrijven bij elke update). De oude `inbox_*.md`-bestanden zijn verouderd en verplaatst naar `.claude/shared/_archief/`.

## Belangrijke Beslissingen
- WorkInterface = globale overlay via AuthContext (niet prop-based)
- Calling mode = WorkInterface met listId, itereert door leads
- Disposities matchen exact met STATUS_MAP keys
- **ROUTING V17 (2026-08-20):** een lead blijft ALTIJD in zijn projectlijst.
  Een afboeking verandert alleen de status + schrijft een call_log-rij.
  Er worden nooit automatisch lijsten aangemaakt of leads verplaatst.
  flow_settings bepaalt alleen nog toewijzing (agent/none/keep) + notitie-tag.
  DB-trigger tr_lead_flow_automation (v9) is verwijderd — dispositie-logica
  leeft uitsluitend in useLeads.handleLeadDisposition.
- Belwachtrij in WorkInterface = leads uit de lijst zonder eindstatus en
  zonder toekomstige next_contact_date; volgende lead is altijd listLeads[0].
- Quick-disposities (1 klik, geen modal): geen_interesse, onjuiste_timing,
  geen_gehoor, verkeerd_nummer.
- Rapportage (/admin/reports) draait volledig op call_logs:
  beltijd per beller + resultaat per gesprek/lead.

- **BACKOFFICE / MONTEUR-INPLANNEN (v47, 2026-08-26):** sales die nog
  nagebeld moeten worden om de monteur in te plannen staan NIET meer op
  status 'deal' (die is in de gewone verkoop-wachtrij een eindstatus en
  dus onbelbaar voor een gewone beller). Nieuwe status 'bruto_deal' voor
  precies dat tussenmoment. Telt overal (Payouts/Earnings/Dashboard/
  Reports/XP) net zo mee als 'deal' - alleen de sleutel is anders.
  claim_next_backoffice_lead + de backoffice-wachtrij in WorkInterface
  filteren nu op 'bruto_deal'. Import van een backoffice-project
  (ImportLeadsModal) en het live sluiten van een DEAL binnen een
  campagne van het type 'backoffice' (WorkInterface) zetten beide
  'bruto_deal'. Recruitment gebruikt 'deal' nog gewoon voor "aangenomen"
  - andere betekenis van dezelfde status-key, bewust ongemoeid.

- **OFFERTE-TEKENLINK (v65, 2026-09-06, GEBOUWD):** offertes op
  afstand tekenen via /tekenen/<token>. Migratie toegepast, Edge Functions
  offerte-send/offerte-sign live, end-to-end getest. Secrets nog zetten:
  RESEND_API_KEY, RESEND_FROM, APP_URL. Spec: docs/OFFERTE_TEKENLINK_SPEC.md.
  Twee regels: het tekenen (offerte-send / offerte-sign Edge Functions +
  tekenpagina) werkt ALLEEN met de kolommen van public.offertes en kent geen
  pakketten/prijsmodel; afzender en branding komen uit organizations/profiles,
  nooit hardcoded. offertes.lead_id koppelt aan de lead; nieuwe lead-status
  offerte_verzonden (geen eindstatus, komt terug via next_contact_date);
  tekenen via link zet lead automatisch op bruto_deal/deal met call_log
  source='offerte_remote' en duration 0.

- **OFFERTE VANUIT LEAD PER PROJECT (v66, 2026-09-06):** "Offerte maken"
  staat nu in het belscherm (WorkInterface, sub-header, nieuw tabblad), op de
  contactkaart en in Outside, en verschijnt ALLEEN als offerte_bestelplatform
  in campaign_tools van het project van die lead staat (admin altijd). Hook:
  src/hooks/useProjectTools.js (lead_list_id -> campaign_id -> campaign_tools)
  + offerteHrefForLead(). useToolAccess (union) blijft alleen voor de Tools-tab.
  De tool zelf vult naam/contact/mail/tel/adres al in via ?lead= (v65).

- **MAILINGSERVICE (v69, 2026-09-11):** knop "Mailingservice" bij de
  afboekingen in het belscherm, per project aan te zetten in de
  projectinstellingen (tabel campaign_mail_services, alleen admin schrijft).
  Per project een BRON (bijv. MARKETINGKIEZER); URL en sleutel van een bron
  staan alleen in Supabase secrets MAILSERVICE_<BRON>_URL / _KEY, nooit in de
  DB of browser. Edge Function mailingservice checkt login + lead via RLS +
  project, remt (40/uur per beller, 1x per 24u per lead, log in
  mailservice_logs) en roept de bron aan. De bron bepaalt de tekst (MK:
  lib/leadgenMail.ts in de MK-repo). Na succes boekt WorkInterface af op
  nieuwe status 'mail_verstuurd' via handleLeadDisposition: geen eindstatus,
  geen deal, terug in de wachtrij na follow_up_days (standaard 5).
  Migratie: migration_v69_mailingservice.sql. ReachConnect doet niets met betalingen.

- **MAILSTATUS + TWEE MAILSOORTEN (v70, 2026-09-14):** de bron meldt terug hoe
  ver een gemailde lead komt. Edge Function `mailstatus` (verify_jwt = false,
  eigen sleutel in Supabase secret MAILSTATUS_KEY, bij de bron LEADGEN_STATUS_KEY)
  neemt POSTs aan van MarketingKiezer:
  { lead_id, email, bureau, mail_soort, status, status_op, offerte_url }.
  Sleutel mag in Authorization: Bearer, x-leadgen-key of x-api-key.
  Stappen: gemaild -> link_geklikt -> offerte_open -> getekend -> betaald.
  Opslag in public.lead_mail_status, één rij per lead + bron + mailsoort, met
  een eigen datumkolom per stap en status_rank als bewaking: een late of dubbele
  melding zet de lead nooit terug. Alleen de functie (service role) schrijft;
  lezen mag iedereen binnen de organisatie. Tabel zit in supabase_realtime.
  Tonen: MailStatusBriefing in het belscherm (onder OfferteBriefing) en
  MailStatusBlok op de contactkaart. ReachConnect verandert leads.status NIET op
  een mailstatus - 'getekend'/'betaald' bij MK is geen ReachConnect-deal.
  Daarnaast: campaign_mail_services.mail_types (standaard
  {introductie,aanmelden}) bepaalt welke mailsoorten een beller mag kiezen;
  MailingserviceModal toont daar knoppen voor (Infomail / Aanmeldmail) en stuurt
  de keuze als `mail` naar de functie mailingservice, die valideert tegen
  mail_types. mail_type blijft de standaardkeuze. De 24-uursrem geldt nu per
  mailsoort, zodat na de infomail dezelfde dag nog een aanmeldmail kan.
  Labels van de soorten staan in src/lib/mailSources.js (MAIL_TYPES).
  Migratie: migration_v70_mailstatus.sql.

- **MAILS AUTOMATISCH LATER VERSTUREN (v83, 2026-09-18):** in de
  Mailingservice-popup kiest de beller "Later versturen" (morgen 09:00, over
  3 dagen, volgende week, zelf kiezen) of "Handmatig". Dat komt in
  mail_queue.send_at (null = handmatig, v78). pg_cron-job
  reachconnect-mailqueue-runner roept elke 5 min public.mail_queue_kick() aan, die
  via pg_net de Edge Function mailqueue-runner (verify_jwt uit, eigen sleutel
  uit Vault 'mailqueue_cron_key' via public.mailqueue_cron_key(), alleen
  service_role) aanroept. De runner verstuurt ALLEEN op werkdagen 08:00-18:00
  NL, naar dezelfde bron als handmatig (MAILSERVICE_<BRON>_*), met dezelfde
  remmen (40/uur per beller, 1x per 24u per mailsoort). Gelukt: rij
  'verzonden', lead mail_verstuurd + opvolgdatum, activiteit op naam van de
  beller. Mislukt: rij status 'fout' + last_error, lead blijft mail_gepland;
  Mailinglijst toont de fout met "Opnieuw" en een klok-knop om het moment te
  wijzigen. ReachConnect mailt zelf nooit; niets gaat via ReachConnect.
  Migratie: migration_v83_mail_queue_send_at.sql (toegepast).

- **MAILRAPPORTAGE, WARME LEADS, AUTO-VERRIJKING, MAILTELLER (v82,
  2026-09-18):** vier dingen voor de MarketingKiezer-bellers.
  1. Tabblad "Mails" op /admin/reports (Reports.jsx): per beller mails
     verstuurd (per soort), leads gemaild, link geklikt, offerte open,
     getekend, betaald (uit lead_mail_status, hoogste stap per lead+soort),
     nog gepland (open rijen in mail_queue) en klikpercentage; KPI-kaarten
     wisselen mee; CSV-export; lijst met de laatste mails (niet bij kpi_only).
     RLS: mailservice_logs_select laat nu ook campaign_managers van het project
     lezen (functie my_managed_campaign_ids, security definer).
  2. Warme leads (LeadBoard.jsx): lead_mail_status rang 2 of 3 (geklikt /
     offerte open) en geen eindstatus = warm. Staat bovenaan in lijst, bord-
     kolom en kaart, vlammetje op de kaart, filterknop "Warm (n)", regel
     "n warme leads: bel die eerst". Edge Function mailstatus (v5) schrijft bij
     elke echte stap vooruit vanaf rang 2 een melding (notifications, type
     lead_warm) voor assigned_to/locked_by van de lead, anders de managers van
     het project. Getekend/betaald geeft ook een melding, maar is niet "warm".
  3. Auto-verrijking (campaigns.auto_enrich, aan voor de bord-projecten):
     na een import in zo'n project draait ImportLeadsModal op de achtergrond
     enrich-lead met { auto: true } in blokjes van 10 (max 100) voor leads met
     website maar zonder e-mail of contactpersoon; voortgang op het
     "Import gelukt"-scherm. Edge Function enrich-lead (v7): toegang is nu
     admin, of can_manage_leads (elke rol), of auto=true voor leads in
     projecten met auto_enrich (via de RLS van de gebruiker); auto doet ALLEEN
     de gratis website-scan, nooit Perplexity. Vinkje in ProjectSettingsModal.
     enrichment_logs_insert: elke actieve gebruiker mag eigen regels loggen.
  4. Mailteller (src/components/MyMailStats.jsx) op het beller-dashboard:
     mails vandaag/week/totaal, link geklikt, warme leads, nog te versturen;
     verschijnt pas na de eerste mail via de Mailingservice.
  Migratie: migration_v82_mailrapportage_warm_enrich.sql (toegepast).

- **MAILINGSERVICE-POPUP EEN KEUZE + EEN KNOP (v84, 2026-09-18):** in
  MailingserviceModal staat nu een keuze "Wanneer versturen?" (Nu versturen
  standaard aan, Morgen 09:00, Over 3 dagen, Volgende week, Zelf kiezen,
  Handmatig) met een knop die meebeweegt (nu versturen / inplannen / bewaren
  in Mailinglijst). Handmatig = bewaren zonder send_at, niet "nu". De popup
  heeft maxHeight + overflowY zodat hij op kleine schermen scrolt.

- **TEAMCHAT LIVE + 24 UUR (v85, 2026-09-18):** oorzaak van "chat werkt niet":
  tabel messages zat niet in de publicatie supabase_realtime, dus berichten van
  collega's kwamen nooit live binnen en eigen berichten bleven op
  "verzenden..." staan. Fix: messages in de publicatie, Chat.jsx laadt de
  NIEUWSTE 50 (was de oudste 50), vervangt het tijdelijke bericht door de
  echte rij (insert().select() + dedupe op id in realtime), en escapet geen
  < > meer (React doet dat al). Berichten ouder dan 24 uur worden elk uur
  verwijderd door public.chat_cleanup(24) via pg_cron-job reachconnect-chat-cleanup;
  de app haalt alleen de laatste 24 uur op en toont dat onder het invoerveld.
  Migratie: migration_v85_chat_realtime_cleanup.sql (toegepast).

- **PRULLENBAK VOOR MEDEWERKERS (v86, 2026-09-20):** aanleiding: drie profielen
  per ongeluk verwijderd, met cascade van team_members/availability. Nu zet
  "Verwijderen" op de medewerkerskaart (Admin > Team) profiles.deleted_at +
  is_active=false: kan niet inloggen, staat nergens meer in lijsten (alle
  profiles-selects filteren .is('deleted_at', null); Admin splitst users /
  trashedUsers), maar rechten, teams, roosterdagen en gekoppelde leads blijven
  staan. Paneel "Prullenbak" naast Organisaties: Terugzetten (deleted_at null +
  is_active true) of Definitief verwijderen (2x klikken = de oude v31-delete).
  pg_cron-job reachconnect-profiles-trash-purge draait dagelijks 03:30 UTC
  public.profiles_trash_purge(30). Nieuwe lijsten met medewerkers: altijd ook
  op deleted_at is null filteren. Migratie: migration_v86_prullenbak_medewerkers.sql
  (toegepast). Terugzetten maakt altijd actief, ook als iemand vóór het
  verwijderen al inactief stond.

- **LEAD BLIJFT VAN DE EIGENAAR, OOK BUITEN ACTIEVE VERGRENDELING (v87,
  2026-09-21):** aanleiding: Noah opende een lead ("Havas Media", status
  mail_gepland) die aan Lily was toegewezen maar op dat moment niet actief
  vergrendeld was (locked_by leeg). claim_lead pakte hem zonder waarschuwing
  en zonder melding aan Lily, en het bord toonde hem meteen als "Jouw lead".
  Fix: claim_lead (migration_v87) telt een lead nu ook als "bezet" wanneer
  hij eerder aan iemand anders is toegewezen (assigned_to), ook zonder
  actieve locked_by - net als bij een actief vergrendelde lead (v75) krijg
  je hem zonder p_force niet, en met overnemen krijgen jullie allebei een
  melding. LeadBoard.jsx: openLead/handleBoardDrop tonen nu ook de
  "Lead overnemen?"-popup wanneer een lead alleen assigned_to is (niet
  locked_by) aan een collega; de popup-tekst en de "wie heeft hem"-naam in
  doeOvername vallen terug op assignedNames als er geen actieve lock is.

- **ACCOUNTMANAGER ROL, AGENDA & TIJDSBLOKKADES (v94, 2026-09-22, migratie toegepast):**
  Nieuwe rol 'accountmanager' in profiles_role_check.
  1. Werkplek accountmanager: landt direct op het leadbord (/leads) en heeft
     een afsprakenagenda (/agenda) met week- en lijstweergave.
  2. Blokkades: accountmanager kan tijdvakken blokkeren via tabel agenda_blocks
     (start_at, end_at, title), met RLS (inzage hele org, beheer eigen regels + admin).
  3. Inplannen door bellers: WorkInterface en LeadBoard controleren realtime
     tegen agenda_blocks en bestaande afspraken van de gekozen accountmanager.
     Bij conflict wordt inplannen geblokkeerd en toont het scherm een duidelijke
     waarschuwing.
  4. Rol-switcher voor admin: Noah kan via een subtiele pill in de header
     en op het Dashboard direct wisselen tussen Admin, Beller en Accountmanager
     (globaal en per project) zonder uit te loggen.
  Migratie: migration_v94_accountmanager_agenda.sql (toegepast op Supabase).

- **v94-NAZORG (2026-09-22): drie regressies van de eerste Antigravity-poging
  gefixt.** Antigravity had de rol-switcher (effectiveRole) en de bijbehorende
  UI gebouwd, maar drie dingen gingen mis:
  1. Sollicitanten (en de rest van het Beheer-menu: Rapportage, Payouts, etc.)
     verdwenen uit de header zodra admin naar Beller/Accountmanager schakelde,
     en dat bleef hangen in localStorage (ook na herladen/opnieuw inloggen).
     Oorzaak: Header.jsx toonde het Beheer-menu op `isAdmin` (= de GEKOZEN
     werkmodus), niet op de echte rol. Gefixt: het Beheer-menu gebruikt nu
     altijd `isRealAdmin` (de echte profile.role), dus een admin kan het nooit
     meer kwijtraken, ongeacht welke werkmodus actief is.
  2. Sollicitanten-tellers stonden op (bijna) 0: Recruitment.jsx liet admin
     altijd maar 1 recruitment-lijst zien (`recruitmentLists[0]`), niet alle
     lijsten gepoold. Antigravity's eerste poging om dit te fixen voegde een
     eigen ongepagineerde query toe (`fetchRecruitmentLeads`) die tegen
     Supabase's default limiet van 1000 rijen kon aanlopen - dezelfde bug als
     v93 net had opgelost. Vereenvoudigd: baseApplicants poolt nu gewoon alle
     recruitment-lijsten uit de leads die useLeads() al compleet en
     gepagineerd ophaalt voor admin, met een dropdown om te filteren op 1
     lijst. Geen aparte query meer nodig.
  3. De migratie (profiles_role_check + tabel agenda_blocks) stond wel in de
     repo maar was nog niet uitgevoerd in Supabase, dus de rol 'accountmanager'
     opslaan of de agenda gebruiken zou een DB-fout hebben gegeven. Nu
     toegepast.
  Klein: Agenda.jsx gebruikte window.confirm() bij het verwijderen van een
  blokkade - dat mag niet (zie CLAUDE.md-regels), vervangen door hetzelfde
  "klik nogmaals" patroon als Admin > Prullenbak. En AuthContext.signOut()
  wist nu ook reachconnect-effective-role/reachconnect-project-roles uit localStorage,
  zodat een nieuwe sessie altijd met de echte rol start.

- **"ZET IN AGENDA" - VISUELE AGENDAKEUZE BIJ AFSPRAAK GEMAAKT (v96,
  2026-09-22):** bij "Afspraak gemaakt" in het belscherm (projecten met
  appointment_scheduling_enabled) typte de beller voorheen blind een datum/tijd
  en zag pas na een losse conflictcheck of de accountmanager al bezet was.
  Nieuwe knop "Zet in agenda" naast dat veld opent AgendaPickerModal.jsx: een
  compacte weekagenda (zelfde databronnen als Agenda.jsx - leads met
  status afspraak_gemaakt in projecten met appointment_scheduling_enabled, en
  agenda_blocks) met een keuzemenu voor de accountmanager. Bezette/geblokkeerde
  tijd is niet aanklikbaar (client-side overlapcheck tegen dezelfde
  APPOINTMENT_DURATION_MINUTES als de bestaande conflictcheck); klikken op een
  vrij moment + "Bevestig dit moment" vult gewoon selectedAmId en
  nextContactDate in WorkInterface.jsx (via toDatetimeLocalValue) - de
  bestaande conflictcheck-useEffect en de rest van de afhandel-flow blijven
  ongewijzigd. Puur een fijnere manier om bij die twee velden te komen, geen
  nieuwe databronnen of migratie nodig.

- **AFSPRAAKDETAILS, NAVIGATIE, AFBOEKEN DOOR AM, VERPLAATSEN/VERWIJDEREN
  (v97, 2026-09-22, migratie toegepast):**
  1. Inplannen (belscherm WorkInterface EN bord LeadBoard confirmDatePrompt,
     alleen projecten met appointment_scheduling_enabled): contactpersoon,
     straat, plaats en sentiment zijn verplicht (huisnr/postcode optioneel).
     Sentiment = nieuwe kolom leads.appointment_sentiment
     (positief/neutraal/negatief). Adres gaat in de bestaande adreskolommen.
  2. Agenda: klik op een afspraak opent AppointmentModal.jsx met bel-link,
     adres als navigatieknop (Google Maps dir-link) en afboeken.
  3. Afboeken door de accountmanager van de afspraak (of admin/manager):
     leads.appointment_outcome = wil_nadenken | deal | betaald (+ _at/_by).
     deal/betaald zetten leads.status op 'deal' (sale_date als die leeg is),
     wil_nadenken laat status op afspraak_gemaakt. Agenda toont nu status
     afspraak_gemaakt EN deal, gekleurd per uitkomst.
  4. Verplaatsen (slepen of via de popup, incl. andere AM) en verwijderen mag
     alleen profile.role admin/manager. Verplaatsen doet de conflictcheck
     (findAppointmentConflict in src/lib/appointments.js). Verwijderen =
     appointment_at leeg, status later_bellen, next_contact_date nu,
     assigned_to leeg (lead terug in de pool), met activity-log.
  Migratie: migration_v97_afspraak_details_uitkomst.sql.

- **AVG/ACM-COMPLIANCE (v98, 2026-09-23, migratie toegepast, Edge Functions
  mailstatus v8 / mailingservice v9 / mailqueue-runner v2 live):**
  Aanleiding: sinds 1 juli 2026 (art. 11.7 Tw) mag je zonder toestemming
  alleen rechtspersonen bellen (bv, nv, stichting, vereniging, cooperatie).
  Eenmanszaak, vof, cv, maatschap = opt-in zoals consumenten.
  1. leads.rechtsvorm (+_bron naam|import|kvk_beller|handmatig, _at, _by).
     Trigger haalt hem uit de naam ("B.V.", "VOF") bij insert/naamwijziging.
     Import herkent kolom "Rechtsvorm" (ook bij Verrijken). Toestemming =
     bestaande opt_in_* (v65) + opt_in_bewijs; alleen admin/manager mag
     opt-in zetten (behalve Outside 'door'), trigger leads_compliance_guard.
  2. campaigns.doelgroep (zakelijk | particulier | geen_telemarketing | null =
     niet ingesteld = geen filter) + rechtsvorm_modus (waarschuwen | streng) +
     compliance_checklist/compliance_ok_at. Regel: lead_belstatus_basis() ->
     ok | kvk_check | toestemming_nodig | afgemeld; zelfde regel in JS
     (src/lib/compliance.js leadBelstatus). claim_next_lead laat alleen ok en
     kvk_check door. Belscherm verbergt het nummer tot de beller de
     rechtsvorm kiest (KvK-link), knop "Niet bellen, volgende lead".
  3. Afmeldlijst public.contact_blokkades (sha256 van e-mail/telefoon(9
     cijfers)/domein). blokkeer_contact()/blokkeer_lead() markeren ALLE
     leads met die gegevens: afgemeld_at + status blacklist (klantstatussen
     houden hun status). Beller zet blacklist -> trigger meldt af. Nieuwe lead
     of gewijzigd adres die op de lijst staat -> meteen afgemeld. Recruitment
     doet niet mee. Systeemupdates zetten set_config('leadgen.systeem','1')
     zodat lock-/eigenaar-triggers ze doorlaten.
  4. mailstatus: 'afgemeld' = blokkeer_lead + melding; 'later_mailen' =
     leads.mail_pauze_tot (later_op of +90 dagen), geplande mails weg.
     'terugbellen' zet nu opt_in (web) op de terugbel-lead. mailingservice en
     mailqueue-runner checken mail_geblokkeerd() (afgemeld, e-mail/domein op
     de lijst, mailpauze).
  5. Wissen: leads_wissen_intern() verwijdert echt (call_logs.notes leeg,
     mailservice_logs.email leeg, rest via FK), logt aantal in lead_wis_log.
     pg_cron reachconnect-afgemeld-wissen (elk uur, 48 uur na afmelden) en
     reachconnect-bewaartermijn (02:45 UTC, 12 maanden niets mee gebeurd +
     prullenbak ouder dan 12 maanden). Nu wissen: RPC
     afgemelde_leads_wissen_nu (admin/manager) via filter "Afgemeld" op /leads.
  6. Klachtenlog: public.compliance_meldingen (klacht|bezwaar|avg_verzoek|acm|
     anders, tekst, datum, afgehandeld). Knop "Compliance-melding" in
     belscherm en contactkaart, overzicht in Admin > Compliance.
  7. Checklist: src/components/ComplianceChecklist.jsx, stap 4 in
     NewProjectWizard en blok in ProjectSettingsModal. Cijfers via
     project_compliance_stats(). Migratie: migration_v98_compliance.sql.
  8. (v98f) Tabel public.afmeldingen: bedrijfsnaam + bron + reden + project per
     afmelding, blijft staan na het wissen van de lead (Admin > Compliance).
     Mailpauze (later_mailen) zichtbaar als chip + filter "Later mailen" op
     /leads, blok in belscherm/contactkaart en lijst in Admin > Compliance.
     norm_domein neemt alleen het echte domein ("x.nl](https://x.nl" -> x.nl).

- **IN NIEUW KWARTAAL BELLEN (v99, 2026-09-23, migratie toegepast):**
  Per project aan te zetten in ProjectSettingsModal (campaigns.kwartaal_bellen_enabled),
  aan voor PROSELL. Belscherm (WorkInterface) toont dan de knop "NIEUW KWARTAAL":
  beller kiest een van de komende 4 kwartalen. RPC public.lead_naar_kwartaal(lead, kwartaalstart)
  (security definer, zelfde toegangsregel als claim_lead) zoekt of maakt de lijst
  "Q<n> <jaar>" in hetzelfde project (kopie van assigned_to/team/tarieven van de bronlijst),
  verplaatst de lead en geeft de opvolgdatum terug: eerste werkdag van het kwartaal
  (niet 1 januari) 09:00 NL. Daarna gewone afboeking 'later_bellen' met die datum en
  notitie "Nieuw kwartaal: bellen in Q1 2027". Bewuste uitzondering op ROUTING V17
  (lead blijft in zijn lijst): hier verplaatst de beller hem zelf met deze knop.
  Geen activate_at op de kwartaallijst, anders ziet de beller de lead niet meer.
  Migratie: migration_v99_nieuw_kwartaal.sql.

- **RATE LIMITING + OPEN NETLIFY-FUNCTIE DICHT (v100, 2026-09-24, migratie
  toegepast, Edge Functions live):**
  1. netlify/functions/create-user.js maakte met de service-role key accounts
     (ook admin) aan ZONDER te checken wie belde. Nu uitgeschakeld (altijd
     410). SUPABASE_SERVICE_ROLE_KEY hoort NIET in de Netlify-omgeving.
  2. Tabel public.rate_limit_hits + public.rate_limit_hit(key, max,
     window_seconds) -> true = te veel (vast venster, alleen service_role).
     pg_cron reachconnect-rate-limit-cleanup ruimt rijen ouder dan 2 dagen op.
     In Edge Functions: helper teVeel() (faalt open) + clientIp().
  3. Limieten: signup-freelancer 5/uur per IP, 3/uur per e-mail, 50/uur
     totaal; check-signup-status 120 per 10 min per IP; enrich-lead 30
     aanroepen/uur per gebruiker (handmatig en auto apart, 1 aanroep = max
     10 leads); parse-paste 30/uur per gebruiker. Bestond al: mailingservice/
     mailqueue-runner 40/uur per beller, offerte-sign 40 per 10 min per IP
     (in-memory). Nieuwe publieke of betaalde functies: altijd teVeel() erin.
  Migratie: migration_v100_rate_limit.sql.


- **RLS SNELLER + BLOKKEER_LEAD DICHT (v101, 2026-09-24, migratie toegepast):**
  Aanleiding: 98x "statement timeout" (8 s) op /rest/v1/leads in 24 uur bij
  bellers. Oorzaak: RLS-policies riepen is_admin()/my_org_id()/my_list_ids()/
  my_managed_list_ids()/am_list_ids() enz. PER RIJ aan, ook in de geneste
  lead_lists- en campaigns-policies. Lily: 4,8 s voor 1.326 leads, na de fix 27 ms.
  Fix: alle policies in public herschreven naar (SELECT f()) - array-functies als
  ((SELECT f())::uuid[]), anders leest Postgres "= ANY ((SELECT ..))" als subquery.
  REGEL: nieuwe policies ALTIJD zo schrijven: (SELECT is_admin()),
  lead_list_id = ANY ((SELECT my_list_ids())::uuid[]), (SELECT auth.uid()).
  Het script in migration_v101 is idempotent en mag opnieuw gedraaid worden na
  een migratie die policies toevoegt.
  Verder: blokkeer_lead checkt nu of de aanroeper de lead mag zien (was: iedereen
  kon elke lead afmelden -> 48 u later gewist). auth.uid() leeg = service_role.
  14 SECURITY DEFINER-functies niet meer uitvoerbaar door anon/public
  (unlatched_intake blijft open voor de externe intake).
  Migratie: migration_v101_rls_snelheid_rechten.sql.

- **SCHAALBARE MEDEWERKER-KIEZERS + TEAM-OVERZICHT (v102, 2026-09-24):**
  src/components/PersonSelect.jsx = zoekbare kiezer (naam/e-mail/rol, pijltjes +
  Enter, dropdown via portal zodat hij niet in modals wordt afgeknipt). Props:
  people, value, onChange(id), emptyLabel (waarde ''), extraOptions
  ([{value:'all',label:'Alle bellers'}]), showRole, showEmail, className, style.
  REGEL: nooit meer een <select> met alle medewerkers - altijd PersonSelect.
  Vervangen in o.a. WorkInterface (AM-keuze), AgendaPicker, BlockTime,
  AppointmentModal, Agenda, LeadBoard ("van wie"), Reports/Manager (beller-filter),
  Manager/LeadListModal (beller op lijst), LeadManagement, Admin/Dashboard (lead
  toewijzen), Recruitment (referral), ReferralOverview, Chat, IntensityModal,
  NewProjectWizard. useChecklistSearch() geeft vinkjeslijsten (managers/teams/
  tools in ProjectSettingsModal en NewProjectWizard) een zoekveld vanaf 7 items.
  Admin > Team: zoekveld, filters rol/team (ook "Zonder team")/project/actief,
  teller "x van y", en een compacte lijstweergave (standaard, onthouden in
  localStorage 'reachconnect-team-view') waarin je per medewerker de volledige kaart
  openklapt. Kaartweergave bestaat nog via de knop "Kaarten".

- **BORD TELT ALS WERK + STRAKKER BORD/PROJECTEN/BELSCHERM (v103, 2026-09-24,
  geen migratie):**
  1. Slepen op een bord (LeadBoard /leads en het sollicitantenbord in
     Recruitment) schrijft nu ook een call_logs-rij via src/lib/boardLog.js:
     source='bord', duration_seconds=0, max 1x per medewerker+lead+status.
     Telt dus mee in Rapportage/Dashboard/Manager/agent_daily_stats als actie,
     NIET als beltijd. Reports.jsx toont bord-acties apart ("+n bord") en telt
     ze niet als gesprek (pogingen per uur blijft eerlijk), wel in afspraken/
     deals en slagingspercentage. Uitbetaling loopt zoals altijd via de tarieven
     per lijst (project zonder tarief, zoals recruitment = 0).
  2. Robuust: LeadBoard laadt leads in blokken van 1000 (was max 1000, PROSELL
     viel af), laat bij een laadfout de oude leads staan, poll 30s i.p.v. 8s
     (realtime + 1,2s debounce doet het werk), lead_mail_status in stukjes van
     150 ids. Reports haalt call_logs gepagineerd op (was limit 1000).
     LeadMap: OSM-tegels kregen "Blocked" door no-referrer; tileLayer heeft nu
     referrerPolicy 'strict-origin-when-cross-origin'. LeadManagement-zoeken
     crasht niet meer op een lead zonder naam/telefoon.
  3. Opmaak in src/styles/polish.css (geimporteerd in main.jsx, alleen eigen
     classes): .kb-* kanban (lege kolommen klappen in tot strook en gaan open
     tijdens slepen, 40 kaarten per kolom + "Toon meer"), .lc-* leadkaart,
     .lb-* werkbalk /leads (2 rijen, pills, segmented weergave), .pm-*
     Projecten & Leads (projectkaart, lijstknop, tabel), .wi-* belscherm
     (rustige kaartkoppen, snelle acties Bellen/Mail/Route/Website,
     afboekknoppen). Compliance-melding staat in de kopregel van het belscherm
     (ComplianceLeadBlok losseKnop={false}); chatknop verborgen in belmodus.

- **AFBOEKKNOPPEN PER PROJECT (v104, 2026-09-24, migratie toegepast):**
  campaigns.hidden_dispositions text[] (leeg = alles zichtbaar). Sleutels uit
  src/lib/dispositions.js (SALES_DISPOSITION_KEYS; 'deal' dekt ook bruto_deal)
  en eigen redenen als 'custom:<uuid>'. ProjectSettingsModal: blok
  "Afboekknoppen in het belscherm" (niet bij backoffice/recruitment).
  WorkInterface filtert visibleDispositions erop, bovenop de globale
  flow_settings.is_active; veiligheidsklep: alles uit = toch alles tonen.
  Backoffice-knoppenset doet niet mee. Migratie: migration_v104_hidden_dispositions.sql.

- **NIEUW DESIGN ACHTER SCHAKELAAR (v105, 2026-09-24, migratie toegepast):**
  Plan: docs/DESIGN_UITROL_PLAN.md (LEES DIT voor elke design-klus).
  profiles.ui_design ('v1' standaard | 'v2'); src/lib/design.js applyDesign()
  zet <html data-design>, AuthContext volgt het profiel, index.html zet hem
  vooraf uit localStorage 'reachconnect-design'. Admin wisselt voor zichzelf met
  het palet-icoon in de kopbalk. ALLE nieuwe opmaak staat in
  src/styles/design-v2.css onder [data-design="v2"]; v1 blijft ongewijzigd.
  Design-stappen raken nooit Supabase-calls, hooks of statussen.
  Test-hulpje: scripts/overflow-check.browser.js (plakken in console).

- **TERUGBELMOMENT UIT BELSCHERM 2 UUR TE LAAT (v106, 2026-09-25, geen
  migratie):** het datetime-local-veld in WorkInterface gaf "2026-09-28T16:28"
  zonder tijdzone door aan handleLeadDisposition, en die schreef dat kaal naar
  leads.next_contact_date / appointment_at. Postgres las het als UTC, dus elke
  terugbelafspraak en afspraak uit het belscherm stond 2 uur (zomertijd) te laat.
  Het bord (LeadBoard confirmDatePrompt) deed het al goed met toISOString().
  Fix: handleLeadDisposition zet een nextDate zonder tijdzone altijd eerst om
  via new Date(...).toISOString(). REGEL: een waarde uit een datetime-local
  nooit rechtstreeks naar Supabase sturen, altijd eerst new Date(v).toISOString().

- **ACCOUNTS AANMAKEN PER MEDEWERKER + AFBOEKREDEN REMOTE (v107, 2026-09-28,
  migratie toegepast):**
  1. profiles.can_create_users (vinkje "Accounts aanmaken" op de
     medewerkerskaart in Admin > Team, niet bij admins). Iemand met dat recht
     krijgt de knop "Nieuw account" op zijn Dashboard, en een recruiter ook op
     de sollicitantenpagina. Aanmaken loopt overal via src/lib/accounts.js:
     auth.signUp met een TIJDELIJKE client (anders raak je je eigen sessie
     kwijt) en daarna RPC public.nieuw_account_afronden(p_user, p_role) voor
     rol + organisatie. Die RPC is nodig omdat profiles_update alleen een admin
     andermans profiel laat aanpassen; hij controleert zelf het recht (admin,
     manager of can_create_users), staat een niet-admin alleen
     employee/backoffice/accountmanager toe, en werkt alleen een account bij dat
     jonger is dan 15 minuten en nog op rol 'employee' staat - zo kun je er geen
     bestaand account mee kapen. EmployeeModal heeft daarvoor de prop
     allowedRoles. Manager.jsx maakt bellers nu ook via deze helper, waardoor
     het account eindelijk in de organisatie van de manager komt.
     REGEL: nieuwe plek waar een account aangemaakt wordt = maakAccount() uit
     src/lib/accounts.js gebruiken, nooit los auth.signUp + update op profiles.
  2. Nieuwe status 'remote_thuis' (label "Remote / thuiswerk", recruitment-label
     "Wil remote werken"). Knop "WIL REMOTE WERKEN" in het belscherm, alleen bij
     projecten van het type recruitment (1 klik, quick). Is een eindstatus: hij
     staat in DONE_STATUSES van WorkInterface en in de NOT IN-lijst van
     claim_next_lead, dus de sollicitant komt niet meer in de belwachtrij.
     Sollicitantenbord (Recruitment.jsx BOARD_COLUMNS) heeft een kolom "Remote"
     met dropStatus 'remote_thuis' plus een teller in de statistiekenrij.
     Migratie: migration_v107_accounts_aanmaken_remote.sql (leads_status_check
     uitgebreid + claim_next_lead opnieuw, identiek aan v98 met deze status erbij).

- **NAAM WORDT REACHCONNECT (v109, 2026-09-28, migratie toegepast):** het product
  heette LEADGEN en heet nu **ReachConnect**. Schrijfwijze overal: `ReachConnect`
  (hoofdletter R en C, geen spatie). Logo = blokje met monogram `RC` +
  woordmerk ReachConnect (src/components/Logo.jsx).
  1. Zichtbaar: browsertitel, logo, Setup, Home, versiemelding in App.jsx,
     ErrorBoundary, tutorial, /aanmelden, Tools, tekenpagina, compliance-
     checklist, de CSV-exports (`ReachConnect_Bellers_…`) en de twee
     offertetools in public/tools. Ook de mailteksten en afzendernamen in de
     Edge Functions (Mollie-omschrijving, RESEND_FROM-fallback, User-Agent).
  2. Opslag in de browser: alle keys heten nu `reachconnect-*` in plaats van
     `leadgen-*` (theme, design, effective-role, project-roles, location-on,
     team-view, leads-project, leads-list, leads-view, en `reachconnect_settings`).
     In index.html staat bovenaan een klein blokje dat de oude waarde eenmalig
     overzet en de oude key weghaalt, zodat niemand zijn thema, gekozen project
     of weergave kwijtraakt. Dat blokje mag weg ruim na 01-01-2027.
     Ook omgezet: DOM-event `reachconnect:open-tutorial`,
     `window.__reachconnectErrorHandlers`, Maps-callback
     `__reachconnectGmapsReady`, font-element `reachconnect-v2-fonts`,
     vite-plugin `reachconnect-version-file`, package.json name.
     REGEL: nieuwe localStorage-keys en events altijd `reachconnect-…`.
  3. Database: alleen de pg_cron-jobs zijn hernoemd naar `reachconnect-*`
     (zelfde schema en commando). Migratie: migration_v109_naam_reachconnect.sql.
  4. BEWUST NIET omgezet, en waarom:
     - `set_config('leadgen.systeem')` + `public.leadgen_systeem()`: zit in 11
       DB-functies waaronder leads_compliance_guard, leads_lock_guard en
       leads_owner_on_status. Niemand ziet die naam en één gemiste plek
       blokkeert systeemupdates (stille fouten bij afmelden en lead-eigenaar).
     - `x-leadgen-key` en `LEADGEN_STATUS_KEY` (Edge Function mailstatus):
       MarketingKiezer stuurt daarmee mee. Pas samen met de MK-repo te
       veranderen, anders valt de mailstatus-terugkoppeling stil.
     - `MAILSERVICE_<BRON>_URL` = `https://marketingkiezer.nl/api/leadgen/mail`:
       dat is een route in de MK-repo, niet van ons.
     - `leadgendash.netlify.app`: echte URL, verandert pas bij een nieuw domein.
     - `BRIEF-leadgen` en `lib/leadgenMail.ts`: bestandsnamen elders.

- **MIJN AFSPRAKEN + UITBETALING PER AFSPRAAK (v110, 2026-09-28, migratie
  toegepast):** een beller die een afspraak inplande zag daarna niets meer van
  die afspraak: de accountmanager boekte hem af (v97) maar de beller wist niet
  wat eruit kwam en dus ook niet wat hij ervoor kreeg.
  1. leads.appointment_by = de beller die de afspraak inplande. Gezet in
     useLeads.handleLeadDisposition (belscherm) en in LeadBoard.confirmDatePrompt
     (bord). Blijft van hem, ook als de accountmanager de lead overneemt.
     Backfill uit call_logs (laatste 'afspraak_gemaakt' per lead).
  2. leads.appointment_commission (+_at/_by) = wat die beller voor DEZE afspraak
     krijgt; elke deal is anders, dus het is een bedrag per afspraak. Zetten kan
     alleen een admin of een manager van dat project - trigger
     tr_leads_commissie_guard bewaakt dat (geldt ook voor appointment_approved)
     en vult _at/_by. Invoer staat in AppointmentModal (blok "Uitbetaling
     beller", met het afspraaktarief van de lijst als voorstel).
  3. Melding: tr_leads_afspraak_melding schrijft naar notifications zodra
     appointment_outcome verandert (type afspraak_uitkomst) of het bedrag wordt
     gezet (afspraak_commissie), voor appointment_by.
  4. Pagina /mijn-afspraken (src/pages/MijnAfspraken.jsx, menu-item "Mijn
     afspraken"): eigen afspraken met stand (Staat gepland / Wacht op uitkomst /
     Wil nadenken / Deal / Betaald - helper afspraakStand in src/lib/appointments.js),
     bedrag per afspraak, totalen, periodefilter en voor admin/manager een filter
     per medewerker (zo zie je wat je moet uitbetalen). Blok op het dashboard:
     src/components/MyAppointmentStats.jsx (verschijnt pas na de eerste afspraak).
  5. FIX: in een bordproject met afspraken zette tr_leads_owner_on_status (v79)
     de lead bij het afboeken op naam van de BELLER, waardoor de afspraak uit de
     agenda van de accountmanager verdween (die draait op assigned_to). Bij
     status 'afspraak_gemaakt' in een project met appointment_scheduling_enabled
     blijft de lead nu van de accountmanager (nieuwe helper
     public.lead_is_afspraak_project). LET OP: afspraken van vóór v110 kunnen nog
     op de verkeerde naam staan - die verzet je in de agenda.
  6. leads_select heeft er "or appointment_by = auth.uid()" bij, zodat een beller
     zijn eigen afspraken blijft zien ook als de lead van iemand anders wordt.
  Migratie: migration_v110_mijn_afspraken_commissie.sql.

- **MERKKLEUR GROEN + NIEUWE FAVICON (v109c, 2026-09-28):** de accentkleur is
  van blauw naar groen gegaan. Donker thema `--accent: #22C55E` (hover #1BA84E),
  licht thema `--accent: #15803D` (hover #166534) omdat wit op het felle groen
  niet leesbaar is. Aangepast in src/styles/tokens.css EN src/styles/design-v2.css,
  allebei in het donkere en het lichte blok, plus `--primary-dark`. Verder niets:
  Logo.jsx en de rest gebruiken al `var(--primary)` / `var(--accent)`.
  `--info` blijft blauw, dat is een betekeniskleur en geen merkkleur.
  REGEL: nooit een kleur hardcoden in een component, altijd het token gebruiken.
  Favicons in public/ opnieuw gemaakt: groen afgerond vierkant met RC
  (favicon.svg, favicon-16.png, favicon-32.png, favicon.ico, apple-touch-icon.png).
  De browser bewaart favicons lang, dus een harde ververs (cmd+shift+R) kan nodig
  zijn voordat je het nieuwe icoon ziet.

- **LAATSTE LOGIN + LAATST ACTIEF PER ACCOUNT (v111, 2026-09-30, migratie
  toegepast):** in Admin > Team was niet te zien wanneer iemand voor het laatst
  inlogde of voor het laatst echt bezig was. Twee losse gegevens:
  1. **Laatste login** komt uit `auth.users.last_sign_in_at` - dat houdt Supabase
     zelf al bij, dus het werkt met terugwerkende kracht en er wordt niets extra
     weggeschreven. De browser kan niet bij auth.users, dus het gaat via
     `public.team_aanwezigheid()` (security definer, alleen admin/manager binnen
     de eigen org krijgt alle rijen; een beller krijgt alleen zijn eigen rij;
     REVOKE van anon/public per v101-regel). Let op: mensen blijven ingelogd,
     dus deze datum kan ouder zijn dan "laatst actief" - dat is geen bug.
  2. **Laatst actief** = nieuwe kolom `profiles.last_seen_at`, gezet door
     trigger `profielen_last_seen_bij()` op INSERT in `activity_pings`
     (klik-heartbeat v43, ~1 rij per 60s zolang er geklikt wordt) en in
     `call_logs` (gesprek of bord-actie). De kolomnaam met "wie" verschilt per
     tabel (user_id vs agent_id), die geeft de trigger als argument mee. De tijd
     schuift alleen vooruit, nooit terug. GEEN extra write uit de frontend, dus
     een vergeten openstaand tabblad schuift "laatst actief" niet op.
     Eenmalig gebackfilld uit activity_pings + call_logs.
  UI: `src/lib/aanwezigheid.js` (fmtGeleden "nu / 12 min / gisteren 16:12 / 4
  dagen", fmtVolledig, aanwezigheidsStand voor het bolletje groen/oranje/grijs/
  rood). Admin > Team lijstweergave heeft de kolommen "laatst actief" (met
  bolletje) en "login <geleden>", de uitgeklapte kaart een blok met beide, en de
  filterbalk een select "Sorteer: naam / laatst actief / laatste login" zodat je
  ziet wie het langst niets gedaan heeft. Admin.jsx haalt de RPC 1x op in
  fetchData, in een eigen try zodat een fout daar het teamoverzicht niet sloopt.
  Migratie: migration_v111_laatste_login_actief.sql.

- **GOOGLE AGENDA-KOPPELING (v114, 2026-09-30, migratie toegepast, Edge
  Functions google-agenda-oauth / -push / -busy live):** elke accountmanager
  koppelt zijn eigen Google Agenda op /agenda. Twee kanten op, met zo min
  mogelijk rechten: ReachConnect maakt een APARTE agenda "ReachConnect
  afspraken" in zijn Google-account (recht `calendar.app.created`, dus geen
  toegang tot zijn privé-agenda) en zet daar de afspraken in; andersom haalt
  het alleen op WANNEER hij bezet is (recht `calendar.freebusy`, geen titels)
  en schrijft dat weg als `agenda_blocks` met `bron='google'`.
  1. Tokens in `public.google_agenda_accounts`: RLS aan en BEWUST GEEN
     policies, dus alleen service_role komt erbij. De browser leest zijn
     status via RPC `google_agenda_status()` en zet de twee richtingen aan of
     uit met `google_agenda_instellen(p_push, p_busy)`.
  2. De koppeling schrijft NOOIT in `public.leads` (dat zou de lock-,
     eigenaar- en compliance-triggers raken en een lus geven); lead <-> event
     staat in `public.google_agenda_events`.
  3. Heen: trigger `tr_leads_google_agenda` op leads (alleen in projecten met
     `appointment_scheduling_enabled`) roept via pg_net
     `google-agenda-push` aan bij elke wijziging van appointment_at,
     assigned_to, status, deleted_at, uitkomst, naam of adres. Die functie
     kijkt zelf naar de huidige stand en maakt het event aan, werkt het bij of
     haalt het weg (ook bij een andere accountmanager). Eén plek dus, in
     plaats van in belscherm, bord, agendapicker en AppointmentModal apart.
  4. Terug: pg_cron `reachconnect-google-agenda-busy` (elk kwartier) roept
     `google-agenda-busy` aan. Die zet de blokkades van de komende 28 dagen
     elke ronde opnieuw, zodat een verdwenen afspraak in Google hier vanzelf
     weer vrijkomt. Blokkades met `bron='google'` zijn in de UI grijs, niet te
     slepen en niet te verwijderen; de RLS-policies van agenda_blocks eisen nu
     `bron='reachconnect'` bij insert, update en delete.
  5. Google Cloud moet eenmalig ingesteld worden (project, Calendar API,
     toestemmingsscherm met precies die twee scopes, OAuth-client met
     omleidings-URI `<supabase>/functions/v1/google-agenda-oauth`) en de
     secrets `GOOGLE_CLIENT_ID` + `GOOGLE_CLIENT_SECRET` moeten in Supabase
     staan. Zonder die secrets doet de knop netjes niets en geeft hij een
     uitleg. Volledige handleiding: docs/GOOGLE_AGENDA_KOPPELING.md.
  Migratie: migration_v114_google_agenda.sql.

- **ONDERHOUDSMODUS (v117, 2026-10-01, migratie toegepast):** de software is
  tijdelijk op slot te zetten met de melding "We zijn bezig met onderhoud".
  1. Eén rij in `public.app_onderhoud` (id=1, kolom `actief`). Lezen mag anon
     EN authenticated (de inlogpagina moet de stand ook kunnen opvragen, er
     staat niets gevoeligs in). Er is BEWUST geen insert/update/delete-policy:
     aan- en uitzetten gaat via RPC `public.onderhoud_zetten(p_actief)`
     (security definer), die zelf controleert of de aanroeper een actieve
     admin is. Tabel zit in de publicatie supabase_realtime.
  2. Frontend: `src/hooks/useOnderhoud.js` (realtime + poll elke 60s + bij
     focus; faalt OPEN - een leesfout zet de app nooit zelf op slot) en
     `src/components/Onderhoud.jsx` met drie onderdelen: OnderhoudScherm
     (fullscreen melding), OnderhoudBanner (pil links onderin voor de admin
     die doorwerkt, met "Uitzetten") en OnderhoudSchakelaar (blok in
     Admin > Dashboard, aanzetten vraagt twee klikken, geen window.confirm).
  3. De grens zit in `AppRoutes` (App.jsx): staat onderhoud aan en is de
     gebruiker geen echte admin (`profile.role`, niet de v94-werkmodus), dan
     krijgt hij het onderhoudsscherm. Vrijgesteld blijven `/tekenen/*` (klanten
     moeten hun offerte kunnen blijven ondertekenen), `/privacy`,
     `/voorwaarden` en `/login` (anders kan de admin zelf niet meer inloggen om
     het weer uit te zetten). Bij een ingelogde gebruiker wachten we op het
     profiel, anders ziet een admin eerst even de melding.
  Migratie: migration_v117_onderhoud.sql.

- **TWEEDE MAILBRON: BEAUTYINFO (v118, 2026-10-01, migratie toegepast):** de
  Mailingservice werkt nu ook voor het project BEAUTYINFO. Er is GEEN nieuwe
  code in de Edge Functions nodig: mailingservice, mailqueue-runner en mailstop
  lezen de bron uit campaign_mail_services.source en halen URL + sleutel uit de
  secrets MAILSERVICE_<BRON>_URL / _KEY. Voor BeautyInfo:
  MAILSERVICE_BEAUTYINFO_URL = https://beautyinfo.nl/api/reachconnect/mail
  (mailstop maakt daar zelf .../stop van).
  1. src/lib/mailSources.js: bron BEAUTYINFO erbij, en elke bron heeft nu een
     eigen lijstje `types` met de mailsoorten die hij kent. BeautyInfo kent
     alleen 'aanmelding' (aanmeldmail met afrekenlink) en 'opvolging'
     (herinnering), geen infomail. Helper: mailTypesVanBron(bronsleutel).
     REGEL: nieuwe bron = regel hier + die twee secrets, verder niets.
  2. ProjectSettingsModal: mail_types is eindelijk in te stellen per project
     (vinkjes, beperkt tot wat de bron kent). Van bron wisselen zet de vinkjes
     op alle soorten van die bron. De eerste aangevinkte soort in de volgorde
     van de bron wordt mail_type (de standaardkeuze in de popup).
  3. Terugkoppeling: BeautyInfo post naar dezelfde Edge Function mailstatus,
     met "source": "BEAUTYINFO" in de body en de sleutel uit MAILSTATUS_KEY.
     Zonder source gaat mailstatus uit van MARKETINGKIEZER.
  Migratie: migration_v118_mailbron_beautyinfo.sql.
  4. mailstatus (v12 live, 01-10): accepteert de sleutel nu ook in de header
     `x-reachconnect-key`. `x-leadgen-key` en `x-api-key` blijven werken, want
     MarketingKiezer stuurt daarmee - die kan pas weg samen met de MK-repo.
     Nieuwe bronnen krijgen `Authorization: Bearer <sleutel>`, dan speelt de
     naamgeving geen rol. Ook de notitie bij een terugbelverzoek noemt nu de
     echte bron in plaats van altijd "MarketingKiezer".

- **MAILINGSERVICE PER PROJECT INSTELBAAR (v119, 2026-10-01, migratie
  toegepast, mailingservice v14 / mailstop v8 / mailqueue-runner v7 live):**
  een nieuwe bron koppelen vroeg code plus twee Supabase secrets. Nu zet een
  admin alles in de projectinstellingen.
  1. `campaign_mail_services.webhook_url`, `.stop_url` en `.body_template`
     (jsonb). Geen stop-URL ingevuld = afgeleid van de webhook-URL
     (.../mail -> .../stop), net als voorheen.
  2. De token staat APART in `public.campaign_mail_secrets` (1 rij per project,
     RLS: alleen `is_admin()` mag lezen en schrijven). De Edge Functions lezen
     hem met de service role. Het scherm leest hem NOOIT terug: leeg laten bij
     opslaan = ongewijzigd.
  3. Terugval: is webhook_url of de token leeg, dan pakt de functie alsnog
     `MAILSERVICE_<BRON>_URL` / `_KEY` uit de secrets. Zo blijft een bestaande
     koppeling werken tot de token is overgezet.
  4. Body-template: vrije JSON met `{{mail}} {{lead_id}} {{email}}
     {{bedrijfsnaam}} {{contactpersoon}} {{stad}} {{website}} {{telefoon}}
     {{beller_naam}} {{beller_telefoon}} {{bron}}`. Helper `vulTemplate()` zit
     identiek in mailingservice en mailqueue-runner. Een waarde die ALLEEN uit
     een lege placeholder bestaat valt uit de body (dus geen lege strings), en
     een object dat daardoor leeg raakt valt ook weg. Geen template = de oude
     vaste body.
  5. Veiligheid: `veiligeUrl()` laat alleen https met een gewone domeinnaam
     door, geen kaal IP-adres, localhost, .local of .internal; plus de bestaande
     `redirect: "error"` en timeout. Een CHECK op de kolommen doet hetzelfde in
     de database. REGEL: nieuwe plek die een webhook uit de database aanroept =
     altijd eerst veiligeUrl().
  Migratie: migration_v119_webhook_per_project.sql.

- **TESTKNOP + DUIDELIJKE FOUTMELDING BIJ DE MAILINGSERVICE (v120, 2026-10-01,
  geen migratie; mailservice-test v1 en mailingservice v15 live):**
  aanleiding: bij een mislukte mail stond er alleen "Versturen via BRON mislukt
  (401)" en was er geen manier om te proberen zonder een echte lead af te boeken.
  1. Nieuwe Edge Function `mailservice-test` (verify_jwt aan, ALLEEN rol admin,
     20 tests per uur via rate_limit_hit). Doet precies dezelfde POST als de
     echte Mailingservice en geeft terug: URL, HTTP-status, het ANTWOORD van de
     bron (eerste 1000 tekens), duur in ms, de body die wij stuurden, uitleg in
     gewone taal per statuscode, en opmerkingen (waar de token vandaan komt,
     zijn lengte, en of er een spatie of regeleinde aan vastzit - de meest
     voorkomende oorzaak van een 401). Schrijft NIETS weg: geen mailservice_logs
     en geen afboeking. Lukt de aanroep, dan stuurt de bron wel echt een mail,
     standaard naar het e-mailadres van de admin zelf.
     De token wordt nooit teruggegeven in het antwoord.
  2. Knop "Testen" in ProjectSettingsModal onder de Mailingservice, met een veld
     voor het testadres. Velden die nog NIET zijn opgeslagen (webhook-URL, token,
     template) gaan mee in de test, zodat je kan proberen voor je bewaart.
  3. mailingservice leest het antwoord van de bron nu eerst als TEKST (een 401 is
     vaak geen JSON, dus die melding ging voorheen verloren). De volledige reden
     (`HTTP <status> - <melding van de bron>`) gaat altijd in
     mailservice_logs.error; een admin of manager ziet hem ook in de melding op
     het scherm, een gewone beller krijgt een korte zin. Bij 401/403 staat er nu
     letterlijk dat de bron de token niet accepteert.

- **VERZOEK EN ANTWOORD ZICHTBAAR BIJ EEN MISLUKTE MAIL (v121, 2026-10-01,
  geen migratie; mailingservice v16 en mailservice-test v2 live):** bij een fout
  wil je zien WAT er precies de deur uit ging. mailingservice geeft bij een
  mislukte verzending nu een `debug`-blok mee in het antwoord, maar ALLEEN aan
  een admin of manager: `{ verzoek: { url, methode, headers, body }, antwoord:
  { status, body }, reden }`. De Authorization-header staat er gemaskeerd in
  (`Bearer ****<laatste4> (n tekens)`) via helper `gemaskeerd()`.
  REGEL: een token komt nooit onafgekort in een antwoord, een logregel of een
  melding - altijd door gemaskeerd() heen.
  In het belscherm (MailingserviceModal) zit onder de foutmelding een knop
  "Technische details tonen" met het volledige verzoek en antwoord; in de
  Mailinglijst (MailQueueView) gaat hetzelfde blok naar de console, want in een
  toast past het niet. De testknop in de projectinstellingen toont nu ook de
  headers, niet alleen de body.

- **STATUSUPDATES VAN BEAUTYINFO (v122, 2026-10-02, migratie toegepast,
  mailstatus v14 live):** BeautyInfo stuurt vanaf nu 19 statusupdates per
  gemailde lead (spec van 02-10) naar de bestaande Edge Function `mailstatus`:
  `{ lead_id, status, event_id, occurred_at, stage, details }`. Callback-URL
  voor hen: `https://zboyxwwrbtpjnlgquhzs.supabase.co/functions/v1/mailstatus?source=BEAUTYINFO`
  met `Authorization: Bearer <MAILSTATUS_KEY>` (zelfde sleutel als eerder).
  1. Herkenning nieuw formaat = er zit een `event_id` in. Dan: `source` ook uit
     `?source=` in de URL, `occurred_at` = tijd van de stap, ALTIJD 200 (ook bij
     onbekende lead, status "test" of rare body), alleen een verkeerde sleutel
     geeft 401. Synoniemen (o.a. `geopend` = offerte open) gelden ALLEEN voor
     het oude MK-formaat; bij BeautyInfo is `geopend` = mail geopend (rang 1).
  2. `public.lead_mail_events`: elke update ruw (uniek op source + event_id ->
     herhaalpoging = `{dubbel:true}`, niets opnieuw). RLS: lezen binnen org,
     alleen service role schrijft. Realtime aan.
  3. `lead_mail_status` erbij: `laatste_event(_op)` (nieuwste op occurred_at),
     `fase` (mail|bezoek|betaling|klant|einde), `pagina_actief_op` /
     `pagina_verlaten_op` (live = actief > verlaten, UI vangnet 15 min),
     `actie_nodig(_op)` (bounced, mail_mislukt, spam_melding, checkout_verlaten,
     betaling_mislukt, abonnement_opgezegd; een latere gewone stap wist hem).
     Funnel (status_rank 1-5) blijft: `checkout_gestart` = rang 3 (zelfde
     warmte als offerte_open), `pagina_bekeken/actief/verlaten` = rang 2,
     `bezorgd/geopend/herinnering_verstuurd` = rang 1, `welkomstmail_verstuurd`
     en `abonnement_verlengd` = rang 5. Tabel EVENTS in de functie.
  4. `afgemeld` in het nieuwe formaat = echo van ONZE /stop-aanroep (beller
     zette geen interesse), dus GEEN blokkeer_lead en geen wissen; alleen
     vastleggen (fase einde). In het oude formaat blijft afgemeld een echte
     afmelding (v98). REGEL: nooit een status van een bron blind op de
     afmeldlijst zetten; eerst kijken wie de stap veroorzaakte.
  5. Meldingen (notifications): `lead_warm` bij checkout_gestart (eerste keer)
     en bij de overgang naar pagina_actief (max 1x per 20 min per lead);
     `mail_actie` bij een nieuwe terugbel-vlag; `mailstatus_onbekend` max 1x
     per lead + status (was: elke keer).
  6. UI (src/components/MailStatus.jsx): voortgangsbalk Mail > Bezoek >
     Betaling > Klant (MailFaseBalk), chip "Nu op de pagina" (MailLiveChip,
     .ms-live in polish.css), rode chip "Terugbellen: ..." (MailActieChip),
     tijdlijn uit lead_mail_events op de contactkaart (useMailEvents). Bord
     (LeadBoard.jsx): warm = rang 3 OF live op de pagina; signaal "Bel nu:
     klant is op de pagina" / "Bel nu: bij het betalen"; terugbel-chip.
  Niet getest met de echte sleutel vanuit Cowork (geen netwerk naar Supabase);
  de 401-route is via pg_net gecontroleerd. Migratie:
  migration_v122_mail_events_beautyinfo.sql (uitgevoerd in losse statements,
  de MCP-tool liep vast op de FK naar leads in een batch; FK is daarom eerst
  NOT VALID aangemaakt en daarna gevalideerd).

- **PLAATS VERPLICHT BIJ BEAUTYINFO-MAIL (v123, 2026-10-05, geen migratie):**
  BeautyInfo weigert een mail zonder `stad` ("email, bedrijfsnaam, stad and
  lead_id are required"). Een lege placeholder valt uit de body (v119), dus bij
  een lead zonder plaats kwam die melding pas NA het klikken, van de bron.
  Nu: `MAIL_SOURCES[].verplicht` in src/lib/mailSources.js (BeautyInfo:
  ['stad']) + helper verplichteVeldenVanBron(). MailingserviceModal toont dan
  een veld "Plaats" (voorgevuld met leads.city), de knop blijft uit tot hij is
  ingevuld, en bewaarStad() schrijft hem eerst naar leads.city voordat de mail
  gaat of in de Mailinglijst komt. De Edge Functions lezen de plaats uit de lead,
  dus geplande mails (mailqueue-runner) kloppen daardoor ook.
  REGEL: eist een bron een extra leadveld, zet het in `verplicht`; niet in de
  Edge Function afdwingen, want daar is de beller al weg.

- **SOORT AFSPRAAK: SHOOT OF BEZOEK (v124, 2026-10-05, kolom + check toegepast,
  google-agenda-push v8 live):** elke afspraak was een shoot van 2,5 uur. Nu
  kiest de beller bij "Afspraak gemaakt" (belscherm WorkInterface en bord
  LeadBoard confirmDatePrompt) de soort: Shoot (2,5 uur) of Bezoek (1 uur).
  1. `leads.appointment_type` ('shoot' | 'bezoek' | null = shoot, voor oude
     afspraken). Soorten + duur staan in src/lib/appointmentConfig.js
     (APPOINTMENT_TYPES, appointmentMinutes(lead|id), appointmentLabel,
     duurTekst) en gespiegeld in supabase/functions/*/google.ts
     (AFSPRAAK_SOORTEN, afspraakSoort). REGEL: nieuwe soort = die twee plekken
     + de CHECK leads_appointment_type_check, verder niets. De oude constanten
     APPOINTMENT_LABEL / APPOINTMENT_DURATION_MINUTES zijn de shoot-waarden en
     worden nergens meer geimporteerd.
  2. Conflictcheck (WorkInterface, LeadBoard, findAppointmentConflict in
     src/lib/appointments.js met nieuwe parameter `type`) rekent met de duur
     van de NIEUWE afspraak en met de eigen duur van elke bestaande afspraak;
     hij kijkt zo ver terug als de langste soort. Agenda.jsx, AgendaPickerModal
     (prop `type`), AppointmentModal en MijnAfspraken tonen de juiste lengte
     en het label; het bord toont "Shoot 5 okt" / "Bezoek 5 okt".
  3. AppointmentModal: admin/manager kan de soort van een bestaande afspraak
     wijzigen (blok "Soort afspraak", met conflictcheck op de nieuwe duur).
     Die update stuurt appointment_at (ongewijzigd) mee, zodat de Google
     Agenda-trigger hem oppikt.
  4. Google Agenda: google-agenda-push gebruikt label en duur per soort.
     Functie leads_google_agenda_kick kijkt nu ook naar appointment_type. De
     TRIGGER-kolomlijst is nog NIET bijgewerkt (drop trigger op leads bleef via
     MCP hangen); het statement staat in migration_v124_afspraaksoort.sql en
     moet nog in de SQL-editor gedraaid worden. Tot dan: wie appointment_type
     schrijft, schrijft appointment_at mee (gebeurt al overal).


- **lead_score IS GEEN KOLOM (v125, 2026-10-05, geen migratie):** melding
  "Wijziging niet opgeslagen: Could not find the 'lead_score' column of
  'leads'" bij een afboeking in het belscherm. useLeads rekent lead_score
  zelf uit en plakt hem aan elke lead; de verse DB-rij (v63 applyFreshLead)
  heeft dat veld niet, dus saveLeadEdits zag hem als gewijzigd en stuurde
  hem mee. Fix: constante CLIENT_ONLY_LEAD_FIELDS (lead_score, lead_lists)
  bovenin WorkInterface.jsx wordt overgeslagen, net als elk veld dat een
  object/array is (joins). De afboeking zelf ging al wel door; alleen
  notities/veldwijzigingen van dat moment gingen niet mee.
  REGEL: een veld dat de app zelf aan een lead toevoegt hoort in
  CLIENT_ONLY_LEAD_FIELDS.

- **RECRUITER MAAKT PLANNING-ACCOUNTS EN GEEFT ZE LATER EEN FUNCTIE (v125,
  2026-10-05, migratie toegepast in losse statements):** wens Noah: een
  recruiter met het recht "Accounts aanmaken" (v107-vinkje) geeft een
  aangenomen sollicitant alvast een account voor de rooster-app. Dat is ALTIJD
  een planning-account. Begint de persoon echt, dan geeft de recruiter het
  account een functie: beller, backoffice of accountmanager (of planning
  laten). Nooit manager, admin of recruiter.
  1. src/lib/accounts.js: rollenVoorMaker(profile) (admin = alles, recruiter =
     ['planning'], anders ROLLEN_ZONDER_ADMIN, waar 'planning' nu ook in zit),
     FUNCTIES_UITDEELBAAR / FUNCTIES_AANPASBAAR / FUNCTIE_LABELS en
     wijzigFunctie(userId, rol) -> RPC account_functie_wijzigen. EmployeeModal
     kiest als standaardrol de eerste toegestane rol (anders stond de select op
     'employee' terwijl alleen 'planning' kiesbaar was).
  2. Weergave "Accounts" op /recruitment (?view=accounts, nav-link in de header
     alleen met can_create_users): src/components/AccountFuncties.jsx, lijst van
     accounts in de org (planning bovenaan, vinkje "Alleen planning", zoekveld),
     per account een functie-select + "Bevestig". Admin/manager/recruiter-
     accounts staan erin maar zijn niet aan te passen ("Alleen de beheerder").
  3. DB: nieuw_account_afronden laat een niet-admin nu ook 'planning' uitdelen
     en een recruiter ALLEEN 'planning'. Nieuwe RPC account_functie_wijzigen
     (security definer): aanroeper admin/manager/can_create_users en actief,
     doel in dezelfde org, niet jezelf; niet-admin mag alleen een account dat
     nu planning/employee/backoffice/accountmanager/extern is aanpassen en
     alleen planning/employee/backoffice/accountmanager uitdelen. Log in
     public.account_functie_log (alleen admin leest).
  4. BUG UIT V107 GEFIXT: trigger guard_profile_privileges op profiles weigerde
     elke rolwijziging door een niet-admin, dus een manager/recruiter kon via
     nieuw_account_afronden nooit een accountmanager- of backoffice-account
     afronden. De trigger slaat nu over als leadgen_systeem() waar is; beide
     RPC's zetten set_config('leadgen.systeem','1') alleen rond hun eigen
     UPDATE en halen hem daarna weer weg. Directe UPDATE van profiles.role door
     een niet-admin blijft geweigerd (getest als Serge, teruggedraaid).
     REGEL: bij een RPC die profiles.role/organization_id zet voor een
     niet-admin: eigen controle + die vlag, nooit de trigger versoepelen.
  Serge en Mo hebben het vinkje "Accounts aanmaken" nog NIET aan; dat zet Noah
  zelf in Admin > Team. Migratie: migration_v125_recruiter_planning_functie.sql.

- **NAAM EN E-MAILADRES VAN EEN ACCOUNT WIJZIGEN (v126, 2026-10-05, migratie
  toegepast, manage-password v11 live):** wachtwoord resetten bestond al (v35);
  nu kan een admin in Admin > Team ook de naam en het e-mailadres (= inlognaam)
  van een ander account aanpassen. Knop met het UserCog-icoon naast het
  sleutel-icoon op de medewerkerskaart, popup
  src/components/EditAccountModal.jsx. Loopt via DEZELFDE Edge Function
  manage-password met body { targetUserId, action: 'account', newEmail?,
  newName? }: alleen rol admin (zelfde org-check als bij wachtwoorden), nooit
  voor jezelf (eigen gegevens gaan via "Mijn account"). E-mail wordt direct
  gezet met email_confirm (geen bevestigingsmail), ook in profiles.email;
  naam in auth user_metadata + profiles.full_name. Dubbel adres geeft een
  409 met een duidelijke melding. Log: password_reset_log met method 'account'
  en nieuwe kolom details ("e-mail: oud -> nieuw; naam: ...").
  Migratie: migration_v126_account_gegevens.sql.

- **AANBRENGER: KLANT BRENGT ANDERE KLANTEN AAN (v127, 2026-10-05, migratie
  toegepast door Noah in de SQL-editor, in twee stappen: eerst de
  profiles-constraint met lock_timeout omdat de app die tabel continu leest
  en het anders deadlockt, daarna migration_v127_stap2.sql voor de rest):** wens Noah: een klant van bijvoorbeeld ProSell krijgt een
  account om andere bedrijven aan te brengen. Geen vergoeding in het systeem
  (bewuste keuze), alleen de stand zien.
  1. Nieuwe rol 'aanbrenger' (profiles_role_check). Zit in is_planning(), dus
     net als planning/extern geen leads, lijsten of chat. Frontend: ProtectedRoute
     allowAanbrenger, alles anders gaat naar /aanbrengen; HomeRoute idem;
     Header/MobileNav tonen alleen "Aanbrengen". Aanmaken via de gewone
     "Nieuw account"-knop (EmployeeModal, ROLLEN_ZONDER_ADMIN in accounts.js;
     nieuw_account_afronden laat manager/can_create_users 'aanbrenger' uitdelen,
     recruiter niet).
  2. Tabel public.campaign_aanbrengers (campaign_id, profile_id): wie mag voor
     welk project aanbrengen. Instellen in ProjectSettingsModal, blok
     "Aanbrengers" (niet bij recruitment). RLS: admin of campaign-manager
     schrijft; de aanbrenger ziet zijn eigen rijen.
  3. Pagina src/pages/Aanbrengen.jsx (/aanbrengen): formulier (bedrijfsnaam
     verplicht, plus telefoon of e-mail) + lijst eigen aanbrengingen met een
     grove stand (helper aanbrengStand: ontvangen / in behandeling / afspraak
     of offerte / klant geworden / geen klant). Alles via RPC's:
     mijn_aanbreng_projecten(), lead_aanbrengen(p_campaign, p_bedrijf, ...) en
     mijn_aanbrengingen() (beperkte velden, alleen referred_by = auth.uid()).
  4. lead_aanbrengen maakt een gewone lead: status new, lead_source
     'aanbrenger', referred_by = de aanbrenger (bestaande kolom uit v58),
     notitie "Aangebracht door <naam> op <datum>" + toelichting, in de lijst
     "Aangebracht" van het project (wordt aangemaakt als hij er niet is; lijst
     zonder eigen tarief/team, dus zichtbaar voor het hele projectteam). Rem
     30 per uur per account. created_by blijft BEWUST leeg: anders zou de
     aanbrenger via leads_update (created_by = auth.uid()) zijn eigen leads
     kunnen aanpassen. Daarna normale belwachtrij, niets nieuws voor bellers.
  REGEL: een aanbrenger krijgt nooit directe select op leads; alles wat hij
  ziet loopt via mijn_aanbrengingen().

- **AANBRENGER PLANT METEEN EEN AFSPRAAK (v128, 2026-10-05, migratie
  migration_v128_aanbrengen_afspraak.sql toegepast door Noah in de SQL-editor):** wens: Imran
  (ProSell) moet als aanbrenger bij het aanbrengen een afspraak in onze agenda
  kunnen zetten. Hij ziet NIET de hele agenda, alleen wanneer de gekozen
  accountmanager bezet is (grijs, zonder namen).
  1. RPC aanbreng_accountmanagers(p_campaign): rol accountmanager/admin in de
     org, alleen voor een aanbrenger die aan dat project hangt. RPC
     aanbreng_bezet(p_am, p_van, p_tot): afspraken (status afspraak_gemaakt in
     projecten met appointment_scheduling_enabled, duur via
     public.afspraak_minuten(type) = spiegel van appointmentConfig.js) en
     agenda_blocks, alleen tijden. REGEL: nieuwe afspraaksoort = ook
     afspraak_minuten() bijwerken.
  2. lead_aanbrengen kreeg p_am, p_at, p_type, p_straat erbij (oude versie met
     7 parameters is gedropt, anders twee overloads voor PostgREST). Met p_at:
     contactpersoon + plaats verplicht, project moet afspraken aan hebben,
     conflictcheck in de DB tegen blokkades en andere afspraken; de lead komt
     binnen als status afspraak_gemaakt, assigned_to = accountmanager,
     appointment_at/_type gezet, dus hij staat meteen in /agenda en gaat via
     tr_leads_google_agenda naar Google Agenda. appointment_by blijft leeg
     (geen beller, geen commissie).
  3. UI: Aanbrengen.jsx vinkje "Meteen een afspraak inplannen" -> keuze
     accountmanager + soort + straat, knop "Kies een moment" opent
     AgendaPickerModal met nieuwe props loadBusy (bron van bezette tijden) en
     anoniem (labels "Bezet"). mijn_aanbrengingen geeft nu ook afspraak_op en
     afspraak_soort terug, zichtbaar in de lijst.

- **KLANTWEERGAVE OFFERTE OP MAAT + BEST EFFORT SLA + DELEN VIA WHATSAPP
  (v133, 2026-10-07, geen migratie):**
  1. public/tools/offerte-vrij.html: de knop "Klantweergave" verbergt nu het
     hele bewerkformulier (stap 1-3) en toont #klantview: een nette offerte
     (titel "Voorstel voor <bedrijf>", datum, geldig tot, betaling, regels,
     totalen, afspraken, contactpersoon) op een achtergrond in de kleur van het
     merk (--hero/--tint afgeleid van --acc, dus per merk anders). Stap 4
     Akkoord blijft eronder staan zodat de klant meteen kan tekenen. De knop
     in de kopbalk heet dan "Terug naar bewerken". renderKlantView() draait
     mee in calc() en applyMode(). Print/PDF (#doc) is ongewijzigd.
  2. Akkoordtekst (akkoordTekst()) bevat altijd SLA_ZIN: best effort SLA,
     geen vaste beschikbaarheid of reactietijd. Ook bij een eigen akkoordtekst
     van het merk wordt hij erachter geplakt.
  3. Na "Verstuur ter ondertekening": extra knop "Via WhatsApp sturen"
     (deelWhatsApp, wa.me met het telefoonnummer van de klant).
     Tekenen.jsx: knop "Download offerte (pdf)" ook al vóór het tekenen.


- **GOOGLE AGENDA: VERLOPEN KOPPELING (v134, 2026-10-07, kolom + RPC
  toegepast, google-agenda-busy v8 / -push v9 / -oauth v8 live):** de
  koppeling van Noah stopte precies 7 dagen na koppelen met "Token has been
  expired or revoked": het Google Cloud-project stond op "Testen", dan laat
  Google refresh tokens na 7 dagen vervallen. Oplossing: app op "In productie"
  zetten (Google Auth Platform > Doelgroep) en opnieuw koppelen.
  In de code: `google_agenda_accounts.opnieuw_koppelen` wordt true als Google
  `invalid_grant` geeft (accessToken() in google.ts, gooit KoppelingVerlopen).
  busy slaat die accounts over, push doet niets, oauth zet hem weer op false.
  Andere tokenfouten zijn tijdelijk en worden de volgende ronde opnieuw
  geprobeerd. Frontend leest de stand via NIEUWE RPC
  `google_agenda_status_v2()` (de oude google_agenda_status() bestaat nog,
  want een DROP liep vast via de MCP-tool) en toont dan een knop
  "Opnieuw koppelen". Migratie: supabase/migrations/migration_v134_google_opnieuw_koppelen.sql.

- **VERKLARINGEN: SJABLONEN, BEDRAGEN AANPASSEN, LINK ZONDER ACCOUNT (v137,
  2026-10-09, migratie toegepast):** uitbreiding op v136.
  1. `public.overeenkomst_sjablonen` (meerdere sjablonen, elk met naam, tekst,
     opdrachtgever en standaardbedragen in `tarieven`; precies een
     `is_standaard`). Het oude `overeenkomst_sjabloon` (id=1) is gekopieerd als
     "Standaard" en wordt niet meer gebruikt. RLS: lezen wie mag versturen,
     schrijven alleen admin, standaard niet te verwijderen. Tabblad
     "Sjablonen" op /overeenkomsten; in de verstuur-popup kies je een
     sjabloon (vult de bedragen) en kan admin de bedragen opslaan in het
     sjabloon of als nieuw sjabloon.
  2. Bedragen van een verklaring die nog niet getekend is aanpassen: knop
     "Bedragen" in het overzicht -> RPC `overeenkomst_tarieven_wijzigen`
     (zelfde rechten als intrekken), zet tarieven + inhoud_hash opnieuw.
  3. Via link: `overeenkomsten.profile_id` mag leeg, met `ontvanger_naam`,
     `ontvanger_email` (optioneel) en `token` (48 hex). `overeenkomst_versturen`
     heeft nu 5 parameters (p_profile, p_tarieven, p_sjabloon, p_naam,
     p_email) en geeft `{id, token}` terug; p_profile leeg = link (rem 50/uur).
     Publieke pagina `/verklaring/:token` (src/pages/VerklaringLink.jsx,
     buiten ProtectedRoute, vrij van onderhoudsmodus en OvereenkomstGate) via
     RPC's `overeenkomst_via_link` en `overeenkomst_tekenen_link` (anon mag
     uitvoeren; rem 30 per 10 min per IP; akkoord.methode = 'link'). Na tekenen
     krijgt de verstuurder een melding. Het tekenformulier is
     `TekenFormulier` uit OvereenkomstGate.jsx, gedeeld door app en link.
     ReachConnect mailt de link niet zelf: Noah kopieert hem.
  Een link-verklaring met hetzelfde e-mailadres als een beller telt in
  "Nog geen verklaring" als gedekt. Koppelen aan een account later gebeurt
  niet automatisch. Migratie: migration_v137_verklaring_sjablonen_link.sql.

- **ZEGGE + NEDERLANDS RECHT IN DE VERKLARING (v138, 2026-10-09, geen
  migratie):** in de tarieventabel van een verklaring (OvereenkomstTekst.jsx,
  dus ook tekenscherm, linkpagina en pdf) staat onder elk bedrag "zegge: ..."
  in woorden, via bedragInWoorden() in src/lib/overeenkomsten.js (tot
  miljoenen, met centen, tweeëntwintig met trema). Wordt live uit de bedragen
  berekend, dus niet in inhoud_hash. Sjabloon "Standaard" kreeg artikel 9
  "Welk recht geldt" (Nederlands recht, bevoegde rechter in Nederland), versie 3.
  De oude overload overeenkomst_versturen(uuid, jsonb) staat nog in de database
  (drop vraagt bevestiging in de MCP-tool); onschuldig.

- **VERKLARING MET % VAN DE ORDERWAARDE + ACCOUNTMANAGERS (v139, 2026-10-09,
  migratie toegepast):** een tariefregel kent naast `afspraak` en `sale` (euro)
  nu ook `sale_procent` (0-100, % van de orderwaarde); de tabel in de
  verklaring toont "10% van de orderwaarde" met "zegge: tien procent"
  (procentInWoorden in src/lib/overeenkomsten.js). Nieuwe kolom
  `overeenkomst_sjablonen.ontvanger_rol` (label "Appointment setter" /
  "Accountmanager"), bij versturen meegekopieerd in
  `overeenkomsten.opdrachtgever->>'ontvanger_rol'`. overeenkomst_versturen
  staat nu ook rol accountmanager toe; VERKLARING_ROLLEN dus ook, en de
  OvereenkomstGate geldt dan ook voor hen. Sjablonen "ProSell setter" (10%)
  en "ProSell accountmanager" (20%) aangemaakt.
  Migratie: migration_v139_verklaring_procent_accountmanager.sql.

- **MENU LINKS VOOR IEDEREEN + NIEUW ACCOUNT VOOR MANAGER (v140 + v142,
  2026-10-13 live gezet, v140-migratie was al toegepast):**
  1. v140: de linker zijbalk (Header.jsx, .admin-sidebar) staat er nu voor
     elke rol; het blok "Beheer" alleen voor de echte admin. Agenda en Mijn
     afspraken staan alleen in het menu met profiles.can_view_agenda (vinkje
     in Admin > Team; admin en accountmanager altijd), App.jsx AgendaGate.
     Offertes alleen als een project een offerte-tool heeft. Eigen
     afboekredenen kunnen per project (custom_dispositions.campaign_id).
  2. v142: de knop "Nieuw account" op het Dashboard gebruikt alleen
     magAccountsAanmaken(profile), dus een manager ziet hem altijd (dat mocht
     in de RPC al). Aanleiding: Lily (manager) zag hem niet; haar vinkje
     can_create_users stond in de database nog uit.


- **OPVOLGING: GEEN GEHOOR = NIEUW, WACHTRIJ, AUTOMATISCH VRIJGEVEN,
  BLOK VANDAAG OPVOLGEN (v144, 2026-10-19, migratie toegepast):**
  Aanleiding: analyse 19-10. 276 opvolgingen te laat, 132x geen gehoor in
  PROSELL gemiddeld 13 dagen blijven liggen, terugbelafspraken die alleen de
  eigenaar mocht bellen (ook als die gestopt was).
  1. Geen gehoor (en voicemail) is GEEN opvolging meer. In bordprojecten wordt
     de lead weer van niemand (trigger leads_owner_on_status + useLeads +
     LeadBoard.moveLead) en staat hij in kolom Nieuw (leadBoard.js). Geen
     "Opvolgen"-datum of rode te-laat meer (followUps.planningDate,
     followUpUtils.isFollowUpDue), niet in het Te doen-paneel
     (REMINDER_STATUSES). 5x op een rij blijft "Niet bereikbaar".
  2. claim_next_lead volgorde: eigen terugbelafspraak > eigen slot > opvolging
     waarvan de tijd om is (oudste eerst) > rechtsvorm bekend > score > nieuw en
     geen gehoor. Geen gehoor sluit ACHTERAAN aan (sorteert op updated_at = moment
     van de poging, nieuw op created_at). Een vrije terugbelafspraak
     (assigned_to leeg) mag nu iedereen pakken, ook in bordprojecten.
  3. public.opvolgingen_vrijgeven() via pg_cron reachconnect-opvolgingen-vrijgeven
     (elk uur :12): in bordprojecten gaan terugbelafspraak / later_bellen /
     mail_verstuurd / onjuiste_timing terug naar de lijst (assigned_to leeg) als
     ze 2 werkdagen te laat zijn (public.plus_werkdagen) of de eigenaar
     inactief/verwijderd is. Ook geen-gehoor-leads die nog een eigenaar hadden.
     offerte_verzonden en afspraken NIET. Melding (type opvolging_vrijgegeven)
     aan de eigenaar en aan de managers van het project. Ruimt ook sloten op van
     gestopte medewerkers en sloten >12 uur op vrije nieuw/geen-gehoor-leads.
  4. RPC public.opvolg_overzicht() + src/components/OpvolgBlok.jsx op het
     Dashboard: eigen "vandaag" en "te laat"; admin/manager ook per persoon en
     "Vrij in de leadlijst".
  Eenmalig: 15 open leads van Wiam, Mehmet en Sened op new gezet; eerste run
  van de vrijgeef-functie zette 109 leads terug in de lijst.
  Migratie: supabase/migrations/migration_v144_opvolging.sql.

- **BELLER GESTOPT = LEADS "OVERGENOMEN" (v145, 2026-10-19, migratie deels
  toegepast):** zet een admin iemand op inactief of in de prullenbak (Admin.jsx
  handleToggleActive / handleDeleteEmployee), dan roept de app RPC
  public.leads_vrijgeven_van(p_profile) aan: alle open leads (niet recruitment,
  geen eindstatus, geen afspraak) worden van niemand, status en opvolgmoment
  BLIJVEN staan (er was al contact), leads.overgenomen_van/_op worden gezet, de
  notitie krijgt "[Overgenomen van X (gestopt) op dd-mm-jjjj]" en de managers van
  het project krijgen een melding. Zichtbaar als chip "Overgenomen van X" op het
  bord, filter "Overgenomen" op /leads en de banner OvergenomenBanner.jsx in het
  belscherm. Het label gaat weg zodra iemand de lead een nieuwe status geeft
  (useLeads.handleLeadDisposition en LeadBoard.moveLead zetten overgenomen_van
  null). De DB-triggers uit het migratiebestand staan er NIET in (MCP liep vast
  op create trigger); de app doet het werk. Eenmalig gedraaid voor Houda (2 leads).
  Migratie: supabase/migrations/migration_v145_overgenomen.sql.

- **AGENDAKEUZE: WERKTIJDEN + EERSTVOLGENDE VRIJE MOMENTEN (v146, 2026-10-19,
  geen migratie):** AgendaPickerModal (belscherm "Zet in agenda" en
  /aanbrengen) toont bovenaan de eerstvolgende 8 vrije momenten van de gekozen
  accountmanager in de komende 14 dagen (max 2 per dag, met de duur van de
  gekozen soort), met 1 klik te kiezen. Tijd buiten WERKTIJDEN
  (src/lib/appointmentConfig.js, nu ma-vr 09:00-18:00) en tijd die minder dan
  MIN_VOORUIT_MIN (60) minuten vooruit ligt is grijs en niet aanklikbaar. Per dag
  staat in de kop hoeveel werktijd nog vrij is. Bezette tijd komt zoals voorheen
  uit afspraken + agenda_blocks (ook Google-blokkades, v114). Een gekozen moment
  onthoudt zijn eigen week (pickedSlot.weekKey). Andere werktijden = alleen
  WERKTIJDEN aanpassen.

- **VLOEIENDER: PAGINA'S APART LADEN + ZACHTE OVERGANG (v147, 2026-10-19, geen
  migratie):** de app was 1 bestand van ~2 MB (alle 31 pagina's). Nu laadt
  App.jsx alleen Login, Home en Dashboard meteen; de rest via laadPagina()
  (React.lazy). Mislukt het laden van een paginabestand (oud bestand weg na een
  deploy), dan herlaadt de app 1 keer (sessionStorage 'reachconnect-chunk-herladen').
  Na inloggen laadt laadAlvast() de vaste pagina's stil op de achtergrond
  (requestIdleCallback), zodat doorklikken direct gaat. Suspense-fallback
  PaginaLaden toont pas na 250 ms een draaiertje (.rc-laden). Pagina's staan in
  <div key={pathname} className="rc-pagina"> met een fade van 0,18 s (alleen
  opacity, nooit transform: dat breekt position: fixed in een pagina).
  useOnderhoud pollt nog elke 5 min (was elke minuut, 5.000+ verzoeken/dag);
  realtime doet het snelle werk.
  REGEL: een nieuwe pagina in App.jsx = laadPagina(() => import('./pages/X')),
  en importeer nooit een pagina vanuit een component (dan zit hij weer in het
  hoofdbestand).

- **NIEUW DESIGN (v2) VOOR IEDEREEN (v148, 2026-10-19, geen migratie):** op
  verzoek van Noah staat v2 nu voor alle gebruikers aan (DESIGN_UITROL_PLAN fase
  4, start). src/lib/design.js designVoor(profile): altijd 'v2', behalve een
  admin met profiles.ui_design = 'v1' (noodknop: palet-icoon in de kopbalk, alleen
  voor jezelf). normalizeDesign() en index.html vallen nu terug op v2. Alle
  profielen eenmalig op ui_design='v2' gezet. De kolom-default in de database is
  nog 'v1' (ALTER op profiles loopt via MCP vast), maar dat maakt niet uit: alleen
  een admin kan v1 zien. Nog te doen uit fase 3: de nieuwe schermindelingen
  (design-canvas "ReachConnect design-upgrade") scherm voor scherm bouwen.

- **NIEUW BELSCHERM, STAP 1 (v149, 2026-10-19, geen migratie):** in design v2
  vervangt src/components/belscherm/BelHero.jsx de oude subkop van
  WorkInterface: regel "waarom bel je" (terugbelafspraak / later bellen / na
  mail / eerder niet opgenomen / nieuwe lead, met relativeDue), naam groot +
  rechtsvorm-chip, nummer groot (mono) met kopieerknop, grote Bellen-knop en
  Mail/Route/Website/KvK. Offerte-knoppen, Compliance-melding en lijstnaam staan
  in renderSubActies() (gedeeld met de oude v1-subkop). De afboekknoppen staan
  op desktop in twee groepen: "Gesprek gehad" en "Niet gesproken"
  (NIET_GESPROKEN bovenin WorkInterface). Alleen opmaak: geen handler, hook of
  status veranderd. CSS: .bh-* en .wi-dgroep in design-v2.css. Volgende
  stappen uit het canvas: afboekpaneel rechts, terugbellen met snelle tijden,
  Ongedaan maken + automatisch volgende lead.

- **DAGDOEL + BEREIK (v150, 2026-10-19, migratie v150a toegepast):**
  1. Elke beller zet zelf zijn doel voor vandaag: tabel public.dagdoelen
     (user_id, dag, doel; RLS: eigen rijen schrijven, admin/manager lezen; GEEN FK
     naar profiles, die liep via MCP vast). Hook src/hooks/useDagdoel.js (doel van
     vandaag, voorstel = laatste doel, bewaar(), event 'reachconnect-dagdoel' houdt
     dashboard en belscherm gelijk). Valt terug op payout_rules.min_calls_per_day.
  2. Belscherm-kopbalk: DoelChip (38 / 80 met balkje, klik = doel zetten) en
     BereikChip ("Goed bereik 83%"). Stoppen onder je doel vraagt een tweede klik
     (klikStoppen in WorkInterface); doel gehaald = toast.
  3. Dashboard (bellers): src/components/MijnDag.jsx met doel, voortgang,
     "op dit tempo ben je om 16:30 klaar" en een balkje per uur (9-17) met de
     beste uren groen.
  4. Bereik: RPC public.bereik_per_uur(p_dagen) -> uur/pogingen/opgenomen
     (werkdagen, geen bord-acties, sales). src/hooks/useBereik.js cachet 30 min,
     telt een uur pas mee vanaf 15 gesprekken; goed = 3 punten boven gemiddeld,
     minder = 5 punten onder.
  5. "Ongedaan maken" na afboeken: RPC afboeking_terugdraaien staat klaar in
     supabase/migrations/migration_v150b_afboeking_terugdraaien.sql maar is NOG
     NIET toegepast (bevat een delete; MCP vroeg bevestiging en brak af). De
     knop in de app wordt pas gebouwd als de functie bestaat.

- **LEAD VOOR LEAD (LVL) + VIDEOCALL 30 MIN + KEUREN + MEET-LINK (v152,
  2026-10-21, migratie toegepast, google-agenda-push v10 live):**
  1. Werkwijze bellers: `campaigns.werkwijze` ('bord' standaard | 'lvl'), in
     ProjectSettingsModal "Hoe werken de bellers?". Per medewerker te overrulen:
     `profiles.werkwijze` (null = volg project), select "Werkwijze" op de
     medewerkerskaart in Admin > Team. Regel in src/lib/werkwijze.js
     (werkwijzeVoor): admin/manager altijd bord. LVL = LeadBoard toont een beller
     geen bord/lijst maar src/components/LvlStart.jsx met "Start bellen" per lijst
     (startWorkingWithList, wachtrij via claim_next_lead). Admin in werkmodus
     Beller ziet het ook. Staat LOS van board_view_enabled: die vlag blijft de
     eigenaar-regels (v79/v144) sturen. Zichtbaar: chip LVL/Bord op de
     projectkaart (Projecten & Leads) en kolom + filter in Admin > Team
     (LVL* = per medewerker ingesteld, "LVL + Bord" = gemengd over projecten).
  2. Afspraaksoort `videocall` (30 min): appointmentConfig.js, CHECK
     leads_appointment_type_check, afspraak_minuten(), google.ts (3x). Bij een
     videocall zijn straat en plaats niet verplicht (WorkInterface en bord).
  3. Pagina /videocalls (src/pages/Videocalls.jsx, VideocallsGate: admin,
     manager, accountmanager of can_view_agenda): per dag, filters Te keuren /
     Komend / Vandaag / Week / Geweest / Alles + accountmanager, live via realtime.
     Goedkeuren/afkeuren = bestaande `leads.appointment_approved` (+_at/_by);
     trigger leads_commissie_guard laat alleen admin of manager van DAT project
     toe. Manager ziet de knoppen alleen bij zijn eigen projecten
     (campaign_managers).
  4. Meeting-link: `leads.appointment_meet_link` (alleen https, max 500). Zetten
     door admin, manager of de accountmanager, op /videocalls en in
     AppointmentModal (ook knop "Nieuwe Meet maken" = meet.google.com/new).
     Gaat mee naar Google Agenda (omschrijving + locatie). De update stuurt
     appointment_at mee zodat tr_leads_google_agenda vuurt.
  Migratie: supabase/migrations/migration_v152_lvl_videocall.sql.


- **PLAATSINGEN: WIE WERKT WAAR (v153, 2026-10-30, migratie toegepast;
  ):** weergave "Plaatsingen" op /recruitment (?view=plaatsingen,
  ook in het recruiter-menu). Bord met kolom "Nog niet geplaatst" + een kolom
  per locatie in `public.plaatsing_locaties` (naam, soort callcenter |
  opdrachtgever | buitendienst | anders, plaats; verwijderen = actief false,
  alleen als er niemand meer werkt). `public.plaatsingen`: profile_id OF
  lead_id (aangenomen sollicitant zonder account), naam, functie, start_op,
  eind_op. Max 1 lopende plaatsing per persoon (unique index waar eind_op
  null). Slepen of de popup = verplaatsen: oude rij krijgt eind_op vandaag en
  er komt een nieuwe rij (geschiedenis in de popup); was de plaatsing van
  vandaag, dan wordt hij gewoon aangepast. RLS: `mag_plaatsingen()` (actieve
  admin/manager/recruiter) + zelfde org. Accounts met rol admin/aanbrenger/
  extern staan er niet in. Component: src/components/Plaatsingen.jsx.
  Migratie: supabase/migrations/migration_v153_plaatsingen.sql (maakt ook
  "Callcenter Arnhem" en "Rocher" aan).

- **KENNISMAKINGSGESPREK VIA DE MAILBRON (v154, 2026-11-02, migratie
  toegepast, mailstatus v18 + bron-afspraken v1 live):** BeautyInfo (closer
  Collin, agenda via cal.com) kent nu /api/reachconnect/afspraken.
  1. Belscherm: knop "GESPREK INPLANNEN" naast Mailingservice als de bron
     `afspraken: true` heeft in src/lib/mailSources.js (bronKentAfspraken).
     Popup src/components/BronAfspraakModal.jsx haalt vrije tijden op en boekt
     via Edge Function `bron-afspraken` (verify_jwt aan, toegang via RLS op de
     lead, 60/uur per beller). URL = webhook-URL met /mail -> /afspraken,
     sleutel = die van de Mailingservice (campaign_mail_secrets). Lukt het
     niet: boekingslink van de bron om te kopieren.
  2. Na een geboekte tijd zet `public.bron_afspraak_verwerken()` (alleen
     service_role) de lead op afspraak_gemaakt, appointment_type videocall,
     appointment_at, appointment_meet_link, appointment_by = de beller, plus
     een call_logs-rij (source 'bron_afspraak', duur 0). Het belscherm boekt
     daarna NIET nog eens af, het gaat alleen door naar de volgende lead.
  3. Callback (mailstatus): afspraak_gepland / _verzet / _geannuleerd / _gehad
     gaan via dezelfde functie. Plant de klant zelf (na de mail), dan telt de
     afspraak voor de beller die de mail stuurde (laatste ok-regel in
     mailservice_logs) + melding. Verzet = tijd bijwerken + melding.
     Geannuleerd = later_bellen (nu), appointment_at leeg + melding. Gehad =
     alleen vastleggen. Stond de lead al op afspraak_gemaakt, dan geen tweede
     call_log. Volgorde via lead_mail_status.afspraak_op (occurred_at); een
     boeking door een beller zelf schuift die niet op.
     BEWUSTE UITZONDERING op v70 ("mailstatus verandert leads.status niet"):
     Noah wil dat een gesprek bij de bron telt als afspraak van de beller.
  4. lead_mail_status heeft afspraak_status/_start/_eind/_closer/_meet_url/
     _door/_op; MailStatus.jsx toont MailAfspraakChip (klik = videogesprek).
  Migratie: supabase/migrations/migration_v154_bron_afspraken.sql.

- **PERSONEEL + RECRUITER-VERDIENSTEN (v155, 2026-11-05, migratie toegepast):** tabblad
  "Personeel" in Admin (?tab=personeel), component
  src/components/PersoneelOverzicht.jsx. Twee weergaven:
  1. Wie werkt waar: per persoon functie, projecten (zelfde regel als
     getUserAssignments in Admin: via team -> campaign_teams, of als
     campaign_manager; recruitment-projecten tellen niet mee), plek (lopende
     plaatsing v153) en "Geplaatst door". Ook aangenomen sollicitanten zonder
     account die een plaatsing hebben. Filters project/plek/zoeken, CSV.
  2. Recruiter-verdiensten: keuze Noah = bedrag per sale PER GEPLAATSTE PERSOON
     en het aantal sales vult de admin ZELF per maand in (ook mensen bij Rocher
     of buitendienst; er wordt niets uit call_logs geteld).
     `plaatsingen.recruiter_id` + `plaatsingen.bedrag_per_sale`: alleen admin
     mag ze zetten (trigger plaatsingen_recruiter_guard). Plaatst een recruiter
     iemand, dan wordt hij automatisch recruiter_id; bij verplaatsen (nieuwe
     rij) gaan recruiter en bedrag mee van de vorige rij.
     `public.plaatsing_sales` (plaatsing_id + maand uniek, aantal,
     bedrag_per_sale en recruiter_id van dat moment, uitbetaald_op). Alleen
     admin (RLS). Bedrag wijzigen geldt vanaf nu; een uitbetaalde maand
     verandert niet mee. FK naar plaatsingen is on delete restrict.
  3. Ook op /manager (tab "Personeel"). De component haalt zelf profielen,
     teams, campaign_teams, campaign_managers en campaigns op. Een manager
     ziet via RLS alleen zijn eigen projecten (filter "Mijn projecten"
     standaard aan, "Iedereen" kan ook) en GEEN verdiensten (prop
     canEarnings, alleen admin). Weergave "Per persoon" (tabel, alle
     projecten als chips) of "Per project" (kaart per project; iemand in 2
     projecten staat in 2 kaarten), onthouden in localStorage
     'reachconnect-personeel-indeling'.
  Migratie: supabase/migrations/migration_v155_recruiter_verdiensten.sql.

- **NO-SHOW + COMMISSIE VAN DE MAILBRON (v157, 2026-11-17, migratie toegepast,
  mailstatus v19 live):** BeautyInfo-spec van 17-11 kent drie nieuwe statussen.
  De rest van die spec (vast lead-ID "bi-...", annuleren, 409-codes) zat al in
  v156 (commit 62fc396).
  1. `afspraak_no_show` (closer meldt: klant kwam niet): zelfde route als
     afspraak_geannuleerd. `bron_afspraak_verwerken()` zet een lead die nog op
     afspraak_gemaakt staat terug op later_bellen (nu), appointment_at leeg,
     notitie "No-show: ..." en een melding aan appointment_by.
     `lead_mail_status.afspraak_status` kent nu ook 'no_show' (rode chip
     "No-show" in MailStatus.jsx).
  2. `commissie_aangemaakt` / `commissie_vervallen` (details: soort setter |
     closer, bedrag, medewerker, kenmerk, reden). Keuze Noah: TONEN, NIET
     automatisch uitbetalen. Voor soort 'setter' komt het bedrag als voorstel
     op `lead_mail_status.commissie_setter` (+ `_stand` aangemaakt | vervallen,
     `_op`, `_naam`); nieuwste occurred_at wint. AppointmentModal (blok
     "Uitbetaling beller", alleen admin/manager) toont "Voorstel van
     BeautyInfo: EUR x" met knop "Overnemen" (vult het veld, Opslaan blijft een
     eigen klik) of een rode regel bij vervallen. Melding type `bron_commissie`
     gaat naar de managers van het project, anders de admins van de org; NIET
     naar de beller. Commissie voor de closer staat alleen in de tijdlijn
     (lead_mail_events). Een commissie-update verandert laatste_event, fase en
     actie_nodig niet.
     REGEL: een bedrag van een bron zet nooit zelf leads.appointment_commission;
     dat blijft een handeling van admin/manager (trigger leads_commissie_guard).
  Getest met de echte sleutel op lead "NOAH TEST" (alles 200); de no-show-route
  op een lead met afspraak is in de database getest en teruggedraaid.
  Migratie: supabase/migrations/migration_v157_no_show_commissie.sql.

- **STANDAARD VERKLARINGEN + NIEUW VERKLARINGEN-SCHERM (v158, 2026-11-20,
  migratie toegepast):** wens Noah: makkelijker verklaringen maken, met vaste
  standaarden, zodat mensen iets op papier hebben zonder veel verplichtingen
  voor ons.
  1. `overeenkomst_sjablonen.snelkeuze` (int, volgorde van de kaart; null =
     geen kaart) en `.omschrijving` (korte uitleg op de kaart). Vier nieuwe
     sjablonen: Setter Recruitment, Setter Marketing, Setter BeautyInfo,
     Closer. Zelfde artikelen 3-11 voor alle vier: alleen betaald op netto
     resultaat, geen garantie op werk of uren, per direct stoppen, onze
     aansprakelijkheid max wat we in de laatste 3 maanden betaalden, nieuwe
     bedragen alleen via een nieuwe verklaring. Bedragen die nog niet
     vaststaan (Recruitment, Closer BEAUTYINFO) staan leeg in het sjabloon;
     de popup dwingt dan invullen af.
  2. /overeenkomsten (Overeenkomsten.jsx): tegels (wacht / getekend / nog geen
     / ingetrokken, klik = filter), kaarten met de standaarden en "Versturen",
     chips "Nog geen verklaring" (accountmanager krijgt Closer als voorstel),
     tabel met kolom Verklaring (sjabloonnaam) en zoekveld. "Link maken" en
     "Verklaring versturen" zijn een knop "Nieuwe verklaring"; de popup heeft
     drie stappen (welke, voor wie, bedragen) en bedragen staan dicht tot je
     op Aanpassen klikt. Link-scherm heeft "Via WhatsApp sturen".
  3. Tab "Teksten aanpassen" (was Sjablonen): vinkje "Als kaart tonen" en
     veld "Korte uitleg op de kaart".
  Migratie: supabase/migrations/migration_v158_standaard_verklaringen.sql.

- **SETTERTOOL PROSELL (v160, 2026-11-24 live; gebouwd 22-11 op tak
  claude/affectionate-planck-ihwjx4 als "v159", migratie stond al in Supabase):**
  brief 22-11, teksten bijgewerkt met de kennisbank van 23-11. Setter leert, belt met het script en legt het gesprek
  vast, alles in het gewone belscherm.
  1. Teksten (script 6 stappen, 5 haken, 8 bezwaren, 4 eisen, onboarding,
     weekchecklist) staan ALLEEN in src/content/settertool.js. Aanpassen = daar.
     Placeholders [naam] [naam setter] [bedrijf] [branche] [wat viel op]
     [kanaal] [moment 1] [moment 2] vult vulScript() in; onbekend blijft [..].
  2. Aan per project: campaigns.setter_tool = 'prosell' (sleutel uit dat
     bestand). Hook src/hooks/useSetterTool.js leest hem in een losse query,
     zodat een fout het belscherm niet raakt.
  3. Belscherm (WorkInterface): paneel components/settertool/SetterScript.jsx
     (stappen, haak kiezen, bezwaren met 1 klik, "Wat viel op", branche,
     "Niet de eigenaar"). Bij AFSPRAAK: alleen Fysiek (= bezoek) of Online
     (= videocall), closer = accountmanager verplicht, plus
     SetterAfspraakVelden (interesse, beslisser, WhatsApp bevestigd).
  4. GEEN tweede statussysteem: de status loopt via de gewone afboeking.
     Na een gelukte afboeking schrijft bewaarSetterGesprek()
     (src/lib/setterGesprekken.js) een rij in public.setter_gesprekken
     (uitkomst afgeleid via uitkomstVoorStatus: afspraak / terugbellen /
     niet_eigenaar / geen_interesse / niet_bereikt). Haak, interesse en
     bezwaar gaan ook als regel in de notitie van de call_log.
  5. Pagina /settertool, te openen via de kaart "Settertool ProSell" onder
     Tools (tool_key 'settertool' in campaign_tools; geen eigen menu-item):
     onboarding + afvinklijst (public.setter_onboarding), "Te bevestigen"
     (WhatsApp achteraf aanvinken) en voor admin/projectmanager "Overzicht"
     via RPC settertool_overzicht (per setter: gebeld/bereikt uit call_logs,
     afspraken/bevestigd uit setter_gesprekken; per haak).
  6. Meldingen: pg_cron reachconnect-settertool-meldingen (elk uur :07) draait
     settertool_meldingen(): 24 uur na een afspraak zonder WhatsApp-
     bevestiging, en de dag voor de afspraak. Elk 1 keer.
  7. RLS: setter schrijft alleen op eigen naam voor een lead die hij mag zien
     in een project met de tool; lezen eigen rijen, admin of manager van het
     project. Update alleen de kolommen whatsapp_bevestigd(_op).
  8. Prijsanker (wens Noah 24-11): setter noemt NOOIT onze prijs, maar vraagt
     bij stap 4: "Ik hoor van de meeste [branche] dat ze nu ongeveer tussen de
     1.500 en 3.500 euro per maand betalen voor marketing. Komt dat bekend voor?
     Hoeveel is dat nu ongeveer bij jullie?" (wat ze NU uitgeven).
  Open: fysiek = bezoek duurt in de agenda 60 min (brief zegt 30); closers =
  de accountmanagers van het project. Open vragen staan in het redactiedoc
  "Settertool ProSell: teksten ter redactie". Migratie:
  supabase/migrations/migration_v160_settertool.sql (was v159, al toegepast).

- **LOSSE LEAD AANMAKEN PER PROJECT (v161, 2026-11-25, geen migratie):**
  Gedeelde popup src/components/NieuweLeadModal.jsx (props isOpen, onClose,
  campaignId, listId, onCreated). Te openen via "Nieuwe lead" op /leads
  (LeadBoard, project en lijst al ingevuld), het plus-icoon op elke
  projectkaart en "Lead toevoegen" bij een open lijst in Projecten & Leads, en
  de bestaande knop in Admin (oude formulier weg). ALLEEN voor admin en
  manager (knop en popup). Velden: naam (label per projectsoort),
  telefoon verplicht, contactpersoon, e-mail, website, plaats, notitie, bron
  (standaard "Handmatig"), toewijzen (alleen admin/manager). Dubbel nummer
  (laatste 9 cijfers, alleen zichtbare leads) = waarschuwing, tweede klik =
  toch opslaan. Backoffice = bruto_deal + sale_date, anders new. Project zonder
  lijst = lijst "Losse leads" wordt aangemaakt. Recruitment doet niet mee.
  Knop "Opslaan + nog een" houdt bron en toewijzing vast. cleanPhone() staat nu
  in src/utils/importUtils.js (gedeeld met ImportLeadsModal).
  REGEL: een nieuwe plek waar je 1 lead aanmaakt = NieuweLeadModal gebruiken.

- **KLANTEN IN REACHCONNECT (v162, 2026-12-01, migratie toegepast):**
  Aanleiding: Janssen Keukens was klant van ProSell (deal buiten ReachConnect)
  maar stond nog open in "bellijst afspraken 1"; Omar belde hem.
  1. `public.klanten` (naam, bedrijf, contact, telefoon, e-mail, website,
     status onboarding|actief|recurring|gepauzeerd|voormalig, diensten, mrr,
     campaign_id, bron notion|admin|beller, notion_url). RLS: ALLEEN admin.
     Eerste vulling: 11 klanten uit Notion "Klanten (CRM)".
  2. `leads.klant_id`. Trigger tr_leads_klant_koppelen (insert / wijziging van
     naam, telefoon, e-mail, website) en de triggers op klanten koppelen
     automatisch op telefoon (9 cijfers), e-mail, domein of genormaliseerde
     bedrijfsnaam (`norm_bedrijf`: zonder bv/vof/nv/holding, & = en). Voormalige
     klanten worden niet gekoppeld. Recruitment doet niet mee.
  3. Wachtrij: claim_next_lead en WorkInterface.listLeads slaan klant_id over.
     Bord: kolom Klant + chip "Bestaande klant". Bellers zien geen klantdetails.
  4. Belscherm: KlantBlok (src/components/Klanten.jsx) = rode melding, alleen
     admin ziet hem. GEEN knop voor bellers (besluit Noah 01-12): klanten zet je
     alleen in Admin > Klanten. RPC lead_is_klant bestaat nog maar is voor
     niemand meer aanroepbaar (v162d).
  5. Admin > Klanten (KlantenOverzicht): toevoegen, wijzigen, verwijderen
     (2x klikken).
  6. (v162c) RLS leads_select/leads_update: een lead met klant_id is ALLEEN
     voor admin zichtbaar en aan te passen (ook niet voor manager, accountmanager
     of de beller die de afspraak maakte; die ziet hem ook niet meer in Mijn
     afspraken). Import door een niet-admin slaat een rij die bij een klant past
     over (trigger geeft null terug), zodat de batch niet faalt.
  REGEL: een deal die buiten ReachConnect gesloten wordt, komt dezelfde dag in
  Admin > Klanten. klant_match is niet aanroepbaar door gebruikers.
  Ook 01-12: Omar is geen admin meer maar manager van PROSELL + can_create_users.
  Migratie: supabase/migrations/migration_v162_klanten.sql.

- **LAAG GLAS BOVEN V2, EERST ALLEEN ADMIN (v163, 2026-12-01, geen migratie):**
  Keuze Noah na het redesign-canvas "ReachConnect redesign voorstel": stijl Glas,
  licht = "Glas dicht", donker = "Glas donker"; admin mag het helderder zetten.
  1. src/styles/skin-glas.css, alles onder [data-design="v2"][data-skin="glas"].
     Zonder data-skin doet het bestand niets; v2 blijft voor iedereen gelijk.
     Dicht = halfdoorzichtige vlakken (--bg-card 84%) op kleurvlekken via
     --page-glow, ZONDER backdrop-filter (licht voor oude laptops). Vervaging
     alleen op .header, .modal en .wi-meer-menu. data-glas="helder" = 55% +
     blur op panelen. @media (prefers-reduced-transparency: reduce) = altijd dicht.
  2. Schakelaar: src/lib/design.js (leesSkin, leesGlas, skinVoor, applySkin,
     volgendeSkin), localStorage 'reachconnect-skin' + 'reachconnect-glas'.
     skinVoor geeft alleen een admin Glas. Knop met Layers-icoon naast het
     palet in Header.jsx: uit -> dicht -> helder -> uit. index.html zet de laag
     vooraf (geen flits). AuthContext past hem toe na het profiel.
  3. WorkInterface: motion.div van het belscherm heeft className "wi-shell"
     (alleen een haakje voor de achtergrond, geen logica veranderd).
  Volgende stap: keuze per gebruiker/organisatie in de database (Thema +
  Glas dicht/helder + "Geldt voor: alleen mij / hele organisatie"), dan Glas
  voor iedereen. REGEL: nieuwe opmaak voor Glas alleen in skin-glas.css.

- **GLAS VOOR IEDEREEN (v164, 2026-12-01, geen migratie):** Glas dicht is nu
  de standaard voor alle gebruikers (ook op de inlogpagina). src/lib/design.js:
  leesSkin() geeft 'glas' tenzij localStorage 'reachconnect-skin' = 'uit';
  skinVoor(profile) = admin volgt zijn eigen keuze, iedereen anders 'glas';
  nieuwe glasVoor(profile) = admin volgt 'reachconnect-glas', iedereen anders
  'dicht'. De Layers-knop in de kopbalk blijft alleen voor de admin (alleen
  voor zichzelf, deze browser): dicht -> helder -> uit (uit = 'uit' opslaan).
  index.html zet Glas vooraf, behalve bij 'uit' of design v1. Nog niet: keuze
  per gebruiker/organisatie in de database.

- **AGENDA: HELE DAG IN BEELD, KLIKKEN = INPLANNEN, AGENDA'S OVER ELKAAR
  (v165, 2026-12-01, geen migratie):**
  1. Proporties: de grid toont standaard 08:00-19:00 en rekt mee als er iets
     buiten valt. De hoogte per uur rekent zich uit naar de vrije ruimte op het
     scherm (min 26, max 72 px per uur; daaronder scrollt hij). Alle tijd-
     wiskunde (slepen, klikken, nu-lijn) gaat via pxPerMin en gridStartMin, niet
     meer via vaste constanten. Kopregels zijn compacter; Google Agenda-koppeling
     staat nu ONDER de agenda. Korte afspraken tonen 1 regel ("09:30 Naam").
  2. Klik op een lege tijd: admin/manager krijgt een keuze "Afspraak inplannen"
     of "Tijd blokkeren" (met wie er op dat moment vrij is). Anderen blokkeren
     direct, zoals voorheen. Knop "Afspraak" in de kopbalk doet hetzelfde.
     Popup src/components/agenda/AfspraakInplannenModal.jsx: lead zoeken (alleen
     projecten met appointment_scheduling_enabled, RLS bepaalt wat je ziet),
     accountmanager, soort, datum/tijd, contactpersoon, straat + plaats (niet bij
     videocall), sentiment. Zelfde velden als belscherm (v97/v124/v152):
     status afspraak_gemaakt, assigned_to = AM, appointment_by = wie inplant,
     conflictcheck via findAppointmentConflict, regel in activities. Geen call_log.
  3. Over elkaar (alleen admin/manager, niet in werkmodus accountmanager):
     chips per persoon (kleur uit src/lib/agendaKleuren.js) om agenda's aan/uit
     te zetten, plus "Iedereen" / "Niemand". In deze modus haalt de pagina alle
     afspraken + blokkades op en filtert in de browser; een afspraak krijgt de
     kleur van de persoon, een blokkade een gekleurde linkerrand. Groene banden
     = vrije tijd binnen WERKTIJDEN (ma-vr 09-18, niet in het verleden), keuze
     "Iedereen vrij" / "Iemand vrij" / "Geen".

- **AFBOEKKNOPPEN VASTE INDELING + SNELTOETSEN + BLACKLIST 2X KLIKKEN (v166,
  2026-12-01, geen migratie):** voorstel "knoppen per rol" (Claude Doc + Design-canvas
  van 01-12), stap 1 en 2. Alleen design v2 (WorkInterface), v1 blijft zoals het was.
  1. Vaste indeling op computer EN telefoon (constanten V2_* bovenin WorkInterface):
     Niet gesproken (geen_gehoor, verkeerd_nummer) | Gesprek gehad (afspraak_gemaakt,
     deal, geen_interesse, ... in V2_VOORRANG-volgorde) + knop Terugbellen met menu
     (terugbelafspraak, later_bellen, onjuiste_timing, nieuw_kwartaal; staat er maar 1
     van aan, dan een gewone knop) | Meer (eigen afboekredenen + blacklist).
     Vervangt de v105-regel "max 8 knoppen (telefoon 5), rest onder Meer": daardoor viel
     GEEN GEHOOR op de telefoon bij PROSELL onder Meer.
  2. Labels in gewone hoofdletters via V2_LABELS (blacklist heet "Niet meer bellen",
     verkeerd_nummer "Verkeerd nummer"); recruitment-labels via zinsTekst(). Statussleutels
     en kiesAfboeking() zijn ongewijzigd, dus rapportage/uitbetaling blijven gelijk.
  3. Blacklist: eerste klik = "Klik nog een keer: niet meer bellen" (rood), tweede klik
     binnen 5 s boekt af (klikGevaar). Geen window.confirm.
  4. Sneltoetsen 1-9 op de computer (niet op de telefoon), volgorde = volgorde op het
     scherm, de Terugbellen-knop opent zijn menu en daarin werken 1-4 weer. Niet tijdens
     typen, niet als er een popup (.modal-overlay / role=dialog) open is, Esc sluit menu's.
     Handler via sneltoetsRef (useEffect bovenin, voor de early returns).
  5. Telefoon: afboekvak max 48vh (was 30vh), knoppen 44px hoog, menu's als blad onderin.
  CSS: blok v166 onderaan design-v2.css (.wi-dv2, .wi-key, .wi-terug-menu, .wi-gevaar).
  REGEL: nieuwe vaste afboekstatus = ook in een V2_*-lijst zetten, anders valt hij in
  "Gesprek gehad" achteraan.

- **ONGEDAAN MAKEN NA SNELLE AFBOEKING (v166b, 2026-12-01, migratie toegepast):**
  stap 3 van het knoppenvoorstel. Vervangt het concept uit v150b (nooit toegepast).
  1. useLeads.logCallToDatabase maakt het call_log-id zelf (crypto.randomUUID) en
     handleLeadDisposition geeft bij geen_gehoor / verkeerd_nummer / onjuiste_timing /
     geen_interesse (TERUGDRAAIBAAR, ook eigen redenen op die basis) `terug` mee:
     call_log-id + de oude stand van de lead (status, next_contact_date, notes,
     assigned_to, contact_attempts, geen_gehoor_reeks).
  2. WorkInterface (alleen v2, alleen lijst-wachtrij, niet bij een losse lead vanaf het
     bord): balk "Afgeboekt: X bij Y. [Ongedaan maken]" 8 s boven de afboekknoppen.
     Klik = RPC afboeking_terugdraaien, de al geclaimde volgende lead wordt vrijgegeven
     en de oude lead komt terug in beeld (op slot bij de beller).
  3. RPC public.afboeking_terugdraaien(p_call_log, p_lead) controleert ZELF: eigen
     call_log, max 3 minuten, alleen die 4 soorten, het is de laatste call_log van de
     lead, de lead staat nog op die status (geen gehoor: ook 'cold'), de oude status is
     een tussenstatus (nooit deal/afspraak/blacklist/bruto_deal/...), pogingen-tellers
     kunnen alleen omlaag. Daarna lead terug + call_log weg (systeemvlag gezet).
  4. Bewust NIET terug te draaien: blacklist (afmeldlijst, contact_blokkades) en
     afspraak/deal (die hebben al een popup). Geen interesse wel, maar de mailstop bij
     de bron (stopMailsVoorLead) blijft staan; dat staat ook in de melding.
  Migratie: supabase/migrations/migration_v166b_afboeking_terugdraaien.sql. Het oude
  bestand migration_v150b_afboeking_terugdraaien.sql is achterhaald, niet draaien.


- **MANAGER MET BIJNA-ADMINRECHTEN (v167, 2026-12-02, migratie toegepast):**
  aanleiding: Omar (manager PROSELL) moet bijna alles kunnen, behalve
  compliance, foutlogboek, onderhoudsmodus en verwijderen.
  1. Sollicitanten: een manager ziet de sollicitanten van recruitment-projecten
     waar hij in campaign_managers staat (useLeads 2d, alleen recruitment, zodat
     andere manager-schermen niets anders tellen). Recruitment.jsx behandelt
     een manager als admin (gepoolde weergave + lijstfilter). Menu-item
     "Sollicitanten" voor elke manager. Omar is manager van beide
     sollicitatieprojecten gemaakt.
  2. Non-actief zetten: RPC public.account_actief_zetten(p_user, p_actief)
     (admin of manager, niet jezelf, een manager niet bij admin/manager,
     zelfde org; zet bij uitzetten leads_vrijgeven_van; log in
     account_functie_log met van/naar 'actief'/'inactief'). Knop "Op
     non-actief" / "Weer actief" (2 klikken) in /manager > Personeel
     (PersoneelOverzicht prop canDeactivate). Verwijderen kan een manager niet.
  3. Nieuwe vinkjes profiles.can_view_payouts en can_manage_klanten (Admin >
     Team, alleen bij managers; guard_profile_privileges bewaakt ze). Helpers
     public.mag_payouts() / mag_klanten(). RLS: payouts select/write en
     klanten zijn open voor die vinkjes; leads_select/leads_update laten een
     lead met klant_id ook zien aan mag_klanten(), maar alleen binnen de gewone
     project-/lijsttoegang. Route /admin/payouts (PayoutsGate) en nieuwe pagina
     /klanten (src/pages/Klanten.jsx, KlantenGate) + menu-items. payout_rules
     schrijven blijft alleen admin.
  4. Voor Omar ook gezet: can_view_agenda en can_manage_leads (bestond al),
     can_create_users stond al aan, Rapportage had hij al als manager.
  Migratie: supabase/migrations/migration_v167_manager_extra_rechten.sql.
  v167b (2026-12-08): Recruitment.jsx stuurde een manager nog terug naar
  Vandaag (poort liet alleen recruiter/admin door). Manager staat er nu bij.

- **MENU IN GROEPEN + TELEFOONBALK ONDERIN (v168, 2026-12-02, geen migratie):**
  knoppenvoorstel stap 5/9. Alles in src/components/Header.jsx.
  1. `rolGroepen` per rol: Beheer (alleen manager, bovenaan) / Werk / Overzicht /
     Meer (ingeklapt). `adminGroepen` voor de echte admin (ongeacht werkmodus):
     Mensen / Leads en klanten / Cijfers / Systeem (ingeklapt). `menuGroepen`
     haalt dubbele paden weg (eerste plek wint) en lege groepen. De oude platte
     `navLinks` + `adminLinks` zijn weg; `navLinks` bestaat nog als platte lijst
     voor isActive.
  2. Namen: TBA's heet Terugbellen, Dashboard heet Vandaag, Roosters heet Rooster,
     /accountmanagement heet Accountbeheer (botste met Klanten), Admin-tabs staan
     los in het menu via /admin?tab=... (Team, Personeel, Uitbetaling, Projecten,
     Klantenbestand, Live, Compliance, Nieuws). /admin zonder tab = Projecten actief.
  3. Ingeklapt: Meer, Mensen (v168b) en Systeem. Een ingeklapte groep gaat open als je er een pagina uit gebruikt, of als je hem
     zelf openklapt (localStorage `reachconnect-menu-open`).
  4. Telefoon (<= 900px): hamburger + uitklapmenu zijn weg. Vaste balk onderin
     (`.onder-balk`) met 3 knoppen per rol (`balkItems`) + Meer; Meer opent een
     blad met dezelfde groepen. Beller: Vandaag / Bellen (= handleWerkClick) /
     Terugbellen. Verborgen tijdens bellen (isWorking).
  5. MobileNav.jsx wordt nergens gebruikt (dode code), niet aanpassen.
  REGEL: een nieuw menu-item = in de juiste groep van rolGroepen/adminGroepen
  zetten, max 6 per groep, de rest in Meer of Systeem.
  v168c (2026-12-02): admin-menu simpeler. In werkmodus Admin (`adminModusGroepen`):
  Werk open (Vandaag, Leads, Agenda), daaronder ingeklapt Mensen (Team,
  Sollicitanten, Personeel, Verklaringen, Uitbetaling = /admin/payouts), Leads en
  cijfers (Projecten, Lead beheer, Klanten, Rapportage, Live) en Meer (alle overige
  pagina's, incl. Tarieven = /admin?tab=verdiensten, Compliance, Nieuws, Telemetrie,
  Foutlogboek, Kanban). In werkmodus Beller/Accountmanager: menu van die rol +
  Mensen / Leads en cijfers / Systeem ingeklapt.


- **TERUGBELLEN VOOR EEN COLLEGA, SNELLE TIJDEN, BELGESCHIEDENIS (v170,
  2026-12-03, migratie toegepast):**
  1. Terugbelafspraak voor een collega: in de afboek-popup van
     'terugbelafspraak' (WorkInterface) staat "Wie belt terug?" (PersonSelect,
     leeg = "Ikzelf"). De lijst komt uit RPC `terugbel_collegas(p_lead)`:
     actieve collega's die via team of campaign_managers aan het project van
     de lead hangen, plus admins (geen planning/extern/aanbrenger). Na de
     gewone afboeking roept submitDisposition RPC
     `terugbel_voor_collega(p_lead, p_collega)` aan (security definer): alleen
     als de laatste call_log van de lead jouw eigen terugbelafspraak van de
     laatste 10 minuten is en de collega in terugbel_collegas staat. Zet
     assigned_to op de collega (met de systeemvlag, zodat
     leads_owner_on_status hem in bordprojecten niet terugzet op de beller) en
     schrijft een melding (type `terugbel_voor_jou`). De notitie begint met
     "Terugbellen door <naam>". Lukt de RPC niet, dan staat de afboeking er
     wel en blijft de lead van de beller (rode melding). De call_log blijft
     van de beller die het gesprek voerde. Nog NIET op het bord (LeadBoard
     confirmDatePrompt), alleen in het belscherm.
  2. Snelle tijden: bij 'terugbelafspraak' en 'later_bellen' staan onder het
     datumveld de knoppen Morgen / Over 3 dagen / Over een week / Over 2 weken
     / Over een maand (SNEL_TERUG + snelTerugMoment bovenin WorkInterface).
     Ze vullen alleen nextContactDate; weekend schuift naar maandag. Status
     blijft later_bellen met die opvolgdatum. Let op v144: in bordprojecten
     geeft opvolgingen_vrijgeven de lead vrij als hij 2 werkdagen te laat is.
  3. Pagina /belgeschiedenis (src/pages/Belgeschiedenis.jsx, menu
     "Belgeschiedenis": Overzicht voor beller/manager/recruiter, Meer voor
     accountmanager, "Leads en cijfers" voor admin). Leest call_logs
     (gepagineerd per 200, 'teruggezet' niet): tijd, lead, nummer (bel-link +
     kopieren), uitkomst, duur, notitie, bron-chip (Bord, Offerte, ...).
     Beller ziet alleen zichzelf; admin/manager kiest een medewerker of
     "Iedereen" (call_logs-RLS bepaalt de rest). Filters: periode, uitkomst,
     zoeken (in de geladen regels). Klik op een regel haalt de lead op en
     opent LeadDetailModal; een lead die je niet meer mag zien (bv. klant_id,
     v162) geeft een nette melding.
  Migratie: supabase/migrations/migration_v170_terugbel_voor_collega.sql.

- **RUSTIGER BELSCHERM, SCRIPT IN APART VENSTER, VRIJE MOMENTEN IN DE
  AFSPRAAK-POPUP (v171, 2026-12-03, geen migratie):**
  1. Belscherm scrollt als 1 geheel: alles tussen de kop (BelHero) en de
     afboekknoppen zit in `<div className="wi-midden">` (meldingen, script-rij,
     SetterScript en `<main>`). Voorheen stonden die blokken vast boven
     `<main>` en bleef er op een laag scherm of telefoon geen ruimte over voor
     contactkaart en notities. `.wi-midden > * { flex-shrink: 0 }` staat in
     polish.css. REGEL: een nieuw blok in het belscherm komt IN wi-midden,
     nooit als vast blok tussen kop en footer.
  2. Script in apart venster: de link in de script-rij opent
     `/briefing/<campaignId>?venster=1` als los venster (window.open, 560x860,
     naam 'reachconnect-script'; lukt dat niet, dan een tabblad).
     BriefingScript.jsx heeft daarvoor een leesweergave: geen Header, grote
     tekst, knop "Aanpassen" naar de bestaande editor. Heeft het project een
     settertool (campaigns.setter_tool), dan staat het hele script erbij
     (SetterLees: alle stappen, haken, varianten, bezwaren; placeholders
     blijven [..] staan). Zonder ?venster=1 is de pagina zoals voorheen.
  3. SetterScript onthoudt open/dicht in localStorage
     'reachconnect-setterscript-open'; op de telefoon standaard dicht.
  4. Telefoon (v2): de belknop staat nu in BelHero (`.bh-bel.is-breed`), dus
     altijd in beeld; de losse BEL-knop in `<main>` is er alleen nog in v1.
     De overige knoppen in de kop staan op 1 rij die je opzij veegt.
  5. Contactkaart (computer): lege extra-info-velden staan dicht achter
     "+ Extra info toevoegen" (state extraOpen); gevulde velden blijven zichtbaar.
  6. Afspraak inplannen: src/components/agenda/VrijeMomenten.jsx staat in de
     afboek-popup onder accountmanager en soort. Rij met de komende 10
     werkdagen (met "n vrij" of "vol") en daaronder de vrije tijden van die dag
     (per 30 min, duur van de gekozen soort, WERKTIJDEN, MIN_VOORUIT_MIN,
     afspraken + agenda_blocks). Link "Eerste vrije: ..." kiest met 1 klik.
     Een klik vult alleen nextContactDate; de conflictcheck en de rest van de
     afhandeling zijn ongewijzigd. Het datumveld blijft ("Gekozen moment (of
     typ zelf)") en de knop "Zet in agenda" heet nu "Hele week"
     (AgendaPickerModal). Nog NIET op het bord (LeadBoard) en niet in
     AfspraakInplannenModal op /agenda; daar kan hetzelfde component in.

- **OPENBARE TERUGBELAFSPRAKEN PER PROJECT, OOK VOOR BELLERS (v172,
  2026-12-03, geen migratie):** pagina /tba (src/pages/TBAs.jsx) is opnieuw
  gebouwd. Hij haalt zelf alle leads met status terugbelafspraak op (niet meer
  via useLeads); de RLS van leads bepaalt wat je ziet, dus een beller ziet de
  afspraken in de lijsten van zijn team.
  1. Regel "openbaar" staat op 1 plek: isOpenbareTba() in src/lib/followUps.js
     = vrij (assigned_to leeg, bv. na opvolgingen_vrijgeven v144 of een gestopte
     beller v145) OF meer dan 24 uur te laat (TBA_OPENBAAR_NA_MS). Voorheen
     telde alleen "24 uur te laat".
  2. Tabbladen "Van mij" (eigen afspraken, ook als ze te laat zijn) en
     "Openbaar". Filterknoppen per project met aantallen; bij "Alle projecten"
     staat de lijst gegroepeerd per project. Tab en project staan in de URL
     (?tab=openbaar&project=<id>). Heb je zelf niets staan en ligt er openbaar
     werk, dan opent de pagina op Openbaar.
  3. Per kaart: moment + hoe laat (relativeDue), naam, nummer, plaats, lijst en
     een chip Vrij / Van <naam> / Van jou. "Bel nu" loopt via claim_lead. Een
     afspraak van een collega vraagt een tweede klik ("overnemen van X") en gaat
     dan met p_force, zodat beiden een melding krijgen (v75/v87).
  4. LvlStart (bellers op lead voor lead) toont onder de startknop "n openbare
     terugbelafspraken in dit project" met een link naar /tba voor dat project.
  CSS: .tb-* en .lvl-tba in polish.css.
  REGEL: wat een openbare terugbelafspraak is, vraag je aan isOpenbareTba().

- **GOOGLE AGENDA: MEERDERE ACCOUNTS PER PERSOON (v173, 2026-12-07, migratie
  toegepast, google-agenda-oauth v9 / -push v11 / -busy v9 live):** aanleiding:
  Noah wil naast zijn Gmail ook noah@prosellmarketing.nl koppelen. Was 1
  Google-account per medewerker (user_id was de sleutel), nu max 5.
  1. `google_agenda_accounts`: eigen `id` als primary key, `is_hoofd` (hooguit
     1 per medewerker, unieke index), uniek op (user_id, lower(google_email)).
     Het HOOFDACCOUNT heeft de agenda "ReachConnect afspraken" en krijgt de
     afspraken. Elk ander account doet alleen mee met bezette tijd (geen
     calendar_id tot het hoofd wordt). Eerste koppeling = hoofd.
  2. `agenda_blocks.google_account_id`: uit welk account een Google-blokkade
     komt. google-agenda-busy zet per account alleen ZIJN blokkades opnieuw.
     Twee accounts tegelijk bezet = twee grijze blokken over elkaar, dat klopt.
  3. google-agenda-oauth: start vraagt altijd de accountkiezer van Google
     (`prompt=consent select_account`). Callback: bestaand e-mailadres = alleen
     tokens verversen (ook "opnieuw koppelen"), nieuw adres = extra account.
     `{actie:'ontkoppelen', account_id}` haalt 1 account weg (was het hoofd, dan
     wordt het oudste werkende account hoofd). `{actie:'hoofd', account_id}`
     maakt de agenda in dat account, wisselt via RPC
     `google_agenda_hoofd_zetten` (alleen service_role) en stuurt de komende
     afspraken opnieuw; google-agenda-push ziet dat een event in een andere
     agenda staat, haalt het daar weg en maakt het in de nieuwe aan. Na koppelen
     wordt de bezette tijd meteen opgehaald (busyNu).
  4. Browser: RPC `google_agenda_accounts_lijst()` en
     `google_agenda_account_instellen(p_id, p_push, p_busy)`. De oude
     `google_agenda_status_v2()` (alleen hoofd) en `google_agenda_instellen()`
     bestaan nog voor tabbladen met een oude versie.
     GoogleAgendaKoppeling.jsx toont een blok per account met vinkjes,
     "Afspraken hierheen" en "Ontkoppelen" (beide 2x klikken) en de knop
     "Nog een Google-account koppelen".
  REGEL: google_agenda_accounts altijd bijwerken op `id`, nooit op `user_id`
  (anders overschrijft het token van het ene account dat van het andere). Het
  account voor afspraken zoek je met `.eq('is_hoofd', true)`.
  Migratie: supabase/migrations/migration_v173_google_meerdere_accounts.sql.

- **TERUGBELAFSPRAAK NIET NAGEKOMEN: TERUG IN DE LIJST MET VOORRANG (v174,
  2026-12-08, migratie toegepast):** wens Noah: komt een beller zijn
  terugbelafspraak niet na, dan zet admin/manager hem met de hand terug in de
  lijst; in projecten met "beste leads eerst" krijgen de bellers die leads eerst.
  1. /tba (TBAs.jsx): derde tabblad "Te laat" voor de echte rol admin/manager
     (isTeLaat() in src/lib/followUps.js = terugbelafspraak waarvan het moment
     voorbij is, en nog niet teruggezet). Per kaart "Terug in de lijst", bovenaan
     "Alle n terug in de lijst" (2x klikken, volgt het projectfilter).
  2. RPC `terugbel_terug_in_lijst(p_leads uuid[])` (security definer, max 500):
     actieve admin, of manager voor leads in my_managed_list_ids(). Alleen
     status terugbelafspraak met moment voorbij, geen klant. Zet assigned_to en
     slot leeg, `leads.voorrang_op` = nu, `voorrang_door`, regel in de notitie en
     een melding (type terugbel_terug_in_lijst) aan de oude eigenaar. Status en
     next_contact_date BLIJVEN staan.
  3. claim_next_lead: bij queue_mode 'score' gaat een lead met voorrang_op
     (status terugbelafspraak, van niemand) voor alles, behalve je eigen
     terugbelafspraak en je eigen slot; oudste terugzetting eerst. Bij 'fifo'
     verandert de volgorde niet (vrije opvolgingen stonden daar al voor nieuw).
  4. Voorrang gaat weg bij een nieuwe status: useLeads.handleLeadDisposition en
     LeadBoard.moveLead zetten voorrang_op/voorrang_door op null (geen trigger,
     zie v145). De sorteerregel kijkt ook zelf naar status + assigned_to.
  5. Zichtbaar: chip "Voorrang" op /tba, en in het belscherm (BelHero) de rode
     regel "Terugbelafspraak niet nagekomen: bel nu".
  Migratie: supabase/migrations/migration_v174_terugbel_terug_in_lijst.sql.

- **OPT-IN VOOR DE MAIL + MAILLIJST (v175, 2026-12-08, migratie toegepast):**
  wens Noah: een optionele knop "opt-in" voor de mail; een kopie van de lead gaat
  dan naar een maillijst, een aparte soort lijst (geen bellijst).
  1. `lead_lists.soort` ('bel' standaard | 'mail'). Een maillijst wordt nooit
     gebeld: claim_next_lead geeft er niets uit terug, en hij staat niet in
     "Start bellen" (Header.handleWerkClick, Dashboard, LvlStart) en niet in
     "Alle bellijsten" op /leads (LeadBoard belLists; je kiest hem los in het
     lijstmenu, met "(maillijst)" erachter). Chip "Maillijst" in Projecten & Leads.
  2. Per project aan: `campaigns.mail_optin_enabled` (ProjectSettingsModal, blok
     "Opt-in voor de mail", niet bij backoffice/recruitment). Standaard uit.
  3. Belscherm (WorkInterface, footer naast Mailingservice): knop "OPT-IN MAIL"
     opent src/components/MailOptInModal.jsx (e-mail verplicht, contactpersoon).
     RPC `lead_opt_in_mail(p_lead, p_email, p_contact)` (security definer,
     zelfde toegang als lead_naar_kwartaal, rem 200/uur) zoekt of maakt de lijst
     "Maillijst" in het project en zet er een KOPIE in: status 'mailen',
     `kopie_van` = de lead, `mail_opt_in_at/_by`, notitie met wie/wanneer.
     Tweede keer klikken = alleen e-mail/contactpersoon van de kopie bijwerken.
     GEEN afboeking: de lead blijft in zijn bellijst (krijgt alleen
     mail_opt_in_at, knop wordt "OPT-IN STAAT VAST") en de beller boekt daarna
     gewoon af. Afgemelde lead, adres op de afmeldlijst of bestaande klant = geweigerd.
  4. `mail_opt_in_at` is BEWUST een eigen kolom en niet `opt_in_at`: opt_in_at
     maakt een lead belbaar (lead_belstatus_basis). Toestemming om te mailen is
     geen toestemming om te bellen.
  5. Import en NieuweLeadModal tellen een kopie (kopie_van gevuld) niet als
     dubbel nummer.
  REGEL: een nieuwe plek die lijsten toont om te BELLEN filtert op
  `soort !== 'mail'`. Tel je leads over een heel project, sla dan maillijsten
  over, anders tel je de kopieen dubbel.
  Nog niet: mailen vanuit de maillijst zelf (nu: lijst bekijken en downloaden
  als Excel), en de knop op het bord. Migratie:
  supabase/migrations/migration_v175_maillijst_optin.sql.

- **EXTERNE PARTIJ IN EEN EIGEN ORGANISATIE (v176, 2026-12-09, migratie toegepast):**
  aanleiding: Nathan (bellen@nlmotion.nl, manager van project NLMotion) zag in
  Rapportage > Mails de bellers en mails van andere projecten. Oorzaak: bijna
  iedereen heeft organization_id leeg en veel policies zeggen "zelfde organisatie",
  dus een manager ziet alle profielen, lead_mail_status, mail_queue, roosters enz.
  1. Oplossing = de bestaande organisaties (v31): organisatie "NL Motion"
     (eigenaar Noah). Nathan, project NLMotion, de lijsten en de leads hebben die
     organization_id. Alle "zelfde org"-policies en RPC's (team_aanwezigheid,
     account_actief_zetten, nieuw_account_afronden, ...) schermen hem nu vanzelf af.
  2. Eigenaar: een admin die owner_id van een organisatie is mag de gegevens
     ervan lezen (policy <tabel>_eigenaar_select op elke tabel met organization_id)
     en projecten/lijsten/leads beheren (campaigns_eigenaar, lead_lists_eigenaar,
     leads_eigenaar). Een andere admin (Nick) ziet die organisatie NIET.
  3. Trigger org_erven: een lijst krijgt de organisatie van zijn project, een lead
     en een call_log die van hun lijst. Zo klopt het ook als Noah iets toevoegt.
  4. Tabellen zonder organization_id hebben een RESTRICTIVE policy
     (afmeldingen, compliance_meldingen, dagdoelen, profile_tools,
     custom_dispositions, chat_channels): wie in een organisatie zit ziet alleen
     wat bij zijn projecten/mensen hoort. Voor organisatie leeg verandert niets.
  5. nieuw_account_afronden: maakt een manager IN EEN ORGANISATIE een account aan,
     dan komt dat in zijn organisatie en meteen in de teams van zijn projecten
     (team "NL MOTION" hangt aan NLMotion). v143 (manager beheert teamleden van
     zijn projecten, i_manage_team + team_lid_toevoegbaar) stond in de repo maar
     was nooit uitgevoerd; nu wel.
  6. Dubbel project NLMOTION (leeg, 08-12 aangemaakt) staat op deleted_at.
  REGEL: een externe partij krijgt een eigen organisatie; zet project, lijsten,
  leads en accounts op die organization_id. Nieuwe tabel = kolom organization_id
  + "zelfde org"-policy, of een restrictive policy via campaigns/profiles.
  Niet afgeschermd (bewust, algemeen): flow_settings, news_items.
  Migratie: supabase/migrations/migration_v176_organisatie_scheiding.sql.

- **AFSPRAAK AFRONDEN ZEGT WAT ONTBREEKT, TIJDEN TOT 20:00, SLEPEN IN DE
  AGENDAKEUZE (v177, 2026-12-09, geen migratie):** aanleiding: een beller kreeg
  een afspraak "niet doorgedrukt". De knop AFRONDEN was uitgeschakeld zonder
  dat je het zag (zelfde kleur) en lag over de onderste velden heen, dus de
  tekst bij "Anders" en de vraag "Is de beslisser erbij?" (settertool) waren
  niet in beeld.
  1. WorkInterface: `afboekOntbreekt` (lijst met wat nog mist, op 1 plek) +
     `klikAfronden`. Boven de knop staat "Nog invullen: ..."; de knop is dan
     lichter maar WEL aanklikbaar en geeft dezelfde melding. Knop + regel
     zitten samen in `.wi-afronden` (sticky, dichte ondergrond).
     REGEL: een nieuw verplicht veld in de afboek-popup = ook een regel in
     afboekOntbreekt. Nooit een knop stil uitschakelen.
  2. WERKTIJDEN loopt tot 20:00 (was 18:00); een afspraak moet voor 20:00
     klaar zijn. Geldt voor VrijeMomenten, AgendaPickerModal, /aanbrengen en de
     groene banden op /agenda (grid standaard 08-20).
  3. AgendaPickerModal ("Hele week"): druk op een vrij moment of op het gekozen
     blok en sleep, over dagen en tijden (per kwartier). Groen = vrij, rood =
     niet vrij; loslaten op bezette tijd zet het blok op de laatste vrije plek.
     Onder de muis zie je waar een klik komt. Op een telefoon: tikken kiest,
     slepen kan aan het blok zelf. Pointer events op gridBodyRef, geen library.

- **TERUGBELAFSPRAAK: DATUM EN TIJD VERPLICHT (v178, 2026-12-09, geen migratie):**
  melding Noah: "bij terugbelverzoek wordt hij niet direct afgeboekt, info slaat
  wel op". Oorzaak: een terugbelafspraak ZONDER moment (next_contact_date leeg)
  telt in claim_next_lead als "nu aan de beurt" en staat bovenaan voor de eigen
  beller. Na Afronden kreeg de beller dus dezelfde lead meteen terug (Omar boekte
  Vloerstripper 3x af in 1 minuut). De afboeking zelf stond er wel.
  Fix: WorkInterface afboekOntbreekt + handleFinalDisposition eisen bij
  'terugbelafspraak' een datum en tijd. claim_next_lead is NIET aangepast.
  Op 09-12 stonden er nog 10 terugbelafspraken zonder moment in de database.

- **MAIL OPT-IN ZICHTBAAR OP HET BORD (v179, 2026-12-10, geen migratie):**
  vraag Noah: een lead met opt-in die op geen interesse wordt afgeboekt moet
  als "geen interesse, wel mail opt-in" terug te vinden zijn. De opslag klopte
  al (v175): leads.mail_opt_in_at op de lead + kopie in de lijst "Maillijst"
  (status 'mailen'); een afboeking raakt de kopie niet. Alleen blacklist meldt
  ook de kopie af (afmeldlijst, v98), dat is bewust. Nieuw in LeadBoard.jsx:
  chip "Mail opt-in" (bij status geen_interesse: "Geen interesse, wel mail
  opt-in") en filter "Mail opt-in (n)". GEEN nieuwe status: geen_interesse
  blijft geen_interesse, dus rapportage en wachtrij veranderen niet.

- **NOTITIE BIJ AFBOEKEN GAAT MEE NAAR DE MAILLIJST (v180, 2026-12-10, migratie
  toegepast):** flow bij "geen interesse, wel mail": beller drukt OPT-IN MAIL
  (v175, kopie in "Maillijst"), boekt daarna gewoon af (bv. GEEN INTERESSE) en
  gaat door naar de volgende lead. Geen aparte afboekreden (besluit Noah).
  Trigger tr_call_logs_optin_notitie (AFTER INSERT op call_logs, functie
  public.optin_notitie_naar_maillijst, security definer, systeemvlag rond de
  update) zet de notitie van die afboeking onderaan de notitie van de kopie:
  "[Afgeboekt als geen interesse door X op dd-mm-jjjj uu:mm] <notitie>". Alleen
  als de lead mail_opt_in_at heeft, de call_log een notitie heeft en binnen
  12 uur na de opt-in valt (vanaf 5 min ervoor). Een fout in de trigger laat de
  afboeking altijd doorgaan. Ongedaan maken (v166b) haalt de regel op de kopie
  NIET weg. Geen frontend-wijziging. Getest met rollback op een echte opt-in-lead.
  Migratie: supabase/migrations/migration_v180_optin_notitie_maillijst.sql.

- **SNELLER + APP OP HET BEGINSCHERM + RUSTIG BELSCHERM (v181, 2026-12-10,
  migratie toegepast):** wens Noah: helemaal vanaf de telefoon werken, en de
  app moet sneller.
  1. Leads niet meer altijd ophalen. `useLeads({ autoFetch: false })` haalt
     NIET de hele leadlijst op (en ververst hem ook niet na een afboeking).
     Gebruikt door het belscherm (WorkInterface) en het Dashboard. Voorheen
     haalde de app bij elke pagina ~3.700 leads (select '*') op, en het
     Dashboard daarna nog een keer, plus na elke afboeking opnieuw.
     Belscherm: wachtrij via claim_next_lead (al zo), teller "Nog n in
     wachtrij" via telWachtrij() (alleen count, head:true, zelfde regels).
     Dashboard: RPC `public.dashboard_tellers()` (security invoker, aantal per
     status, zonder recruitment).
     REGEL: een scherm dat alleen tellers of 1 lead nodig heeft gebruikt
     autoFetch: false, nooit de volle lijst.
  2. Kleiner startbestand: WorkInterface en Chat laden lazy (laadPagina in
     App.jsx). Het belscherm wordt pas gemount als isWorking waar is (cleanup
     bij sluiten blijft gelijk: unmount = releaseMyLeads). laadAlvast haalt ze
     stil vooraf op. ImportLeadsModal laadt pas bij openen (Dashboard; blijft
     daarna gemount i.v.m. auto-verrijking). vite.config.js manualChunks:
     vendor-react / -supabase / -motion / -router / -icons, die blijven na een
     deploy in de cache. index-*.js: 998 kB -> 224 kB.
  3. App op het beginscherm (PWA): public/manifest.webmanifest, iconen
     icon-192/512 + maskable, meta-tags in index.html (viewport-fit=cover,
     apple-mobile-web-app-*). public/sw.js (alleen in productie geregistreerd,
     main.jsx): /assets/* eerst uit de cache (max 200 bestanden), pagina's
     eerst van het netwerk (zonder netwerk de laatste index.html). Supabase,
     version.json en andere domeinen gaan NOOIT via de cache. netlify.toml:
     /assets/* immutable, sw.js en version.json no-cache.
     REGEL: in sw.js nooit API-verzoeken of version.json cachen.
  4. Belscherm (alleen design v2): middenstuk = src/components/belscherm/
     LeadPaneel.jsx. Geen groot notitieveld meer: knop "+ Notitie" opent een
     venster, de notitie komt als regel "[datum Voornaam] tekst" onderaan
     leads.notes en wordt meteen opgeslagen via saveLeadEdits(overrides).
     Notities staan nieuwste bovenaan. Gegevens aanpassen via knop
     (venster met alle velden). Computer: 2 vakken (notities + gesprekken,
     gegevens) die zelf scrollen; de pagina scrollt niet. Telefoon: vak met de
     laatste 3 notities + knoppen Notitie / Gegevens / Historie. Kopbalk op de
     telefoon op 1 regel (Sluiten = kruisje). CSS: blok v181 in design-v2.css
     (.wi-main-v2, .lp-*). De oude v1-weergave is ongewijzigd.
  Migratie: supabase/migrations/migration_v181_dashboard_tellers.sql.

- **EIGEN AFBOEKREDENEN ZELF KOPPELEN AAN PROJECTEN + AFBOEKBALK VERSPRINGT NIET
  (v182, 2026-12-11, migratie toegepast):**
  1. Was: een eigen reden gold in alle projecten (campaign_id leeg) of in 1
     project. Nu: `custom_dispositions.alle_projecten` (alleen admin mag hem
     aanzetten, trigger custom_dispositions_alle_guard) + koppeltabel
     `public.custom_disposition_campaigns` (disposition_id, campaign_id). RLS
     koppeltabel: lezen via de RLS van campaigns, schrijven admin of manager met
     can_edit_flows van dat project. De oude kolom campaign_id telt nog mee als
     koppeling, maar wordt niet meer gevuld.
  2. De regel staat op 1 plek: src/lib/afboekredenen.js (laadAfboekredenen,
     redenGeldtIn, koppelReden, REDEN_BASIS). laadAfboekredenen valt terug op de
     oude query als de migratie er nog niet is (`oud: true`).
     REGEL: lees custom_dispositions altijd via dit bestand. Blacklist is geen
     basis meer voor een nieuwe eigen reden (1 klik is daar te gevaarlijk).
  3. Beheer: src/components/AfboekredenenBeheer.jsx. Zonder campaignId (Projecten
     > Flows): alle redenen, knop "Projecten" per reden. Met campaignId
     (ProjectSettingsModal, blok "Eigen afboekredenen in dit project"): vinkje per
     reden + nieuwe reden maken. Alles slaat direct op.
  4. Belscherm: de afboekknoppen verschijnen pas als project, flows en redenen
     geladen zijn (`knoppenKlaar`); tot dan "Knoppen laden..." en geen
     sneltoetsen. Voorheen stond Deal 1 seconde op toets 4 en daarna Geen
     interesse. Extra acties (Gesprek inplannen, Opt-in mail, Mailingservice)
     staan rechts in `.wi-extra`, de afboekknoppen links; laat laden verschuift
     niets meer. Chip "Direct" weg, Geen gehoor en Niet meer bellen beter
     leesbaar, extra veld met een e-mailadres heet "E-mail".
  5. FIX: tabblad Personeel (Admin en /manager) crashte sinds v167 met
     "canDeactivate is not defined": WieWerktWaar gebruikte de prop en de
     knop-handlers zonder ze te krijgen. Ze gaan nu mee als props; de admin heeft
     de knop "Op non-actief" nu ook. REGEL: een build vangt een ontbrekende
     variabele NIET. Check met eslint no-undef (config in /tmp, zie v182-sessie)
     of open het scherm na een wijziging.
  6. src/components/InrichtingCheck.jsx bovenaan Personeel (alleen admin): project
     zonder bellers / zonder manager / 30 dagen niet gebeld, account actief maar
     30 dagen niets gedaan, beller zonder project, team zonder mensen. Leest
     alleen (1 count op call_logs per project). Open/dicht in localStorage
     'reachconnect-inrichting-open'. Admin > Team toont "Laden..." tijdens laden.
  Migratie: supabase/migrations/migration_v182_afboekredenen_per_project.sql.

- **ROL-SWITCHER WEG (v183, 2026-12-15, geen migratie):** de pill Admin / Beller /
  AM in de kopbalk (v94) en het blok "Rol per project" in Admin zijn verwijderd
  (besluit Noah: hij liet alleen de indeling zien, niet de echte rechten).
  AuthContext: `effectiveRole` is nu altijd `profile.role`; de naam bestaat nog
  omdat Header, App (HomeRoute), Agenda en LeadBoard hem lezen. setEffectiveRole,
  setProjectRole en getProjectRole zijn lege hulpjes. De localStorage-keys
  `reachconnect-effective-role` en `reachconnect-project-roles` worden bij het
  laden gewist. Een admin ziet dus altijd het admin-menu (adminModusGroepen).
  Ook 15-12: bij Omar staat can_manage_klanten uit (hij zag alle klanten + mrr);
  can_view_payouts blijft aan.
  REGEL: geen nieuwe "werkmodus"; wat iemand ziet regel je met rechten per
  medewerker.

- **AFSPRAAK VERWIJDEREN VRAAGT WAT ER MET DE LEAD GEBEURT (v184, 2026-12-15,
  migratie toegepast):** aanleiding: Noah verwijderde een afspraak van Omar (AA
  Elektroservice, PROSELL); de lead ging naar later_bellen van niemand (v97) en
  Lyos kreeg hem als eerste uit de wachtrij. AppointmentModal toont nu na
  "Afspraak verwijderen" de vraag "Wat doen we met de lead?": terug naar de
  beller die de afspraak maakte (appointment_by, standaard), naar een collega
  (lijst uit terugbel_collegas) of terug in de lijst voor iedereen (het oude
  gedrag). Loopt via RPC `afspraak_verwijderen(p_lead, p_naar, p_persoon)`
  (security definer, admin of manager, systeemvlag rond de update). Bij beller of
  collega wordt de lead een TERUGBELAFSPRAAK op naam met moment = nu, want
  claim_next_lead kijkt in een project zonder bord alleen bij die status naar
  de eigenaar (later_bellen op naam krijgt daar gewoon iedereen). Regel in de
  notitie + melding (type afspraak_verwijderd) aan wie hem krijgt. Let op: na 24
  uur te laat is zo'n terugbelafspraak openbaar (v172), in bordprojecten na 2
  werkdagen vrij (v144). De popup vervangt het "klik nogmaals"-patroon.
  v184b (zelfde dag): knoppen "Afgezegd" en "No-show" onder de afboekknoppen in
  AppointmentModal, ook voor de accountmanager van de afspraak. Zelfde vraag en
  zelfde RPC met p_reden 'afgezegd' | 'no_show' ('verwijderd' blijft alleen
  admin/manager). De afspraak gaat uit de agenda; de lead komt standaard bovenaan
  bij de beller om opnieuw in te plannen (melding type afspraak_afgezegd /
  afspraak_no_show, regel in de notitie, activity afspraak_<reden>). GEEN nieuwe
  lead-status en appointment_outcome blijft leeg: tellen van no-shows gaat via
  activities.action. Teksten per reden: REDEN_TEKST bovenin AppointmentModal.
  Migratie: supabase/migrations/migration_v184_afspraak_verwijderen.sql.

- **MIJN CIJFERS VOOR BELLERS (v185, 2026-12-15, migratie toegepast):** pagina
  /mijn-cijfers (src/pages/MijnCijfers.jsx, menu Overzicht > "Mijn cijfers" voor
  beller en manager). Eigen cijfers naast het gemiddelde: belletjes per afspraak,
  bereik, afspraak per gesprek, belletjes per dag, totalen en een balk per week
  (8 weken). Periode 7 / 30 / 90 dagen. Alles uit RPC `mijn_cijfers(p_dagen)`
  (security definer): geeft ALLEEN de eigen rij en een opgeteld gemiddelde van
  de bellers in dezelfde projecten (minstens 30 belletjes, pas vanaf 3 bellers).
  Een beller ziet dus nooit de cijfers van een collega. Onder 30 eigen belletjes
  toont de pagina geen oordeel (beter / rond / onder gemiddeld).
  REGEL: een gemiddelde voor bellers komt altijd opgeteld uit een RPC, nooit door
  call_logs van collega's naar de browser te sturen.
  Migratie: supabase/migrations/migration_v185_mijn_cijfers.sql (beschrijving;
  de functie zelf staat in de database).

- **DIGITALE BELVLOER PER PROJECT (v186, 2026-12-15, migratie toegepast):** plan
  van Noah: zolang er geen VoIP is toch een belvloer. Per project aan te zetten
  (campaigns.belvloer_enabled, standaard uit) in ProjectSettingsModal, met
  belkamer_url (Meet/Discord, alleen https) en belvloer_dagdoel (teamdoel
  afspraken per dag). belvloer_focus = vastgezette regel van de manager.
  1. Toegang staat op 1 plek in de database: `mijn_belvloer_ids()` (admin eigen
     org of eigenaar, manager van het project, lid van een team van het project;
     nooit planning/extern/aanbrenger) en `mijn_belvloer_beheer_ids()` (admin of
     manager van dat project). Alle policies en RPC's gebruiken die twee.
     Getest als Noah (admin), Omar (manager), Lyos (beller) en Nathan (andere
     organisatie: ziet niets).
  2. Tabellen: belvloer_aanwezig (1 rij per persoon: project, stand belt|online|
     pauze, gezien_at; hartslag elke 60 s zolang het tabblad in beeld is, na
     150 s zonder teken = weg), belvloer_berichten (soort chat | tip | afspraak |
     deal | doel | blok | blok_klaar | hulp; alleen chat/tip mag een gebruiker
     zelf invoegen, en alleen de kolom soort is aan te passen), belvloer_reacties
     ("Top"), belvloer_blokken (belblok met klok). Geen FK naar profiles/
     campaigns (lock, zie v150); opruimen via pg_cron reachconnect-belvloer-
     opruimen (03:17: berichten 30 dagen, tips 180 dagen). Alle vier in realtime.
  3. RPC's: mijn_belvloer_projecten, belvloer_stand (project, beheer, leden,
     teamteller van vandaag, lopend belblok; meldt een afgelopen belblok 1 keer
     in de feed), belvloer_instellen (focus/doel/belkamer, beheer),
     belvloer_blok_start/_stop (beheer), belvloer_hulp (melding type
     belvloer_hulp aan de managers van het project, anders admins; 5 per 10 min;
     het hulpbericht ziet alleen de vrager en beheer). Trigger
     tr_call_logs_belvloer zet bij afspraak_gemaakt / deal / bruto_deal een
     bericht in de feed en 1 keer per dag "teamdoel gehaald"; een fout daar
     houdt een afboeking nooit tegen.
  4. Frontend: src/lib/belvloer.js, src/hooks/useBelvloer.js (useBelvloer,
     useBelvloerProjecten, useBelvloerHartslag, usePauze),
     src/components/belvloer/Belvloer.jsx (het blok; BelvloerInhoud krijgt de
     data als prop zodat strook en popup 1 verbinding delen), BelvloerStrook.jsx
     (bovenin wi-midden van het belscherm, sticky, met popup rechtsonder en de
     knop Hulp), BelvloerKaart.jsx (Vandaag), src/pages/Belvloer.jsx
     (/belvloer/:campaignId?, met ?venster=1 een los venster van 380 breed).
     Opmaak: src/styles/belvloer.css, alleen .bv-*; het blok past zich aan zijn
     EIGEN breedte aan (container query, breed vanaf 640 px).
  5. BEWUST NIET: cijfers of een ranglijst per persoon (onderzoek 15-12:
     ranglijsten kunnen de prestatie verlagen), en de naam van de lead in de
     feed. De teller is altijd van het team.
  REGEL: een nieuw onderdeel op de belvloer gebruikt mijn_belvloer_ids() voor
  toegang en toont nooit cijfers per persoon.
  v186b: berichten van het team staan per project UIT (campaigns.belvloer_chat,
  standaard false; besluit Noah: praten gaat in Discord). De insert-policy van
  belvloer_berichten weigert chat/tip als de vlag uit staat, dus uit is echt uit.
  Het blok verbergt dan het invoerveld en de tips en toont alleen automatische
  regels; de belkamer-knop wordt de hoofdknop. Vinkje in ProjectSettingsModal.
  v186c: Noah koos daarna toch voor berichten AAN: belvloer_chat staat nu
  standaard op true (vinkje per project blijft, uit = alleen automatische regels).
  De OUDE TEAMCHAT is uit de app gehaald: App.jsx laadt components/Chat.jsx niet
  meer. Het bestand, de tabellen messages / chat_channels en de cron
  reachconnect-chat-cleanup bestaan nog (niets gewist). Gevolg: een project
  zonder belvloer heeft geen chat meer. Regel "chatknop verborgen in belmodus"
  (v103) is daarmee vervallen.
  Nog niet: bericht "nieuwe collega gestart", live meeluisteren (kan pas met
  VoIP). Migratie: supabase/migrations/migration_v186_belvloer.sql.

- **ALLEEN VRIJE ACCOUNTMANAGERS IN DE KEUZELIJST (v187, 2026-12-16, geen
  migratie):** wens Noah: de accountmanager moet gekozen worden, maar op een
  gekozen tijd staan alleen de accountmanagers in de lijst die dan vrij zijn.
  Helper bezetteAccountmanagers({ amIds, start, type, excludeLeadId }) in
  src/lib/appointments.js: zelfde regels als findAppointmentConflict
  (agenda_blocks + andere afspraken, elke afspraak met zijn eigen duur), maar
  in 2 queries voor de hele lijst; geeft een Set met wie bezet is.
  1. Agenda (AfspraakInplannenModal): de lijst toont alleen wie vrij is op
     datum + tijd + soort, met de regel "n van m vrij op dit moment". Wordt de
     gekozen accountmanager bezet door een andere tijd, dan vervalt de keuze.
     defaultAmId wordt door Agenda.jsx niet meer meegegeven (besluit Noah:
     accountmanager kies je zelf).
  2. Belscherm (WorkInterface, afboek-popup Afspraak): zonder gekozen moment
     staat iedereen in de lijst (eerst accountmanager, dan zijn vrije tijden,
     v171). Met een moment alleen wie dan vrij is; wie al gekozen was blijft
     staan (de bestaande rode conflictmelding waarschuwt). Link "Ander moment
     kiezen" wist het moment zodat iedereen weer in de lijst staat.
  3. Lukt het ophalen niet, dan staat iedereen in de lijst: de conflictcheck
     bij opslaan/afronden blijft de bewaking.
  Niet op het bord (LeadBoard confirmDatePrompt): daar kies je geen
  accountmanager, de afspraak gaat naar lead.assigned_to of naar jezelf.
  REGEL: een nieuwe plek waar je een accountmanager kiest bij een moment =
  bezetteAccountmanagers() gebruiken.
  Bij de controle van v183-v186 (16-12) open gebleven, nog te doen:
  de functie mijn_cijfers staat niet als SQL in de repo (v185-bestand is alleen
  uitleg); afspraak_verwijderen controleert niet op klant_id, niet of
  p_persoon bij het project hoort en bij admin niet op organisatie; het
  bolletje "nieuw" op de belvloer-knop telt bij openen alle geladen berichten.

- **BELVLOER: HULPVRAGEN MET TIJDEN, BERICHTEN 24 UUR, PAUZEKLOK (v188,
  2026-12-16, migratie toegepast):**
  1. `public.belvloer_hulpvragen` (campaign_id, profile_id = vrager, lead_id,
     tekst, bericht_id, status open | ingetrokken | opgelost | verlopen,
     gemeld_aan, gevraagd_at, afgehandeld_at, afgehandeld_door). Bedoeld om later
     te zien hoe snel hulp komt en van wie; er is nog GEEN overzichtspagina.
     RLS: lezen de vrager zelf of beheer (mijn_belvloer_beheer_ids), schrijven
     alleen via RPC. `belvloer_hulp` maakt nu ook zo'n rij (max 1 open per
     persoon per project). `belvloer_hulp_afhandelen(p_id, p_actie)`:
     'intrekken' alleen de vrager, 'opgelost' alleen admin/manager van het
     project en niet de vrager zelf (anders zegt de tijd niets). Opgelost =
     melding type belvloer_hulp_opgelost aan de vrager. De hulpregel in de feed
     wordt bij afhandelen weggehaald. Blijft 2 jaar staan.
  2. Scherm: blok met open hulpvragen bovenaan de belvloer (Hulpvragen in
     Belvloer.jsx, met "wacht n min"), knop Intrekken / Opgelost. In het
     belscherm wordt de knop Hulp "Hulp gevraagd · intrekken"; beheer ziet een
     chip "n hulp" op de Belvloer-knop. Hulp staat niet meer in de feed.
  3. Berichten blijven 24 uur staan, tips 180 dagen. belvloer_opruimen draait nu
     elk uur (:17) en laat open hulpvragen na 24 uur verlopen. useBelvloer
     filtert zelf ook op 24 uur (BERICHT_MAX_MS).
  4. FIX verwijderen: Supabase stuurt een DELETE niet door op een kanaal met een
     kolomfilter. useBelvloer haalt het bericht nu zelf van het scherm en
     luistert apart (zonder filter) naar DELETE. REGEL: reken bij realtime met
     een filter nooit op het DELETE-seintje.
  5. Teller: drie vakken (afspraken groot met "/ doel", belletjes, deals) en de
     regel "nog n tot het teamdoel". Blijft van het team, niet per persoon.
  6. Pauze is een klok die oploopt (geen vooraf gekozen tijd); localStorage
     'reachconnect-belvloer-pauze' bewaart de START, max 3 uur (PAUZE_MAX_MS).
  7. Wie niet online is tonen we niet, ook niet als aantal (besluit Noah).
  Migratie: supabase/migrations/migration_v188_belvloer_hulpvragen.sql.

- **MELDINGEN BIJ NIEUWS EN 5 MIN VOOR EEN TERUGBELAFSPRAAK (v189, 2026-12-16,
  migratie toegepast):** het belletje (NotificationBell + useNotifications)
  toont elke rij uit public.notifications en geeft live een pop-up. Een nieuwe
  soort melding = alleen een rij schrijven vanuit de database.
  1. Nieuws: trigger tr_news_items_melden (BEFORE insert / update van
     is_published, functie nieuws_melden) stuurt bij het publiceren 1 keer een
     melding (type nieuws) aan iedereen die actief is in de organisatie van de
     schrijver, behalve planning/extern/aanbrenger en de schrijver zelf.
     news_items.gemeld_at bewaakt "1 keer"; uit en weer aan zetten meldt niet
     opnieuw. Een externe organisatie (NL Motion) ziet het nieuwsblok nog wel,
     maar krijgt geen melding.
  2. Terugbellen: pg_cron reachconnect-terugbel-herinneren draait elke minuut
     terugbel_herinneren(): status terugbelafspraak met eigenaar (assigned_to,
     actief), geen klant, moment binnen 5,5 minuut -> melding type
     terugbel_herinnering ("Terugbellen om 14:30: <naam>"). 1 keer per lead +
     moment via public.terugbel_herinneringen (geen policies, alleen de functie;
     7 dagen bewaard). Verzetten = nieuwe melding. Een vrije terugbelafspraak
     (van niemand) geeft geen melding. Er wordt NIET in leads geschreven.
  3. NotificationBell: DOEL (type -> pagina) maakt een melding aanklikbaar
     (nieuws -> Vandaag, terugbel_* -> /tba, belvloer_hulp -> /belvloer); LANG
     laat de pop-up langer staan (terugbellen 20 s).
     REGEL: nieuwe soort melding = rij in notifications + zo nodig een regel in
     DOEL. Het is GEEN pushmelding: iemand ziet hem alleen met de app open.
  Migratie: supabase/migrations/migration_v189_meldingen_nieuws_terugbellen.sql.

- **BELVLOER: LIKE MET DUIMPJE EN CONFETTI (v190, 2026-12-16, geen migratie):**
  de knop "Top" op de belvloer is nu een duimpje met het aantal likes
  (LikeKnop in Belvloer.jsx, zelfde tabel belvloer_reacties). Zet je hem aan,
  dan springt de duim op en vliegen er 10 stipjes weg (.bv-stipje, alleen
  transform/opacity, 0,7 s). Alleen wie klikt ziet de animatie; uit bij
  prefers-reduced-motion. .bv-feed heeft overflow-x hidden zodat de stipjes
  geen schuifbalk geven.
  Animatie v2: 16 felle stukjes (stipjes en reepjes), een gele ring en een
  duim die opspringt en gevuld blijft als je like aan staat.
  Teller (migratie toegepast): het grote cijfer is "afspraken deze week"
  (maandag tot nu) uit het nieuwe veld teller.afspraken_week van belvloer_stand;
  belletjes en deals blijven van vandaag en dat staat erbij. Het teamdoel per
  dag blijft op vandaag rekenen ("vandaag 2 van 8 afspraken" + balk). Ook de
  strook in het belscherm en de kaart op Vandaag tonen de week.
  Migratie: supabase/migrations/migration_v190_belvloer_afspraken_week.sql.

- **BELVLOER-FEED: BELLETJES (v191, 2026-12-16, migratie toegepast):** besluit
  Noah, bewust een uitzondering op "geen cijfers per persoon" (v186): de feed
  toont per beller bij elke 10 belletjes van vandaag "Lyos +10 belletjes · 30
  vandaag" (soort belletjes, grijs) en voor het team bij elke 50 "Team: 150
  belletjes vandaag" (soort team_belletjes). Trigger belvloer_bij_afboeking op
  call_logs; belletje = geen source en niet 'teruggezet'. De hele tekst (met
  voornaam) staat in belvloer_berichten.tekst. Niet dubbel na ongedaan maken.
  Verder v190, alleen frontend: beheer kan elke automatische regel weghalen
  (prullenbak) en de focusregel staat vast boven de feed.
  Migratie: supabase/migrations/migration_v191_belvloer_belletjes.sql.
  v192 (zelfde dag, toegepast): afspraak en deal zijn in de feed een kaartje
  (.bv-kaart, deal = oranje): initialen, "Afspraak voor Lyos" en "Nummer 4 van
  het team deze week". Het nummer zet de trigger in belvloer_berichten.tekst.

- **EEN KNOP BEHEER IN HET ADMIN-MENU (v193, 2026-12-16, geen migratie):** de
  tabbladen van /admin (Projecten & Leads, Team, Klanten, Personeel, Uitbetaling/
  tarieven, Nieuws, Compliance, Dashboard) stonden ook los in het linkermenu
  (v168). Dat was dubbel. Nu staat er in Header.jsx 1 item "Beheer" (/admin) in
  de groep Werk; de tabbalk op de pagina doet de rest. Mensen = Sollicitanten,
  Verklaringen, Uitbetaling; Leads en cijfers = Lead beheer, Rapportage,
  Belgeschiedenis. Links met ?tab= werken nog wel (meldingen, oude bladwijzers).
  REGEL: een tabblad van /admin krijgt geen eigen menu-item.

- **SCHUIFBALKEN OP WINDOWS ZOALS OP DE MAC (v194, 2026-12-16, geen migratie):**
  melding Noah: bij Omar (Windows, Edge) stonden er brede witte schuifbalken met
  pijltjes, in het belscherm zelfs 2 naast elkaar. src/lib/schuifbalk.js meet
  bij het starten (main.jsx) of het apparaat vaste, brede schuifbalken heeft en
  zet dan <html data-schuif="eigen">. src/styles/scrollbars.css maakt ze dan
  dun (6 px), rond, zonder pijltjes en doorzichtig; donkerder als de muis boven
  het vak staat. Op een Mac met zwevende balken en op een telefoon meet hij 0
  en verandert er niets. Chrome/Edge/Safari via ::-webkit-scrollbar; daar zet
  het bestand scrollbar-width/-color terug naar auto, want anders tekent de
  browser zijn eigen balk met pijltjes. Firefox krijgt scrollbar-width: thin.
  Ook: html:has(.wi-shell) { overflow: hidden }, zodat de pagina onder het
  belscherm niet meer mee scrolt (dat was de tweede balk).
  REGEL: geef een element geen eigen scrollbar-width of scrollbar-color meer;
  een balk verbergen mag wel (scrollbar-width: none + ::-webkit-scrollbar
  display: none).

- **BELSCHERM OP EEN LAAG SCHERM (v195, 2026-12-18, geen migratie):** melding
  Noah: Omar (Windows, 1920x1080 op 150% = ongeveer 1270 x 600 in de browser)
  kon in het belscherm van alles schuiven en de knop Notitie niet raken.
  Oorzaak: kop + belvloerstrook + KvK-regel + 2 scriptregels + afboekbalk (2
  rijen) namen de hele hoogte. `.wi-main-v2` mocht krimpen tot 0 (flex 1 1
  auto, min-height 0), dus het vak met notities en de knop waren weg.
  1. `.wi-main-v2` heeft op de computer een bodem (min-height 200 px, 150 px
     op een laag scherm). Past het niet, dan scrolt `.wi-midden` als 1 geheel.
  2. Compacte stand bij `(min-width: 1024px) and (max-height: 760px)`: kleinere
     kop (plaats naast de naam), dunnere balken, afboekknoppen 36 px en op 1 rij.
     Een hoog scherm (Mac) verandert niet. Blok v195 onderaan design-v2.css.
  3. In die stand staat er een knop Notitie in de kop (BelHero, class
     `bh-notitie`), altijd in beeld. Hij stuurt het event
     `reachconnect:notitie`; LeadPaneel luistert en opent het notitievenster.
  4. De scriptregel in WorkInterface heeft nu class `wi-scriptrij`.
  Getest in een losse testopstelling met de echte BelHero, LeadPaneel en CSS op
  1272 x 596, 1366 x 625, 1536 x 730 en 1440 x 790. NIET getest op de laptop
  van Omar zelf.
  REGEL: test een wijziging aan het belscherm ook op 1272 x 596. Een blok in
  `.wi-midden` mag nooit tot 0 kunnen krimpen.

- **ONDERWERP BIJ OPT-IN MAIL (v192, 2026-12-18, migratie toegepast):** de popup
  MailOptInModal heeft een veld "Onderwerp / interesse (optioneel)" (max 300
  tekens). RPC `lead_opt_in_mail` kreeg een 4e parameter `p_onderwerp` (de oude
  versie met 3 parameters is gedropt). Het onderwerp komt in `leads.mail_onderwerp`
  van de kopie in de Maillijst en als regel "Onderwerp / interesse: ..." in de
  notitie van de kopie. Tweede opt-in op dezelfde lead werkt het onderwerp bij,
  een leeg veld laat het oude staan. Migratie: migration_v192_optin_onderwerp.sql.
  Zelfde dag: 325 tandarts-leads uit "NEW Leads" (PROSELL) verplaatst naar de
  nieuwe lijst "Tandartsen" (eenmalig, geen code).
