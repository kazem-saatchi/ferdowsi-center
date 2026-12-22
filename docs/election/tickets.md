# Election tickets

Decisions and open questions are in [README.md](README.md). Each ticket is sized to be one PR. Order: ELEC-01 first; then 02–04; then 05–08; then 09–12.

| # | Ticket | Depends on |
|---|---|---|
| ELEC-01 | Schema and migration | — |
| ELEC-02 | Admin: elections and races | 01 |
| ELEC-03 | Admin: candidates | 02 |
| ELEC-04 | Voter roll preview and opening the election | 02 |
| ELEC-05 | Admin: send links (copy, WhatsApp, reissue) | 04 |
| ELEC-06 | sms.ir Excel export | 05 |
| ELEC-07 | Public voting page | 04 |
| ELEC-08 | Proxy and in-person votes | 07 |
| ELEC-09 | Close and count | 07 |
| ELEC-10 | Publish results to owners | 09 |
| ELEC-11 | Minutes and participation Excel | 09 |
| ELEC-12 | Audit log and suspicious-activity report | 07 |
| ELEC-13 | Tests | each ticket adds its own |
| ELEC-14 | Voter record, inspector page, verification and annulment | 07, 12 |

---

## Code layout (applies to every ticket)

Same split as the rest of the backend: the logic lives in plain modules under `server/elections/`, and the actions only check who is calling.

```
server/elections/
  elections.ts    create, edit, cancel; races; status changes (open, close, publish)
  candidates.ts   candidates, representatives, withdraw
  inspectors.ts   add or remove inspectors, save a public key, isInspector()
  roll.ts         voter-roll preview and the snapshot made at opening
  tokens.ts       newToken, hashToken, encryptToken, decryptToken
  links.ts        copy, WhatsApp, reissue, SMS export rows, message template
  seal.ts         sealForInspectors (server half of the crypto)
  voting.ts       identity step, cast transaction, tally increments
  results.ts      count, cross-checks, turnout
  annul.ts        annul and restore (ballotCheck, tally decrement)
  audit.ts        access log writes, suspicious-activity report, voter record
  device.ts       read IP, Vercel geo and client hints from request headers
lib/election/
  sealOpen.ts     openSealed and key generation with WebCrypto; runs in the inspector's browser only
schema/electionSchema.ts   zod schemas, parsed with parseOrThrow from server/validation.ts
app/api/actions/election/  thin "use server" wrappers, one per action
```

**Who calls what.** Every action file is one of four kinds:

| Caller | Wrapper | Checks |
|---|---|---|
| Admin, changing data | `adminWriteAction` (existing) | session, role ADMIN |
| Admin, reading | `adminReadAction` (existing), **plus** a role check for ADMIN only while the election isn't published (see README: MANAGER is the board) | session, role |
| Inspector | **new** `inspectorAction(electionId, fn)` in `utils/handleServerAction.ts` | session (any role) and an `ElectionInspector` row for that person and election |
| Owner reading the portal page (ELEC-10) | `handleServerAction` with no `allow`, like the other `user/` actions; read-only | session |
| Voter (no login) | **new** `voterAction(fn)` | the signed voting cookie (voter id + token version), the token not replaced, the election accepting votes |

- `voterAction` hands `fn` a voter, never a `Person`. The voter comes from the cookie, never from an argument.
- `__tests__/auth/actionPermissions.test.ts` must keep passing. Teach it the two new wrappers: a write is guarded if it goes through `adminWriteAction`, `inspectorAction` or `voterAction`. The session check accepts the same three. Add a test that an `election/` action file using none of them fails.
- No action takes the inspector or the voter as a parameter (the "no action takes the user as an argument" rule applies to them too).
- **Ballot order:** every query that lists `Ballot` rows orders them by `receiptCode`, never by id or insertion order (insertion order matches the voting order). Never return ballots with anything time-related.
- Election admin reads are **ADMIN only** until publishing, so they use `adminWriteAction`'s role list (`WRITE_ROLES`), not `adminReadAction`. A small `electionAdminReadAction` wrapper keeps that readable.
- New code, not a move, so there is no "move commit first" step. Each ticket is still its own commit with its tests in `__tests__/election/`.
- Reuse rather than copy:
  - the default-password check for inspectors goes next to the password logic in `server/persons/password.ts` (`isDefaultPassword(person)`);
  - phone normalisation for `wa.me` goes in a shared helper, if one doesn't already exist in `server/persons`.

---

## ELEC-01: Schema and migration

**Goal:** the tables every other ticket builds on.

