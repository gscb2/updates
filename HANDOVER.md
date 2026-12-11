# GSB2 hub updates: how it works and how to hand it over

Two private pages where Global Shapers Bengaluru II members log what their projects and the hub got done,
with photos and files, so the yearly impact report can be pulled from one record:

- **The feed**, https://gscb2.github.io/ : every update, newest first, with photos, likes and comments. It shows 20 posts at a time with a Show more button (the number is `PAGE` in `app.js`), and photos load only as they scroll into view.
- **The old updates address**, https://gscb2.github.io/updates/ : now only forwards to the home page. Its repository still holds the page's code.

Everything belongs to the hub's own Google account (`globalshapersblr2@gmail.com`) and the hub's
GitHub account (`gscb2`), not to any one person. Whoever runs the hub next takes over those two
accounts and gets the whole thing.

**Resources page** (https://gscb2.github.io/resources/, file `resources/index.html` in the `gscb2/gscb2.github.io` repository, code in `resources.js` here): useful links grouped by project or theme. Any member who signs in sees them. Hub leads (Access is Lead) can add, edit or delete any link. A project lead can do so only in their own projects: list those projects, separated by commas, in the **Leads projects** column of the GSB2 Hub Members sheet (for example Systems & Policy). Names match whatever the case or spacing, and "&" matches "and". For a project lead, the Add form offers only their projects, and links land under the name as written in the member sheet. Hub internal portal must be Yes either way, and the hub script checks all of this on every change. The member list is cached for up to 10 minutes, so a change to the column can take that long to apply. If the column is ever missing, run `addLeadsProjectsColumn` in the hub script; it is safe to run again. The links live in the **Resources** tab of the "GSB2 Hub Updates" Sheet (columns ID, Group, Title, Link, Note, Added by, Updated), so a lead can also edit them there directly; a row needs an ID and a link starting with https:// to show.

## The pieces

| Piece | Where it lives | Who owns it |
|---|---|---|
| **GSB2 Hub Updates** Google Sheet: every update and a summary | Google Drive | Hub Google account |
| **GSB2 Hub Members** Google Sheet: the hub's one member list, which any hub tool can use | Google Drive | Hub Google account |
| **GSB2 Hub Updates files** Drive folder: photos and files, one folder per update | Google Drive | Hub Google account |
| **GSB2 hub updates** script (`apps-script/Code.gs`): checks sign-ins and reads and writes the Sheet and folder | script.google.com | Hub Google account |
| **GSB2 Hub Updates** Google sign-in key (Client ID) | Google Cloud console | Hub Google account |
| **The page's code** (`app.js`, `app.css`, `config.js`; `index.html` here only forwards to the home page) | GitHub Pages, repository `gscb2/updates` | Hub GitHub account |
| **The feed page** (one `index.html` that loads `app.js`, `app.css` and `config.js` from /updates/) | GitHub Pages, repository `gscb2/gscb2.github.io` | Hub GitHub account |

How it works:

1. A member opens any hub page or link (home, Resources, Calendar, a shared post). If they aren't signed in in that browser tab, the page sends them to the one shared sign-in page, https://gscb2.github.io/signin/ (file `signin/index.html` in the `gscb2/gscb2.github.io` repository, code `signin.js` here). After Sign in with Google it takes them straight back to the address they opened. Each page loads `guard.js` (here) first in its `<head>`: it checks for the sign-in in the tab's session storage (`hubToken`) and sends them to sign in when it is missing or about to run out. Sign out on any page goes to the sign-in page too.
2. The page sends their sign-in to the script. The script checks it with Google and then looks for the email on the **GSB2 Hub Members** sheet, with Hub internal portal set to Yes. Anyone not on it is sent back to the sign-in page with a "not on the member list" message and sees nothing else.
3. Members add, edit and remove their own updates. Leads can edit or remove anyone's. Edit and Remove sit in the ⋯ menu at the top right of a post (shown only to its author and leads), away from Like and Copy link, and Remove asks to confirm first. Everyone signed in sees all updates on the feed (newest posts first, photos shown) or By month, can like an update once, and can comment. A comment can be deleted by the person who wrote it or by a lead. Each update has a Copy link button; the link opens that update on the feed, and only for members who sign in. Everything happens on the home page (gscb2.github.io): Add and Edit open the form in place, and the Feed and By month buttons switch views there. The old /updates/ address only forwards to the home page, and its #add and #edit= links still open the form. The code and styles stay in the gscb2/updates repo, which the home page loads. A bar at the top links Home, Resources and Calendar (the calendar page has the same bar). After the first sign-in in a browser tab, the page shows its last saved copy straight away (kept in that tab's session storage as `hubCache`) and quietly checks for changes in the background; the server still checks the member list on every save, like and comment. The home page sets `HUB_MODE = "feed"` and loads the code from gscb2/updates, so a change there changes the live page. Photos are made smaller in the browser before they upload. Each update takes up to 5 files of up to 10 MB each.
4. The page holds no updates itself. The repository is public, but it only has the page's code. Updates, photos and files stay in the hub's private Sheet and Drive folder.

## The Sheet

