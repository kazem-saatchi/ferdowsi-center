# Board of Directors election (انتخابات هیئت مدیره)

Online election for the owners of Ferdowsi center. Each owner gets a personal link, opens it on their phone, and votes for the board (and the inspector, بازرس, if the same election fills that post).

The tickets are in [tickets.md](tickets.md). UI mockups go in [mockups/](mockups/).

---

## Decisions made

| Topic | Decision |
|---|---|
| Hosting | Vercel. Client IP comes from `x-forwarded-for` / `x-real-ip`; country and city from `x-vercel-ip-country` / `x-vercel-ip-city`. There is no nginx in front. |
| Who votes | Owners of active `STORE` and `OFFICE` units only. `PARKING`, `BOARD`, `STORAGE` and `KIOSK` (مشاعات) give no vote. Renters do not vote. |
| One link per owner | Units are grouped by `ownerId`. An owner with three shops gets one link, and their weight covers all three. |
| Voter roll | Frozen when the election opens. A unit sold mid-election keeps the vote with the owner on the roll. |
| Ballot secrecy | **Secret.** The app records *that* someone voted (time, device, IP) and, separately, *what* was chosen. Nothing links the two. |
| Vote weight | **One vote per unit** by default (an owner with 3 shops has weight 3). The admin can switch an election to **area** (متراژ, weight = total m² of the owner's units). The switch is only possible while the election is a draft; it locks when the election opens. |
| Weight and secrecy | Ballots carry **no weight**, in either mode: a weight such as 7 units or 37.4 m² would identify its voter. Weighted totals are added to a separate tally in the same transaction as the vote. Ballots still hold the choices, so the results can be checked against them. |
| Receipt codes | After voting, each voter gets a receipt code. After publishing, owners can look a code up and see **only whether it was counted** («شمارش شد», or «باطل شده» if annulled), **never the choices**. A code that showed the choices would be proof of how someone voted, which a vote-buyer or someone pressuring a voter could demand. This way a voter can confirm their vote was counted, but can't prove what it said. |
| Checking a voter | Admins can open any voter's record: the phone the link was sent to, who copied or sent it and when, and every time it was opened, with the time, IP, city, browser, operating system and (on Android) phone model. It also shows other voters who used the same IP or device. Every view is logged. |
| Annulling a vote (ابطال رأی) | An **inspector** can annul a vote they find to be cheating (admins can only refer a voter to them). Nothing is deleted: the vote is marked annulled with a reason, its weight comes off the totals, and it can be restored. The inspector chooses whether the owner may vote again with a new link (for when someone else used their link) or not (for when the owner cheated). A revote can itself be annulled. **Annulling, restoring and referring are possible only while voting is open**: after the close, admins see the totals per candidate, so an annul or restore then would let them compare the totals before and after and learn that one vote. |
| How annulling keeps the ballot secret | When a vote is cast, the link "this voter → this ballot" is saved **sealed**: encrypted once for each inspector, with that inspector's public key. Each inspector creates their own key pair in their own browser, and the private half stays with them as a file; the server and the admins never have it. So no admin, and no one with database access, can see how anyone voted. The one exception is the annulled vote itself: once annulled, its link is no longer secret. |
| Inspectors (بازرس) | **One or more people are named as inspectors of each election.** Each logs in with their own account (a `USER` is fine) and gets an inspector page in the owner portal. Only an inspector can open identity evidence, annul a vote or restore one, using their own key file; every such action names that inspector. An admin can see the voter record and refer a voter to the inspectors, but cannot open evidence or annul. An inspector cannot be a candidate in the same election. If an inspector loses their key file, the others can still act; if all are lost, no vote can be annulled, but voting and counting still work. |
| Proxy votes (وکالت) | **Office only.** The representative comes to the office with their own ID and the power-of-attorney document. Staff check both, type in the power of attorney's details (number, date, notary office), file the paper copy in the office, and the representative votes on the office device. The owner's link is never given to a representative: the online page is for the owner only, which keeps its declaration («شخصاً رأی می‌دهم») true. |
| Election admin pages | **ADMIN only** until results are published. MANAGER (the sitting board, probably standing again) sees nothing of the election in the admin panel until then: no participation, link history, referrals or log. After publishing, MANAGER can read them like the rest of the panel. |
| Company owners | **Not supported.** Every unit has exactly one owner, a person. There is no company case anywhere in the flow. |
| Candidates | An owner stands themself, or puts forward a representative (نماینده) with a mandate letter. The letter's details are typed in and the paper kept in the office. One candidate per owner per race. |
| File uploads | **None for now.** No storage bucket is set up. Documents (power of attorney, mandate letters) are recorded as typed details, and the paper copy is filed in the office. Candidates have no photo; cards show their initials. The fields for files stay in the schema (nullable), so uploads can be added later without a migration. |
| Sending links | No SMS from the app for now. Admins send links by hand: WhatsApp (`wa.me` prefilled message), copy-paste into any messenger, or an Excel file uploaded to the sms.ir panel as a per-recipient (نظیر به نظیر) send. |
| Second factor | None. No phone codes (no SMS API), and the national ID can't be checked either: many owners have a phone number stored in place of their national ID. **The link is the only credential.** The identity step below collects evidence for later; it does not block anyone. |
| Identity step | Before the ballot, the voter enters: (1) their **national ID** (کد ملی), any digits, Persian or Latin, with only a gentle hint if it isn't 10 digits; (2) their **date of birth**; (3) a ticked **declaration**: "اینجانب مالک واحد(های) … هستم و شخصاً رأی می‌دهم". Nothing is compared at that moment, and there are no failed attempts or locks. The evidence belongs to the browser session that entered it: another session on the same link must fill in the identity step itself before it gets a ballot. |
| Identity evidence | The national ID and date of birth as entered, and the declaration time, are saved **sealed to the inspectors' keys**, like the ballot link. Admins cannot read them. If an inspector suspects a vote, they open the evidence and compare it with the owner's ID card. An admin who took someone's link may know or guess the national ID, but usually not the date of birth. |
| Changing a vote | Not allowed. One link, one ballot. |
| Results | Hidden from everyone, admins included, until the election closes. |

## Still to decide

| Topic | Options | Default if nobody decides |
|---|---|---|
| Representatives | Can one representative stand for several owners? Can an owner and their representative both stand? | One owner → one candidate; a representative may represent only one owner. |
| Ties for the last seat | Re-vote · lot (قرعه) · older ownership wins | Flag the tie on the results page; the meeting decides and records it in the minutes. |
| Quorum | Per bylaws | 50% of total weight. Results show turnout against it but do not block publishing. |
| Annulling after results are published | Allowed with a new published version · not allowed | Not allowed: annulling is possible while voting and after closing, until results are published. |
| Who may open/close | Any ADMIN · a named supervisor who is not a candidate | Any ADMIN (MANAGER is read-only in this app); a warning if that person is a candidate. |

## How it fits the codebase

- **Logic in `server/elections/`**, following the backend split: plain modules with no `"use server"` and no session handling. The actions in `app/api/actions/election/` are thin wrappers. See "Code layout" at the top of [tickets.md](tickets.md).
- **Admin actions** use `adminWriteAction` (ADMIN only) and `adminReadAction`. Admin pages live under `app/(routes)/admin/(election)/`.
- **Two new kinds of caller** that the existing wrappers don't cover: the voter (no login, signed voting cookie) and the inspector (logged in, any role, must be an inspector of that election). Each gets its own wrapper, and `__tests__/auth/actionPermissions.test.ts` learns to accept them.
- The public voting page is `app/(routes)/(public)/v/[token]/` and needs no login.
- No file uploads yet (no bucket). Once one is set up, candidate photos and document scans can use `server/buckets/uploads.ts`.
- Excel export through `exceljs`, the minutes PDF through `jspdf` + `jspdf-autotable` and the Persian font already in `font/`.
- Person names are denormalized onto the new rows, as elsewhere (free-tier DB budget).
- New tables are in the `public` schema on Supabase, so each migration must `ENABLE ROW LEVEL SECURITY` on them (the app never uses the Data API).

## Known limits

- **The database operator.** Ballot secrecy holds against everyone using the app: admins, the board, inspectors who haven't annulled. It does not fully hold against someone with direct access to the database *while voting is open*, because Postgres stores ballots roughly in the order they were cast. Ballots are shuffled when the election closes (ELEC-09), which protects later dumps and backups. Supabase's own point-in-time backups from during the vote are outside our control.
- **Vercel request logs** record the `/v/<token>` path of every link opened. Anyone who can read the project's logs on Vercel could use a link that hasn't voted yet. A link stops working once its vote is cast or it is replaced.
- **The link is the only credential.** Anyone holding an owner's link can vote as them. The identity evidence and the logs make that visible afterwards; they don't prevent it.

## Security model in one paragraph

Whoever holds an owner's link can vote as that owner. The admin who sends the links can see all of them, so the design relies on making misuse **visible** rather than impossible:
- every copy or export of a link is logged;
- the owner sees "you voted on … from …" if they open their link after someone else used it;
- after closing, owners can see the participation list (who voted, never what);
- admins get a report of suspicious patterns, such as many votes from one device or votes right after a link was copied;
- each vote carries sealed identity evidence (national ID and date of birth as entered, declaration) that an inspector can compare with the owner's ID card;
- a vote found to be cheating can be annulled by an inspector, with their own account and key. Every annulment is logged with the inspector's name and reason, and goes into the minutes (صورتجلسه).