```prisma
model Election {
  id            String         @id @default(uuid())
  title         String
  description   String?
  status        ElectionStatus @default(DRAFT)
  weighting     VoteWeighting  @default(PER_UNIT)
  opensAt       DateTime
  closesAt      DateTime
  quorumPercent Int            @default(50)
  messageTemplate String?      // SMS/WhatsApp text with {name} {plaques} {link} {closesAt}
  createdBy     String
  createdAt     DateTime       @default(now())
  openedAt      DateTime?
  openedBy      String?
  closedAt      DateTime?
  closedBy      String?
  publishedAt   DateTime?

  races      ElectionRace[]
  voters     ElectionVoter[]
  ballots    Ballot[]
  inspectors ElectionInspector[]
}

// بازرس: one or more per election, each with their own account and key pair
model ElectionInspector {
  id         String    @id @default(uuid())
  electionId String
  personId   String
  personName String
  publicKey  String?   // JWK, set by the inspector in their own browser; the private half never reaches the server
  keySetAt   DateTime?
  addedBy    String
  election   Election  @relation(fields: [electionId], references: [id])
  @@unique([electionId, personId])
}
enum ElectionStatus { DRAFT OPEN CLOSED PUBLISHED CANCELLED }
enum VoteWeighting  { PER_UNIT BY_AREA }

model ElectionRace {
  id         String @id @default(uuid())
  electionId String
  title      String   // هیئت مدیره، بازرس
  seats      Int
  alternates Int      @default(0)   // علی‌البدل
  maxChoices Int
  sortOrder  Int      @default(0)
  election   Election @relation(fields: [electionId], references: [id])
  candidates ElectionCandidate[]
  @@index([electionId])
}

model ElectionCandidate {
  id               String  @id @default(uuid())
  raceId           String
  ownerId          String   // the owner putting the candidate forward
  ownerName        String
  personId         String   // the candidate: the owner, or their representative
  personName       String
  isRepresentative Boolean @default(false)
  plaques          Int[]
  mandateInfo      String?  // نمایندگی letter details, typed in (number, date, who signed); paper kept in the office
  mandateKey       String?  // later: scan in the bucket, once one is set up
  photoKey         String?  // later: photo in the bucket; until then cards show initials
  bio              String?
  statement        String?
  withdrawn        Boolean @default(false)
  withdrawnAt      DateTime?
  sortOrder        Int     @default(0)
  race             ElectionRace @relation(fields: [raceId], references: [id])
  choices          BallotChoice[]
  @@unique([raceId, ownerId])
  @@index([raceId])
}

model ElectionVoter {
  id            String   @id @default(uuid())
  electionId    String
  personId      String
  personName    String
  phone         String
  plaques       Int[]
  unitCount     Int
  area          Float
  weight        Float        // unitCount or area, by Election.weighting, fixed at opening
  evidence      Json?        // {inspectorId: sealed {nationalId, birthDate, declaredAt}}: what the voter entered, one copy per inspector key
  evidenceAt    DateTime?
  referredAt    DateTime?    // an admin referred this voter to the inspectors
  referredBy    String?
  referNote     String?
  tokenHash     String   @unique  // SHA-256 of the token, used for lookup
  tokenCipher   String       // AES-256-GCM of the token, so admins can copy the link again
  tokenVersion  Int      @default(1)
  firstSentAt   DateTime?
  lastSentAt    DateTime?
  sendCount     Int      @default(0)
  firstOpenedAt DateTime?
  votedAt       DateTime?
  channel       VoteChannel?
  proxyPersonId String?
  proxyName     String?
  proxyDocInfo  String?      // وکالت‌نامه details, typed in: number, date, notary office (دفترخانه)
  proxyDocKey   String?      // later: scan in the bucket, once one is set up
  castIp        String?
  castUa        String?
  castCountry   String?
  castCity      String?
  castDevice    String?      // parsed: browser, OS, Android model (from Sec-CH-UA-Model)
  sealedBallot  Json?        // {inspectorId: sealed {ballotId, nonce}}, one copy per inspector key
  ballotCheck   String?      // SHA-256(voterId|ballotId|nonce): proves a decrypted ballot id is this voter's
  annulledAt    DateTime?
  annulledBy    String?      // ElectionInspector.id
  annulReason   String?
  revoteAllowed Boolean  @default(false)
  election      Election @relation(fields: [electionId], references: [id])
  @@unique([electionId, personId])
  @@index([electionId])
}
enum VoteChannel { ONLINE IN_PERSON PROXY }

model ElectionAccessLog {
  id         String   @id @default(uuid())
  electionId String
  voterId    String?
  event      String   // LINK_OPENED IDENTITY_SUBMITTED BALLOT_CAST LINK_COPIED LINK_WHATSAPP LINK_REISSUED LINKS_EXPORTED VOTER_REFERRED INSPECTOR_ADDED INSPECTOR_KEY_SET EVIDENCE_OPENED EVIDENCE_REVIEWED VOTE_ANNULLED VOTE_RESTORED ELECTION_OPENED ELECTION_CLOSED RESULTS_PUBLISHED …
  actorId    String?  // admin or inspector who did it; null for the voter
  ip         String?
  userAgent  String?
  country    String?
  city       String?
  meta       Json?    // accept-language, timezone, screen size
  at         DateTime @default(now())
  @@index([electionId, at])
  @@index([voterId])
}

// Secret ballot: no voter id, no timestamp, and no weight.
// A weight (7 units, 37.4 m²) is close to unique and would point to the voter,
// so weighted totals live in ElectionTally instead.
model Ballot {
  id          String   @id @default(uuid())
  electionId  String
  receiptCode String   @unique   // 8 chars, shown to the voter
  blank       Boolean  @default(false)
  annulled    Boolean  @default(false)  // no date or reason here: those live on the voter row
  election    Election @relation(fields: [electionId], references: [id])
  choices     BallotChoice[]
  @@index([electionId])
}

model BallotChoice {
  ballotId    String
  candidateId String
  ballot      Ballot            @relation(fields: [ballotId], references: [id])
  candidate   ElectionCandidate @relation(fields: [candidateId], references: [id])
  @@id([ballotId, candidateId])
}

// Weighted running totals, updated in the same transaction as each ballot.
// key = candidate id, or "BLANK" for a voter who chose nobody in this race.
model ElectionTally {
  raceId  String
  key     String
  weight  Float  @default(0)
  ballots Int    @default(0)
  @@id([raceId, key])
}
```