- **Updates:** one row per update. Columns: ID, Submitted, Email, Name, Project, Date, Month, Type, Headline, What happened, People reached, Volunteer hours, Links, Files folder, Files (a technical list the page uses; leave it alone), Last edited. Leads can fix typos straight in the Sheet. Don't change the ID or Files columns, or reorder columns.
The member list is a separate Sheet, **GSB2 Hub Members**, so other hub tools can use the same list:

- **Members tab:** Email, Name, Hub role, Access (Member or Lead), Hub Status (the hub's own records; no tool reads it), Hub internal portal (Yes or No; a blank counts as No), Notes, Leads projects. Only people marked Yes under Hub internal portal can sign in to the hub pages and the calendar. Add a row with Yes to let someone in. Set it to No when someone leaves or takes a break, rather than deleting the row. A person you add can sign in straight away; removing someone or setting them to No takes effect within 10 minutes. The script finds this column by the word "portal" in its header, so keep that word if you rename it. `usePortalColumn` in the hub script turns an old Active/Inactive column into Yes/No and is safe to run again.
- **Read me tab:** what each column means, for anyone building another hub tool on it.
- The script finds it through the script property MEMBERS_SHEET_ID. Keep it private to the hub account; tools read it from inside the account.
- **Likes** and **Comments:** made automatically the first time someone likes or comments. One row per like or comment, with the update's ID. Removing an update removes its likes and comments too.
- **Announcements:** hub announcements that leads post from the feed with + Announcement. They show on the feed only, can be liked and commented on, and sit in their own tab so the Summary tab never counts them. A lead, or whoever posted one, can edit or remove it from the feed.
- **Summary:** totals by project, by month and by type (updates, people reached, volunteer hours), and all-time totals. Use it for the impact report. To report on one hub year, filter the Updates tab by Date, or copy the Summary formulas and add a date condition.

Never share the Sheet or the files folder with "Anyone with the link". Share them only with named leads if they want to open them directly.

## First-time setup (once)

All of this is done signed in as the hub Google account.

1. **Google sign-in key**
   1. Open console.cloud.google.com and create a project named `GSB2 Hub Updates`.
   2. Open **Google Auth Platform** (search for it at the top) and press **Get started**. App name `GSB2 Hub Updates`, support email the hub Gmail. Audience **External**. Contact email the hub Gmail. Agree to the policy and press **Create**.
   3. Open **Clients** > **Create client**. Application type **Web application**, name `Hub updates page`. Under **Authorized JavaScript origins** add `https://gscb2.github.io`. Press **Create** and copy the **Client ID**.
   4. Open **Audience** and press **Publish app**, then **Confirm**. Without this, only listed test users can sign in. The page asks Google only for a member's name and email, so Google doesn't review the app.
2. **Script**
   1. Open script.google.com > **New project**, name it `GSB2 hub updates`, paste `apps-script/Code.gs` in as Code.gs and save.
   2. Project Settings (gear icon) > **Script Properties** > **Add script property**: `GOOGLE_CLIENT_ID` with the Client ID. Save.
   3. Back in the Editor, choose **setup** and press **Run**. Allow what Google asks. The log shows the Sheet's link.
   4. Optional check: choose **selfTest** and press **Run**. The log should end with "All good".
   5. **Deploy** > **New deployment** > gear > **Web app**. Execute as **Me**, Who has access **Anyone**. Press **Deploy** and copy the **Web app URL** (ends in `/exec`).
3. **Page:** in the `gscb2/updates` repository, edit `config.js`: put the Client ID in `clientId` and the Web app URL in `apiUrl`, and commit. In Settings > Pages, Source is **Deploy from a branch**, branch `main`, folder `/ (root)`. The code is then served from https://gscb2.github.io/updates/ a minute later, and the home page (repository `gscb2/gscb2.github.io`) loads it.
4. **Members:** setup makes the GSB2 Hub Members sheet and fills it once from "Member Info GSB2 Shapers" (name, email and hub role only). Check it, and set Access to Lead for the people who should manage everyone's updates.

## Everyday jobs

- **Let someone in or take them off:** edit the GSB2 Hub Members sheet (Hub internal portal Yes to let in, No to take off).
- **Fix or remove an update:** on the page (its author or any Lead), or straight in the Sheet.
- **Changed `Code.gs`:** paste it into the script project and save, then **Deploy > Manage deployments > pencil icon > Version: New version > Deploy**. This keeps the same Web app URL. Don't use New deployment for an update: that makes a new address and the page stops working until `config.js` is changed.
- **Removed updates:** their files go to the hub account's Drive trash, where they can be restored for 30 days.
- **Page says it isn't switched on:** `config.js` is missing the Client ID or the Web app URL.
- **Sign-in fails for everyone:** check that the Google Auth Platform app is published and that `https://gscb2.github.io` is still an authorized origin of the client, and that `GOOGLE_CLIENT_ID` in Script Properties matches the Client ID in `config.js`.

## Handing over

1. Change the hub Google account's password and recovery details to the new team's.
2. Do the same for the hub GitHub account.
3. Update the GSB2 Hub Members sheet: make the new curators Leads and set Hub internal portal to No for anyone who has left.

Nothing else is tied to a person.