**Done when:**
- [ ] Migration created and applied; it ends with `ALTER TABLE … ENABLE ROW LEVEL SECURITY` for all nine tables.
- [ ] `ELECTION_TOKEN_KEY` (32 random bytes, base64) added to `.env.example` and to Vercel env vars.
- [ ] `server/elections/tokens.ts`: `newToken()` (16 random bytes, base64url, 22 chars), `hashToken()`, `encryptToken()`, `decryptToken()`.
- [ ] `server/elections/seal.ts`: `sealForInspectors(inspectors, payload)` on the server returns `{inspectorId: sealed}`, with one ECIES box per inspector public key (ECDH P-256 with a fresh ephemeral key, HKDF-SHA256, AES-256-GCM, Node `crypto`). The matching `openSealed(privateKeyJwk, sealed)` in `lib/election/sealOpen.ts` runs **in the inspector's browser** with WebCrypto. The server never imports a private key. It is used for both the ballot link and the identity evidence.
- [ ] `Ballot` has no `createdAt`, no voter reference and no weight. A comment explains why, so nobody "fixes" it later.
- [ ] `inspectorAction` and `voterAction` added to `utils/handleServerAction.ts`, and `actionPermissions.test.ts` updated to accept them (see "Code layout").

---

## ELEC-02: Admin: elections and races

**Goal:** create an election and the posts it fills.

- Pages: `admin/(election)/elections` (list) and `admin/(election)/elections/[id]` (detail with tabs: Settings · Races · Candidates · Inspectors · Voters · Send links · Results · Log).
- Inspectors tab (بازرسان):
  - Add one or more people by searching `Person` by name, national ID or phone. Logs `INSPECTOR_ADDED`.
  - Each row shows whether that inspector has set up their key ("کلید ساخته شده در …" or "هنوز کلید نساخته").
  - Refused for a person who is a candidate in this election, in any race, and for a person who represents a candidate's owner.
  - Refused while the person's password is still the import default (their phone number; check with `comparePassword(phoneOne, password)`). The message asks them to change their password first.
  - Inspectors can be added or removed only while the election is a `DRAFT`. After opening, every vote is sealed to the inspectors who existed at that moment.
- Sidebar entry "انتخابات" in `components/admin-side-panel`, shown to ADMIN only. MANAGER sees only published elections.
- Settings form: title, description, Jalali open and close date-time (`react-multi-date-picker`), quorum %, message template with a live preview.
- Vote weight switch: "هر واحد یک رأی" (default) or "بر اساس متراژ". The help text says what each means. The switch shows the effect on the current roll: total weight, the quorum figure, and the largest single owner's share.
- Changing the weight after opening is refused on the server: the weights are fixed into the voter roll when the election opens.
- Races: add, edit, delete, reorder; seats, alternates, max choices. Validation: `maxChoices ≥ 1`, `seats ≥ 1`.
- Everything is editable only while `DRAFT`. After opening, only the description and close time can change, and extending the close time is logged. Once `closesAt` has passed, the close time can no longer be extended: the election has to be closed.
- Cancel an election: any status before `PUBLISHED`; needs a reason; logged.

**Done when:**
- [ ] An admin can create an election with two races and see it in the list with its status.
- [ ] A user without `canWrite` cannot call any write action. A MANAGER cannot read the election admin pages until the results are published.
- [ ] Editing races of an `OPEN` election is refused on the server, not only hidden in the UI.

---

## ELEC-03: Admin: candidates

**Goal:** register candidates with their information.

- Add candidate: pick the owner (search by name, plaque or national ID among owners of active `STORE`/`OFFICE` units). Then choose "the owner stands" or "a representative stands".
- Representative: pick an existing `Person`, or add a new person inline (name, national ID, phone; role `USER`, no units). Type the mandate letter's details (required: date and who signed it; optional: number), and tick "اصل نامه در دفتر بایگانی شد".
- Bio (سوابق) and statement (برنامه‌ها). Plain text; line breaks kept; length limits.
- No photo for now: candidate cards show a circle with the candidate's initials. Photo upload comes later, with the bucket.
- Candidate card preview, exactly as voters will see it.
- Reorder candidates. Default order: alphabetical. The order is shown to voters as-is, so it must be neutral.
- Withdraw a candidate after opening: they stay on the ballot greyed out with "انصراف داده", cannot be chosen, and are dropped from the results. Logged.

**Done when:**
- [ ] Adding a second candidate for the same owner in the same race is refused.
- [ ] Adding a person who is an inspector of this election as a candidate (or as a representative) is refused.
- [ ] A representative candidate shows "نماینده‌ی مالک واحد X" on the card.
- [ ] Candidates are locked (except withdraw) once the election is `OPEN`.

---

## ELEC-04: Voter roll preview and opening the election

**Goal:** freeze who can vote and create their links.

- Voters tab, in `DRAFT`: a live preview of the roll. Active `STORE` + `OFFICE` units grouped by `ownerId`, with plaques, unit count, total area, weight (unit count or area, by the election's setting) and phone. Rows with a missing or invalid phone are highlighted.
- Totals: voters, units, total weight, the weight needed for quorum.
- **Inspector keys**, required before opening. Each inspector does this themself, logged in to their own account, on the inspector page (ELEC-14), never on an admin's device:
  - "ساخت کلید" generates an ECDH P-256 key pair in their browser with WebCrypto and uploads only the public key to `ElectionInspector.publicKey`.
  - The private key downloads as `کلید بازرس - <title> - <name>.json`, with a printable QR page. The page warns: "keep this file safe; without it you cannot open evidence or annul votes; anyone with it can see the evidence".
  - Making a new key replaces the old one, and is only possible while the election is a `DRAFT`. Logs `INSPECTOR_KEY_SET`.
  - The Voters tab shows each inspector's key status. Open is disabled until there is at least one inspector and every listed inspector has a key. To proceed without one, an admin removes them.
- "Open election" button, with a confirm dialog that shows the totals and the inspectors' names. In one transaction it:
  1. creates one `ElectionVoter` per owner (snapshot of name, phone, plaques, area, weight);
  2. generates a token per voter and stores its hash and its encrypted copy;
  3. sets `status = OPEN`, `openedAt`, `openedBy`;
  4. logs `ELECTION_OPENED`.
- Voting is accepted only when `status = OPEN` **and** `opensAt ≤ now < closesAt`. Opening early creates the links so they can be sent before voting starts.
- Refuse to open with no races, a race with fewer candidates than seats (warning only), or a close time in the past.
- The voter's national ID on file is **not** used for voting: many records hold a phone number in that field. It is shown on the voter record only, for the inspector to compare.

**Done when:**
- [ ] Opening twice is impossible (status check inside the transaction).
- [ ] Changing a shop's owner after opening does not change the roll.
- [ ] Owners of only parking, board, storage or kiosk units are not on the roll.

---

## ELEC-05: Admin: send links (copy, WhatsApp, reissue)

**Goal:** get each owner their personal link by hand.

- "Send links" tab: table of voters with name, plaques, phone, status chip and actions.
  - Status: Not sent · Sent (an admin clicked copy or WhatsApp) · Opened (the owner opened the link) · Voted · Annulled.
  - 📋 **Copy:** decrypts the token and copies the full message from the template to the clipboard. Logs `LINK_COPIED`, sets `lastSentAt`, increments `sendCount`.
  - 🟩 **WhatsApp:** opens `https://wa.me/98XXXXXXXXXX?text=<encoded message>` in a new tab. Phone normalised from `0912…` / `+98912…` / Persian digits to `98912…`. Logs `LINK_WHATSAPP`.
  - 🔁 **New link:** generates a new token, invalidating the old one, after a confirm dialog. Optional new phone number. Logs `LINK_REISSUED` with the reason. Not allowed once the voter has voted.
- Filters: not sent · sent but not opened · opened but not voted · voted. Search by name or plaque.
- Link format: `https://<domain>/v/<token>`.
- Never render the link in the table itself. It is only produced on a click, so every reveal is logged.

**Done when:**
- [ ] Clicking WhatsApp on a phone opens the WhatsApp app with the message filled in; on desktop it opens WhatsApp Web.
- [ ] After a reissue, the old link shows "این لینک باطل شده است".
- [ ] Every copy, WhatsApp click and reissue appears in the log with the admin's name.

---

## ELEC-06: sms.ir Excel export

**Goal:** send links in bulk through the sms.ir panel.

- "Export for SMS" on the Send links tab. Options: all voters, or only "not sent" / "not voted" (for reminders).
- Excel with the columns the sms.ir per-recipient upload expects (mobile, message). Check the sample file in the panel and match it exactly. Add name and plaques columns if the panel allows extra columns.
- Reminder template, separate from the first message, e.g. "یک روز تا پایان رأی‌گیری مانده است".
- The export uses the current tokens; it does not rotate them, so a WhatsApp link and an SMS link for the same owner are the same link.
- Logs `LINKS_EXPORTED` with the count and the filter. The file name includes the date and "محرمانه".
- Warn about SMS length: show the character count and the number of SMS parts for the longest message.

**Done when:**
- [ ] The file uploads into the sms.ir panel and sends one personal message per row (test with two numbers first).

---

## ELEC-07: Public voting page

**Goal:** an owner opens the link on a phone and votes.

Route `app/(routes)/(public)/v/[token]`. Mobile-first, RTL, no login, `noindex`, `Referrer-Policy: no-referrer`.

1. **Opening:** look up by `hashToken(token)`. Set the voting cookie with `signVoterCookie` and `voterCookieOptions` from `server/elections/voterCookie.ts` (httpOnly, **`SameSite=Lax`**, with a signed 30-minute expiry). It must not be `Strict`: the link is opened from WhatsApp or SMS, which is a cross-site navigation, and a Strict cookie isn't sent on the redirect that follows. Set it, then redirect to `/v`, so the token leaves the address bar. Log `LINK_OPENED` and set `firstOpenedAt`.
2. **States:**
   - unknown or replaced token → "این لینک معتبر نیست";
   - not yet open → countdown to `opensAt`, plus a read-only candidate list;
   - closed → "رأی‌گیری به پایان رسیده است";
   - cancelled;
   - already voted → "رأی شما در تاریخ … ساعت … ثبت شده است" with the device and city of that vote. If that wasn't you, contact the office.
   - annulled, no revote → "رأی شما توسط بازرس باطل شده است" and the reason;
   - annulled, revote allowed → the old link shows "این لینک باطل شده است", and the owner gets a new link (ELEC-14).
3. **Identity step:** greeting with name and plaques, then one form:
   - **National ID**, required. Persian or Latin digits, normalised to Latin before sealing. **Not checked** against the record (many records hold a phone number) and not checksum-enforced. If it isn't 10 digits, show a gentle hint ("کد ملی معمولاً ۱۰ رقم است") but still accept it.
   - **Date of birth**, required: Jalali day, month and year pickers. Not checked against anything, since the database doesn't hold it.
   - **Declaration** checkbox, required: "اینجانب مالک واحد(های) {plaques} هستم و شخصاً رأی می‌دهم. می‌دانم اطلاعات واردشده ممکن است توسط بازرس با کارت ملی بررسی شود."
   - A small note: "کد ملی و تاریخ تولد فقط برای بازرس قابل مشاهده است."

   On submit, the server stores `evidence = sealForInspectors(inspectors, {nationalId, birthDate, declaredAt})` and `evidenceAt`, and logs `IDENTITY_SUBMITTED`. Submitting again (for example after the 30-minute cookie runs out) overwrites the evidence; the log keeps a sealed copy of the earlier entry in `meta.sealedPrevious`, so the inspector can see if it changed. There are no failed attempts and no locks.
4. **Ballot:** one section per race: "حداکثر N نفر را انتخاب کنید". Candidate cards with initials (photo later), name, representative label, and a "بیشتر" toggle showing bio and statement. A counter of how many have been chosen. Voting blank is allowed, with an explicit "رأی سفید" option.
5. **Confirm:** a summary of the choices with "ویرایش" and "ثبت نهایی"; the warning "پس از ثبت قابل تغییر نیست".
6. **Cast:** a server action, in one transaction:
   - `updateMany(ElectionVoter where id and votedAt is null and evidenceAt is not null)` must return count 1, otherwise refuse;
   - set `votedAt`, `channel = ONLINE`, `castIp`, `castUa`, `castCountry`, `castCity`, `castDevice`;
   - insert the `Ballot` (no weight) and its `BallotChoice` rows;
   - make a 16-byte random `nonce` and store `sealedBallot = sealForInspectors(inspectors, {ballotId, nonce})` and `ballotCheck = SHA-256(voterId|ballotId|nonce)` on the voter row. The nonce exists only inside the sealed box, so nobody can guess the link by hashing every voter with every ballot;
   - for each race, add the voter's weight and 1 ballot to the `ElectionTally` row of each chosen candidate, or to the race's `BLANK` row if nobody was chosen (`upsert … increment`);
   - log `BALLOT_CAST` (with no ballot id).

   Check `opensAt ≤ now < closesAt` and the choice limits on the server.
7. **Receipt:** "رأی شما ثبت شد", the receipt code, and a note that after the results are published they can check the code was counted. Do not say it shows the choices: it won't.
8. **Device data:** `x-forwarded-for` (first address), `x-real-ip`, `user-agent`, `accept-language`, `x-vercel-ip-country`, `x-vercel-ip-city`; from the browser, timezone and screen size in `meta`. Send `Accept-CH: Sec-CH-UA-Model, Sec-CH-UA-Platform, Sec-CH-UA-Platform-Version` on the first response, so Android Chrome reports the phone model on the next request. iPhones never report a model; record "iPhone" and the iOS version only. A line on the page tells the voter that the time, device and IP are recorded.

**Done when:**
- [ ] Two simultaneous submits from the same voter produce exactly one ballot.
- [ ] Nothing in the cast transaction or its log links the voter row to the ballot row.
- [ ] The page works on a 375px screen and on old Android Chrome.
- [ ] The token never appears in server logs (redirect immediately; don't `console.log` params).

---

## ELEC-08: Proxy and in-person votes

**Goal:** owners who can't or won't vote online.

- On the Voters tab, a voter row offers "ثبت رأی حضوری" and "ثبت وکالت".
- In person: staff open the same ballot UI on the office device, after checking the owner's ID card. The identity step is replaced by a "مدرک شناسایی رؤیت شد" checkbox, a **document type** (کارت ملی هوشمند · کارت ملی قدیمی · شناسنامه · گذرنامه · سایر) and the document number as **free text** (no format check), sealed as evidence for the inspectors. Saved with `channel = IN_PERSON`; the staff member is logged as actor.
- Proxy (وکالت), **office only**:
  - Staff pick or add the representative person.
  - They check the representative's own ID document: the "مدرک شناسایی رؤیت شد" checkbox, document type and number, as for in-person votes.
  - They type the power of attorney's (وکالت‌نامه) details into `proxyDocInfo`: number, date and notary office (دفترخانه), all free text. They tick "اصل یا کپی وکالت‌نامه در دفتر بایگانی شد". There is no upload for now.
  - The representative then votes on the office device. `channel = PROXY`; the staff member is logged as actor.
  - The representative's document details are sealed as evidence for the inspectors.
  - There is no way to send the owner's link to a representative. The online page is for the owner only.
- Both use the same cast transaction as ELEC-07, so the owner's online link stops working.

**Done when:**
- [ ] An owner who voted in person sees "already voted" on their link.
- [ ] A proxy vote without the power-of-attorney details and the "filed in the office" tick, or without the representative's ID check, is refused.
- [ ] A proxy vote can only be recorded from the office flow (staff account), never through the owner's link.

---

## ELEC-09: Close and count

**Goal:** final results, only after voting ends.

- After `closesAt`, a "Close and count" button sets `status = CLOSED`, `closedAt`, `closedBy`. The page also treats `OPEN` past `closesAt` as closed for voting.
- The results action refuses while the status is `OPEN`, on the server.
- **Shuffle at close:** in the close transaction, rewrite the election's `Ballot` and `BallotChoice` rows in random order (read them all, delete, re-insert shuffled, keeping ids and receipt codes). Postgres keeps rows roughly in insertion order, and that order lines up with `ElectionVoter.votedAt`. After the shuffle, a later dump or backup no longer pairs ballots with voters by position. It doesn't help against someone watching the database while voting is open (see README, known limits).
- Per race: candidates ranked by the weight in `ElectionTally`; elected (top `seats`), alternates (next `alternates`), others. Withdrawn candidates are excluded. Annulled votes are already off the tally (ELEC-14), and their ballots are excluded from every count and cross-check.
- Turnout: voters who voted / all voters, and weight voted / total weight, against quorum. Split by channel (online, in person, proxy). Blank ballots counted separately.
- Ties at the seat or alternate boundary are flagged, not resolved silently.

**Done when:**
- [ ] Results are reproducible: running the count twice gives the same output.
- [ ] Cross-checks shown on the results page, any mismatch in red:
  - the number of ballots equals the number of voters who voted;
  - for each candidate, the `ballots` count in the tally equals the number of `BallotChoice` rows for them;
  - for each race, the `BLANK` tally's `ballots` plus the ballots with at least one choice in that race equals the number of ballots.
- Known trade-off, stated on the page: the weighted totals come only from the tally and cannot be recomputed from the ballots, because the ballots carry no weight. The counts (`ballots`) can be checked against the ballots.
- [ ] Results show which weighting was used ("هر واحد یک رأی" or "بر اساس متراژ").

---

## ELEC-10: Publish results to owners

**Goal:** owners see the outcome and can check their vote was counted.

- "Publish" sets `status = PUBLISHED` and posts to the owner portal's `news` page.
- Owner portal page `user/(wrapper)/elections/[id]`:
  - results per race;
  - turnout;
  - participation list (name and plaques of who voted, no choices, no times);
  - receipt check: a search box ("کد رهگیری خود را وارد کنید") that answers «شمارش شد», «باطل شده» or «این کد یافت نشد». **Never the choices.** Optionally the full list of codes with their status, sorted by receipt code, without choices. No weight and no time anywhere;
  - participation list: annulled voters marked "رأی باطل شده".
- Before the election closes, the same page shows the candidates (cards from ELEC-03) and the voting period.

**Done when:**
- [ ] A voter can look up their receipt code and see that it was counted (or annulled). No page, action or export ever returns a receipt code together with choices.
- [ ] Nothing on the page shows the time of each ballot.

---

## ELEC-11: Minutes and participation Excel

- صورتجلسه Excel (was a PDF until the app dropped PDF export): title, dates, total voters and weight, turnout against quorum, results per race with elected and alternates, ties, blank ballots, annulments (count, and each with owner, reason, who annulled, and whether a revote was allowed), and signature lines for the supervisors.
- Participation Excel: voter, plaques, weight, voted yes/no, channel, voted at, annulled (with reason). No choices.

---

## ELEC-12: Audit log and suspicious-activity report

- Log tab: every `ElectionAccessLog` row, filterable by event, admin and voter.
- Report, available during voting as well, so cheating can be caught in time. Every view is logged (`REPORT_VIEWED`). Each flagged row links to the voter record (ELEC-14). It flags:
  - several ballots from the same IP **and** user-agent within 10 minutes (the center's shared Wi-Fi makes IP alone weak);
  - ballots cast within 5 minutes after an admin copied that voter's link;
  - voters who submitted the identity step more than once, or whose link was reissued;
  - votes from outside Iran (`castCountry ≠ IR`), as information only, since many people use VPNs.
- These are flags, not verdicts. The page says so.

---

## ELEC-13: Tests

In `__tests__/election/`:
- token helpers: hash and encrypt round-trip; a wrong key fails;
- voter roll: only active `STORE`/`OFFICE`; grouped by owner; weight = unit count in `PER_UNIT`, total area in `BY_AREA`; switching weighting on an open election is refused;
- cast: double submit gives one ballot and one tally increment; closed or annulled voters are refused; the choice limit is enforced; the ballot row holds no weight;
- count: ranking, alternates, tie flag, withdrawn excluded, blank ballots;
- phone normalisation for `wa.me`;
- national ID input: Persian-digit normalisation; a non-10-digit value is accepted with a hint;
- identity step: the evidence is tied to the browser session that entered it, and a session opened earlier on the same link can't vote on it; submitting stores evidence sealed once per inspector, with no plain national ID or birth date anywhere (DB row or log); a second submit keeps the earlier one sealed in the log; casting without evidence is refused;
- inspectors: a candidate can't be added as an inspector, or the other way round; an inspector on the default password is refused; opening is refused while an inspector has no key; changing inspectors after opening is refused; only an inspector can open evidence, annul or restore;
- seal: a browser-side open of a server-side seal round-trips; a wrong key fails; a ballot id that doesn't match `ballotCheck` is refused;
- annul: the tally goes down by exactly the voter's weight on each chosen candidate (or `BLANK`); annulling twice is refused; restoring puts the tally back; restoring after a revote is refused; a revote can be annulled again; annulling or restoring after close is refused.

---

## ELEC-14: Voter record, verification and annulment

**Goal:** admins can check one voter in detail and refer them to the inspectors. An inspector can compare the identity evidence with the owner's ID card and annul the vote if it was cheating. Nothing is deleted, and nobody sees other people's votes.

### Who can do what

| | Admin (`adminWriteAction` / ADMIN-only reads) | Inspector of this election (`inspectorAction`) |
|---|---|---|
| See the voter record (everything below except evidence) | ✔ | ✔ |
| Refer a voter to the inspectors (ارجاع به بازرس) | ✔ | — |
| Open identity evidence | ✘ | ✔ own key file |
| Annul or restore a vote | ✘ | ✔ own key file |
| Results before closing | ✘ | ✘ |

### Inspector page

Inspectors are often plain owners (`USER`), and the admin layout redirects those away. So their pages live in the owner portal: `user/(wrapper)/inspector` lists the elections they inspect, and `user/(wrapper)/inspector/elections/[id]` has:
- the key setup (ELEC-04) while the election is a `DRAFT`;
- after opening, the voter list with status (sent, opened, voted, annulled), the referrals from admins at the top, and the suspicious-activity report (ELEC-12);
- the voter record below, with the evidence and annul actions enabled.

Every page checks for an `ElectionInspector` row for the logged-in person. A sidebar entry "بازرسی" appears only for people who are inspectors.

### Voter record

The same component is used on two pages:
- the admin page `admin/(election)/elections/[id]/voters/[voterId]`, opened from the Voters, Send links and Report tabs;
- the inspector page `user/(wrapper)/inspector/elections/[id]/voters/[voterId]`.

Every view is logged (`VOTER_VIEWED`) with who viewed it.
- **Owner:** name, the national ID on file (labelled "در سامانه"; it may be a phone number), plaques, unit count, area, weight. On the admin page, a link to the person page.
- **Refer to inspectors (admin only):** "ارجاع به بازرس" with a required note. It sets `referredAt`, `referredBy` and `referNote`, logs `VOTER_REFERRED`, and puts the voter at the top of the inspector page.
- **Phone:** the number on file and, after a reissue, the number the link was last sent to.
- **Link history:**
  - every copy, WhatsApp click, export and reissue, with the admin and the time;
  - the current token version.
- **Activity timeline** from `ElectionAccessLog`: opened, identity submitted, voted. Each entry has the time (Jalali), IP, country and city, browser, operating system, phone model (Android only), language and timezone.
- **Vote:** channel (online, in person, proxy). For proxy: the proxy person and the power of attorney's details. For in person: the staff member. Never the choices.
- **Related voters:** other voters whose vote or link opening came from the same IP, or the same IP and device, with times. Each links to that voter's record.
- **Flags** from ELEC-12 that involve this voter.
- **Identity evidence (inspector only):**
  - On the admin page, the section shows only "ثبت شده در تاریخ …" (`evidenceAt`) and how many times it was submitted, never the values.
  - On the inspector page, "نمایش" asks for the inspector's own key file and opens their copy in the browser:
    - the national ID as entered, next to the one on file, with a plain note when the one on file isn't a national ID ("در سامانه شماره تلفن ثبت شده");
    - the date of birth;
    - the declaration time;
    - earlier submissions, if the voter entered different values.

    For an in-person vote it shows the document type and number instead.
  - A checklist the inspector fills in: "با کارت ملی مالک مطابقت دارد" / "مطابقت ندارد" / "مالک در دسترس نبود", with a note. Saved to the log as `EVIDENCE_REVIEWED`, with the result but never the values.
  - A "does not match" result offers "ابطال رأی" directly, with the reason filled in.
  - Every opening is logged (`EVIDENCE_OPENED`), and the values are never sent back to the server.

### Annulling a vote (ابطال رأی)

Available only while the election is `OPEN`; refused once it is `CLOSED` (admins can see per-candidate totals then, so an annul would reveal that vote) and after. Referral to inspectors follows the same rule. Opening and reviewing evidence stays possible after the close. Only an inspector of this election, logged in to their own account, with their own key file.
1. The inspector clicks "ابطال رأی" on the voter record. A dialog asks for:
   - a reason (required, at least 10 characters);
   - "اجازه‌ی رأی مجدد" (allow a revote), on or off. Turn it on when someone else used the owner's link; leave it off when the owner cheated.
2. The inspector loads their key file (or scans the QR) **in the browser**. The browser runs `openSealed(privateKey, voter.sealedBallot[myInspectorId])` and gets `{ballotId, nonce}`. The key never leaves the browser.
3. The browser sends `{voterId, ballotId, nonce, reason, revoteAllowed}` to the annul action. In one transaction the server:
   - checks `SHA-256(voterId|ballotId|nonce) = voter.ballotCheck`, and refuses on a mismatch;
   - checks the voter isn't already annulled;
   - sets `Ballot.annulled = true`;
   - subtracts the voter's weight and 1 ballot from the `ElectionTally` row of each candidate on that ballot (or `BLANK`);
   - sets `annulledAt`, `annulledBy` (the inspector), `annulReason` and `revoteAllowed` on the voter;
   - logs `VOTE_ANNULLED` with the inspector's name and the reason. The log never includes the ballot id or the choices.

   The action returns only success or failure. The UI never shows the choices of the annulled ballot.
4. If a revote is allowed:
   - the voter's `votedAt` and `channel` move into the log;
   - the cast fields are cleared;
   - the evidence is moved, still sealed, into the log, and the voter enters it again on the new link;
   - a new token is issued (the old link dies), and the voter shows "Not sent" on the Send links tab, so the admin can send the new link.

   On the new vote, the voter gets a new ballot and a new seal, and the earlier annulment moves into the log, so the new vote can be annulled like any other.

### Restoring an annulled vote (لغو ابطال)

- Possible only while voting is open and the voter has not voted again. Done by an inspector with their key file, through the same check.
- It sets `Ballot.annulled = false`, adds the weight back to the tallies, and clears the annul fields. Logs `VOTE_RESTORED`.
- After a revote is allowed, restoring also cancels the new link.

**Done when:**
- [ ] Without an inspector's key file, no admin action and no database query can tell how a voter voted, or what they entered in the identity step.
- [ ] An admin account (not an inspector) gets a refusal from the evidence, annul and restore actions, even with a valid key file.
- [ ] An annulled vote no longer counts in the results, and it shows in the minutes and the participation list with its reason.
- [ ] Nothing is ever deleted: the ballot, the voter row and the log all keep the full history.
- [ ] Annulling with another voter's ballot id (a crafted request) is refused by the `ballotCheck` match.

**Known limit (state it in the UI):** once a vote is annulled, its link is no longer secret to the inspectors, or to anyone with database access who matches the annulled voter to the annulled ballot. Only annulled votes lose secrecy.
