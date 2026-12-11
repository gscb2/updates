/**
 * GSB2 hub updates: the private side of the hub updates page.
 *
 * Runs inside the hub's own Google account, so it keeps working whoever is on the hub team.
 * Every update goes into the private "GSB2 Hub Updates" Google Sheet, and every photo or file
 * goes into the private "GSB2 Hub Updates files" Drive folder. Both belong to the hub account.
 * The public web page holds no updates; it asks this script for them after a member signs in
 * with Google, and this script answers only people marked Yes under Hub internal portal on the hub's member sheet.
 *
 * The member sheet, "GSB2 Hub Members", is its own private Sheet in the hub Drive so that any
 * hub tool can use it as the one list of who is in the hub. This script only reads it.
 *
 * One-time setup (HANDOVER.md has the full steps with every click):
 *   1. Signed in as the hub account, open script.google.com, create a project, paste this file in as Code.gs.
 *   2. Project Settings (gear icon) > Script Properties > Add script property:
 *      GOOGLE_CLIENT_ID = the Client ID of the hub's Google sign-in key (ends in .apps.googleusercontent.com).
 *   3. Choose the function "setup" and press Run. Google asks the hub account to allow the script to
 *      manage its sheets and Drive files and to check sign-ins; that approval is the hub owner's to give.
 *      The log shows the links. Setup also makes the "GSB2 Hub Members" sheet (or reuses it when the
 *      MEMBERS_SHEET_ID property is set) and fills it once from "Member Info GSB2 Shapers" if found.
 *   4. Deploy > New deployment > type "Web app". Execute as: Me. Who has access: Anyone. Deploy.
 *      Put the Web app URL (ends in /exec) in config.js on the website as apiUrl.
 *      After any later change to this file: Deploy > Manage deployments > pencil > Version: New version > Deploy.
 *      That keeps the same address. "New deployment" would make a new address and the page would stop working.
 *
 * "Anyone" only lets the page reach this script. Each request carries the member's Google sign-in,
 * which this script checks with Google, and then checks the email against the member sheet.
 */

const TIME_ZONE = 'Asia/Kolkata';
const MAX_FILES = 5;
const MAX_FILE_BYTES = 10 * 1024 * 1024;
const TYPES = ['Milestone', 'Event held', 'Partnership', 'Media or recognition', 'Learning or challenge', 'Other'];

const UPDATE_COLS = ['ID', 'Submitted', 'Email', 'Name', 'Project', 'Date', 'Month', 'Type', 'Headline',
  'What happened', 'People reached', 'Volunteer hours', 'Links', 'Files folder', 'Files', 'Last edited'];
const C = {}; UPDATE_COLS.forEach((h, i) => { C[h] = i; });
const MEMBER_COLS = ['Email', 'Name', 'Hub role', 'Access', 'Hub Status', 'Hub internal portal', 'Notes', 'Leads projects'];
// Likes and comments live in their own tabs of the updates Sheet, made the first time they are needed.
const LIKE_COLS = ['Update ID', 'Email', 'Name', 'Liked at'];
const COMMENT_COLS = ['Comment ID', 'Update ID', 'Email', 'Name', 'Comment', 'Posted at'];
const MAX_COMMENT = 1000;
// Hub announcements from leads show on the feed but live in their own tab, so the Summary tab never counts them.
const ANN_COLS = ['ID', 'Posted', 'Email', 'Name', 'Text', 'Last edited'];
const MAX_ANN = 5000;
// Hub resources: useful links grouped by project or theme. Every member sees them; only leads add, change or delete them.
// They live in the Resources tab of this Sheet, one link per row, so a lead can also edit them there directly.
const RES_COLS = ['ID', 'Group', 'Title', 'Link', 'Note', 'Added by', 'Updated'];
const MEMBER_SOURCE_NAME = 'Member Info GSB2 Shapers';   // filled in once from this sheet, if found

/** Creates the Sheet and the files folder. Safe to run again: it reuses what it made. */
function setup() {
  const props = PropertiesService.getScriptProperties();
  let ss;
  if (props.getProperty('SHEET_ID')) {
    ss = SpreadsheetApp.openById(props.getProperty('SHEET_ID'));
  } else {
    ss = SpreadsheetApp.create('GSB2 Hub Updates');
    props.setProperty('SHEET_ID', ss.getId());
  }

  let up = ss.getSheetByName('Updates');
  if (!up) { up = ss.getSheets()[0]; up.setName('Updates'); }
  if (up.getLastRow() === 0) {
    up.getRange(1, 1, 1, UPDATE_COLS.length).setValues([UPDATE_COLS]).setFontWeight('bold');
    up.setFrozenRows(1);
    up.getRange('F:G').setNumberFormat('@');           // dates stay as plain yyyy-MM-dd text
    up.getRange('K:L').setNumberFormat('0.##');
    up.getRange('O:O').setWrap(false);
    up.setColumnWidth(C['What happened'] + 1, 380);
  }

  let sum = ss.getSheetByName('Summary');
  if (!sum) {
    sum = ss.insertSheet('Summary');
    const q = (by, label) => '=QUERY(Updates!A1:P, "select ' + by + ', count(A), sum(K), sum(L) where A <> \'\' group by ' + by +
      ' order by ' + by + ' label ' + by + " '" + label + "', count(A) 'Updates', sum(K) 'People reached', sum(L) 'Volunteer hours'\", 1)";
    sum.getRange('A1').setValue('By project').setFontWeight('bold');
    sum.getRange('A2').setFormula(q('E', 'Project'));
    sum.getRange('F1').setValue('By month').setFontWeight('bold');
    sum.getRange('F2').setFormula(q('G', 'Month'));
    sum.getRange('K1').setValue('By type').setFontWeight('bold');
    sum.getRange('K2').setFormula(q('H', 'Type'));
    sum.getRange('P1').setValue('All time').setFontWeight('bold');
    sum.getRange('P2:Q5').setValues([
      ['Updates', '=COUNTA(Updates!A2:A)'],
      ['People reached', '=SUM(Updates!K2:K)'],
      ['Volunteer hours', '=SUM(Updates!L2:L)'],
      ['Projects', '=COUNTUNIQUE(Updates!E2:E)'],
    ]);
  }

  let folder;
  try { folder = props.getProperty('FOLDER_ID') && DriveApp.getFolderById(props.getProperty('FOLDER_ID')); } catch (err) { folder = null; }
  if (!folder) {
    folder = DriveApp.createFolder('GSB2 Hub Updates files');
    props.setProperty('FOLDER_ID', folder.getId());
  }

  // Check Google sign-in checking works now rather than on the first member.
  UrlFetchApp.fetch('https://oauth2.googleapis.com/tokeninfo?id_token=x', { muteHttpExceptions: true });

  const members = setupMembers();
  Logger.log('Hub updates Sheet: ' + ss.getUrl());
  Logger.log('Hub member sheet: ' + members.getUrl());
  Logger.log('Files folder: ' + folder.getUrl());
  if (!props.getProperty('GOOGLE_CLIENT_ID')) Logger.log('GOOGLE_CLIENT_ID is not set yet, so nobody can sign in until it is. See step 2 at the top.');
}

/**
 * Makes the shared "GSB2 Hub Members" sheet, or reuses the one in MEMBERS_SHEET_ID.
 * On first creation it copies Name, Email and hub role (nothing else) from the newest Sheet
 * whose name contains MEMBER_SOURCE_NAME, and adds the hub account as a Lead.
 * Safe to run again: an existing member sheet is never overwritten.
 */
function setupMembers() {
  const props = PropertiesService.getScriptProperties();
  let ms = null;
  try { ms = props.getProperty('MEMBERS_SHEET_ID') && SpreadsheetApp.openById(props.getProperty('MEMBERS_SHEET_ID')); } catch (err) { ms = null; }
  if (!ms) {
    ms = SpreadsheetApp.create('GSB2 Hub Members');
    props.setProperty('MEMBERS_SHEET_ID', ms.getId());
    const sh = ms.getSheets()[0];
    sh.setName('Members');
    sh.getRange(1, 1, 1, MEMBER_COLS.length).setValues([MEMBER_COLS]).setFontWeight('bold');
    sh.setFrozenRows(1);

    const rows = [[Session.getEffectiveUser().getEmail(), 'Hub account', '', 'Lead', '', 'Yes', 'Shared hub login', '']];
    const seen = { [normEmail_(rows[0][0])]: true };
    const src = newestSheetNamed_(MEMBER_SOURCE_NAME);
    if (src) {
      const data = src.getSheets()[0].getDataRange().getValues();
      const h = data.findIndex(r => r.some(c => /^\s*email\s*$/i.test(String(c))));
      if (h >= 0) {
        const col = re => data[h].findIndex(c => re.test(String(c).trim()));
        const ce = col(/^email$/i), cn = col(/^(shaper|name)$/i), cr = col(/^hub.?level$/i);
        data.slice(h + 1).forEach(r => {
          const email = String(r[ce] || '').trim();
          if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || seen[normEmail_(email)]) return;
          seen[normEmail_(email)] = true;
          rows.push([email, cn >= 0 ? String(r[cn] || '').trim() : '', cr >= 0 ? String(r[cr] || '').trim() : '', 'Member', '', 'Yes', '', '']);
        });
      }
      Logger.log('Filled the member sheet from "' + src.getName() + '": ' + (rows.length - 1) + ' people.');
    }
    sh.getRange(2, 1, rows.length, MEMBER_COLS.length).setValues(rows);
    sh.getRange('D2:D').setDataValidation(SpreadsheetApp.newDataValidation()
      .requireValueInList(['Member', 'Lead'], true).setAllowInvalid(false).build());
    sh.getRange('F2:F').setDataValidation(SpreadsheetApp.newDataValidation()
      .requireValueInList(['Yes', 'No'], true).setAllowInvalid(false).build());
    sh.setColumnWidth(1, 260); sh.setColumnWidth(2, 200); sh.setColumnWidth(7, 260);

    const about = ms.insertSheet('Read me');
    about.getRange(1, 1, README_LINES.length, 1).setValues(README_LINES.map(l => [l])).setWrap(true);
    about.setColumnWidth(1, 900);
    ms.setActiveSheet(sh);
  }

  // The first version kept members on a tab inside the updates Sheet; that tab is no longer used.
  const old = ss_().getSheetByName('Members');
  if (old && old.getLastRow() <= 2) ss_().deleteSheet(old);

  CacheService.getScriptCache().remove(MEMBERS_CACHE);
  return ms;
}

const README_LINES = [
  'GSB2 Hub Members: the one list of who is in the Global Shapers Bengaluru II hub. Hub tools read it; keep it up to date here.',
  'Email: the Google account each person signs in with. One row per person.',
  'Name: how their name should show in hub tools.',
  'Hub role: their hub position, if any (for example Curator, Impact Officer). Information only.',
  'Access: Member or Lead. In hub tools a Lead can manage everyone\'s entries (for example edit or remove any update on the hub updates page).',
  'Hub Status: for the hub\'s own records. Hub tools do not read it.',
  'Hub internal portal: Yes or No. Only people marked Yes can sign in to the hub pages (Home, Resources, Calendar) and hub tools; a blank counts as No. Change to No when someone leaves or takes a break, instead of deleting the row.',
  'Leads projects: the projects this person leads, separated by commas (for example Systems & Policy). On the Resources page they can add, edit and delete links in those projects only. Hub leads (Access: Lead) can do it everywhere and need nothing here. Use the project name as it shows on the Resources page.',
  'Notes: anything else. Do not add phone numbers, birthdays or other personal details here.',
  'Keep this sheet private to the hub account. Tools read it from inside the hub account, so it never needs sharing.',
];

/**
 * Adds the "Leads projects" column to the member sheet (and its line on the Read me tab) if it is not there yet.
 * Safe to run again. Hub tools read columns by their header, so the column can sit anywhere.
 */
function addLeadsProjectsColumn() {
  const book = SpreadsheetApp.openById(PropertiesService.getScriptProperties().getProperty('MEMBERS_SHEET_ID'));
  const sh = book.getSheetByName('Members') || book.getSheets()[0];
  const head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(c => String(c).trim().toLowerCase());
  if (head.indexOf('leads projects') < 0) {
    sh.getRange(1, sh.getLastColumn() + 1).setValue('Leads projects').setFontWeight('bold');
    sh.setColumnWidth(sh.getLastColumn(), 220);
  }
  const about = book.getSheetByName('Read me');
  if (about) {
    const have = about.getRange(1, 1, Math.max(1, about.getLastRow()), 1).getValues().some(r => /^Leads projects:/.test(String(r[0])));
    if (!have) about.getRange(about.getLastRow() + 1, 1).setValue(README_LINES.find(l => /^Leads projects:/.test(l))).setWrap(true);
  }
  CacheService.getScriptCache().remove(MEMBERS_CACHE);
}

/** The sign-in column: the first header with "portal" in it (for example "Hub internal portal"), or the old "Status". */
function portalCol_(head) {
  const i = head.findIndex(h => /portal/.test(h));
  return i >= 0 ? i : head.indexOf('status');
}

/**
 * Turns the member sheet's sign-in column into "Hub internal portal" with Yes/No: Active or Yes becomes Yes,
 * everything else (blank included) becomes No, adds a Yes/No dropdown and updates the Read me tab. Safe to run again.
 */
function usePortalColumn() {
  const book = SpreadsheetApp.openById(PropertiesService.getScriptProperties().getProperty('MEMBERS_SHEET_ID'));
  const sh = book.getSheetByName('Members') || book.getSheets()[0];
  const lastCol = sh.getLastColumn(), lastRow = sh.getLastRow();
  const head = sh.getRange(1, 1, 1, lastCol).getValues()[0].map(c => String(c).trim().toLowerCase());
  const ci = portalCol_(head), ce = head.indexOf('email');
  if (ci < 0 || ce < 0) throw new Error('No sign-in column or Email column found');
  sh.getRange(1, ci + 1).setValue('Hub internal portal').setFontWeight('bold');
  const counts = { Yes: 0, No: 0 };
  if (lastRow > 1) {
    const vals = sh.getRange(2, 1, lastRow - 1, lastCol).getValues();
    const out = vals.map(r => {
      if (!String(r[ce] || '').trim()) return [r[ci]];               // leave empty rows alone
      const v = /^(yes|y|active)$/i.test(String(r[ci] || '').trim()) ? 'Yes' : 'No';
      counts[v]++; return [v];
    });
    const col = sh.getRange(2, ci + 1, lastRow - 1, 1);
    col.clearDataValidations();
    col.setValues(out);
  }
  sh.getRange(2, ci + 1, Math.max(1, sh.getMaxRows() - 1), 1).setDataValidation(SpreadsheetApp.newDataValidation()
    .requireValueInList(['Yes', 'No'], true).setAllowInvalid(false).build());
  const about = book.getSheetByName('Read me');
  if (about) {
    const n = Math.max(1, about.getLastRow());
    const lines = about.getRange(1, 1, n, 1).getValues().map(r => String(r[0]));
    const want = README_LINES.find(l => /^Hub internal portal:/.test(l)), hs = README_LINES.find(l => /^Hub Status:/.test(l));
    const old = lines.findIndex(l => /^(Status|Hub internal portal):/.test(l));
    if (old >= 0) about.getRange(old + 1, 1).setValue(want); else about.getRange(about.getLastRow() + 1, 1).setValue(want).setWrap(true);
    if (!lines.some(l => /^Hub Status:/.test(l))) about.getRange(about.getLastRow() + 1, 1).setValue(hs).setWrap(true);
  }
  CacheService.getScriptCache().remove(MEMBERS_CACHE);
  Logger.log('Hub internal portal: ' + JSON.stringify(counts));
}

function newestSheetNamed_(name) {
  const it = DriveApp.searchFiles('title contains "' + name.replace(/"/g, '') + '" and mimeType = "application/vnd.google-apps.spreadsheet" and trashed = false');
  let best = null;
  while (it.hasNext()) { const f = it.next(); if (!best || f.getLastUpdated() > best.getLastUpdated()) best = f; }
  return best && SpreadsheetApp.openById(best.getId());
}

// ---------------------------------------------------------------- web app

function doGet() {
  return json_({ ok: true, service: 'GSB2 hub updates' });
}

function doPost(e) {
  let result;
  try {
    const d = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    const me = auth_(d.token);
    if (!me.ok) result = me;
    else {
      const run = {
        start: start_, me: me_, list: list_, add: add_, edit: edit_, remove: remove_,
        upload: upload_, file: file_, removeFile: removeFile_,
        like: like_, comment: comment_, delComment: delComment_, announce: announce_,
        resources: resources_, resource: resource_, delResource: delResource_,
      }[d.action];
      result = run ? run(me, d) : { ok: false, error: 'bad_request' };
    }
  } catch (err) {
    console.error(err && err.stack || err);
    result = { ok: false, error: 'server' };
  }
  return json_(result);
}

function json_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

// ---------------------------------------------------------------- sign-in and members

const normEmail_ = e => {
  e = String(e || '').trim().toLowerCase();
  const [local, domain] = e.split('@');
  if (domain === 'gmail.com' || domain === 'googlemail.com') return local.split('+')[0].replace(/\./g, '') + '@gmail.com';
  return e;
};

/** Checks the Google sign-in with Google, then the hub member sheet. */
function auth_(token) {
  token = String(token || '');
  if (!token || token.length > 4000) return { ok: false, error: 'signin' };
  const clientId = PropertiesService.getScriptProperties().getProperty('GOOGLE_CLIENT_ID');
  if (!clientId) return { ok: false, error: 'not_set_up' };

  const cache = CacheService.getScriptCache();
  const key = 'tok_' + Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, token));
  let who = cache.get(key) && JSON.parse(cache.get(key));
  if (!who) {
    const res = UrlFetchApp.fetch('https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(token), { muteHttpExceptions: true });
    if (res.getResponseCode() !== 200) return { ok: false, error: 'signin' };
    const t = JSON.parse(res.getContentText());
    const now = Math.floor(Date.now() / 1000);
    if (t.aud !== clientId || String(t.email_verified) !== 'true' || !t.email ||
        !/^(https:\/\/)?accounts\.google\.com$/.test(t.iss) || Number(t.exp) <= now) {
      return { ok: false, error: 'signin' };
    }
    who = { email: String(t.email).toLowerCase(), gname: String(t.name || '') };
    cache.put(key, JSON.stringify(who), Math.max(1, Math.min(600, Number(t.exp) - now)));
  }

  // The member list is cached for 10 minutes. Someone just added to the sheet is not in the
  // cached copy yet, so a miss reads the sheet again before turning them away.
  let m = members_()[normEmail_(who.email)];
  if (!m) m = members_(true)[normEmail_(who.email)];
  if (!m) return { ok: false, error: 'not_member', email: who.email };
  return { ok: true, email: who.email, name: m.name || who.gname, role: m.role, leads: m.leads || [] };
}

const MEMBERS_CACHE = 'members3';   // renamed when sign-in moved to the "Hub internal portal" column, so no old copy is used

function members_(fresh) {
  const cache = CacheService.getScriptCache();
  const hit = !fresh && cache.get(MEMBERS_CACHE);
  if (hit) return JSON.parse(hit);
  const id = PropertiesService.getScriptProperties().getProperty('MEMBERS_SHEET_ID');
  const out = {};
  if (id) {
    const book = SpreadsheetApp.openById(id);
    const data = (book.getSheetByName('Members') || book.getSheets()[0]).getDataRange().getValues();
    const head = (data[0] || []).map(c => String(c).trim().toLowerCase());
    const ce = head.indexOf('email'), cn = head.indexOf('name'), ca = head.indexOf('access'), cs = portalCol_(head), cl = head.indexOf('leads projects');
    data.slice(1).forEach(r => {
      const email = normEmail_(r[ce]);
      const status = cs >= 0 ? String(r[cs] || '').trim() : '';
      if (!email.includes('@') || !/^(yes|y|active)$/i.test(status)) return; // only Yes gets in; blank counts as No ("Active" is the old wording)
      out[email] = { name: cn >= 0 ? String(r[cn] || '').trim() : '', role: ca >= 0 && /lead/i.test(r[ca]) ? 'Lead' : 'Member',
        leads: cl >= 0 ? String(r[cl] || '').split(/[,;\n]/).map(p => p.trim()).filter(Boolean) : [] };
    });
  }
  cache.put(MEMBERS_CACHE, JSON.stringify(out), 600);   // a new member gets in at once; a removed one within 10 minutes
  return out;
}

// ---------------------------------------------------------------- the Sheet

function ss_() { return SpreadsheetApp.openById(PropertiesService.getScriptProperties().getProperty('SHEET_ID')); }
function sheet_(name) { return ss_().getSheetByName(name); }
function folder_() { return DriveApp.getFolderById(PropertiesService.getScriptProperties().getProperty('FOLDER_ID')); }

function rows_(book) {
  const sh = (book || ss_()).getSheetByName('Updates');
  const last = sh.getLastRow();
  if (last < 2) return { sh, rows: [] };
  return { sh, rows: sh.getRange(2, 1, last - 1, UPDATE_COLS.length).getValues() };
}

function find_(id, book) {
  const { sh, rows } = rows_(book);
  const i = rows.findIndex(r => String(r[C.ID]) === String(id || ''));
  return i < 0 ? null : { sh, row: rows[i], rowNum: i + 2 };
}

/** A hub announcement by its ID, or null. */
function findAnn_(id, book) {
  const sh = (book || ss_()).getSheetByName('Announcements');
  if (!sh) return null;
  const rows = tabRows_(sh, ANN_COLS.length);
  const i = rows.findIndex(r => String(r[0]) === String(id || ''));
  return i < 0 ? null : { sh, row: rows[i], rowNum: i + 2 };
}
const isPost_ = (id, book) => !!(find_(id, book) || findAnn_(id, book));
const canEditAnn_ = (me, r) => me.role === 'Lead' || normEmail_(r[2]) === normEmail_(me.email);

function annView_(me, r) {
  const posted = r[1] instanceof Date ? r[1] : new Date();
  return {
    id: String(r[0]), kind: 'announcement', name: String(r[3]), project: '', type: 'Announcement',
    date: Utilities.formatDate(posted, TIME_ZONE, 'yyyy-MM-dd'), headline: '', text: String(r[4]),
    reached: null, hours: null, links: [], files: [], submitted: iso_(r[1]),
    edited: r[5] instanceof Date ? r[5].toISOString() : '',
    mine: normEmail_(r[2]) === normEmail_(me.email), canEdit: canEditAnn_(me, r),
  };
}

const files_ = r => { try { return JSON.parse(r[C.Files] || '[]'); } catch (err) { return []; } };
const canEdit_ = (me, r) => me.role === 'Lead' || normEmail_(r[C.Email]) === normEmail_(me.email);
const dateText_ = v => v instanceof Date ? Utilities.formatDate(v, TIME_ZONE, 'yyyy-MM-dd') : String(v || '');

/** The Likes or Comments tab, made with its header row the first time it is needed. */
function tab_(book, name, cols) {
  let sh = book.getSheetByName(name);
  if (!sh) {
    sh = book.insertSheet(name);
    sh.getRange(1, 1, 1, cols.length).setValues([cols]).setFontWeight('bold');
    sh.setFrozenRows(1);
  }
  return sh;
}
function tabRows_(sh, n) {
  const last = sh.getLastRow();
  return last < 2 ? [] : sh.getRange(2, 1, last - 1, n).getValues();
}
const iso_ = v => v instanceof Date ? v.toISOString() : String(v || '');

/** Likes and comments for every update, keyed by update ID, as the signed-in member sees them. */
function social_(me, book) {
  const out = {};
  const get = id => out[id] || (out[id] = { likes: [], liked: false, comments: [] });
  tabRows_(tab_(book, 'Likes', LIKE_COLS), LIKE_COLS.length).forEach(r => {
    if (!r[0]) return;
    const s = get(String(r[0]));
    s.likes.push(String(r[2] || r[1]));
    if (normEmail_(r[1]) === normEmail_(me.email)) s.liked = true;
  });
  tabRows_(tab_(book, 'Comments', COMMENT_COLS), COMMENT_COLS.length).forEach(r => {
    if (!r[0] || !r[1]) return;
    get(String(r[1])).comments.push({
      id: String(r[0]), name: String(r[3] || ''), text: String(r[4] || ''), at: iso_(r[5]),
      mine: normEmail_(r[2]) === normEmail_(me.email),
      canDelete: me.role === 'Lead' || normEmail_(r[2]) === normEmail_(me.email),
    });
  });
  Object.keys(out).forEach(k => out[k].comments.sort((a, b) => a.at.localeCompare(b.at)));
  return out;
}

/** All updates with their likes and comments, newest first. */
function allUpdates_(me, book) {
  const { rows } = rows_(book);
  const soc = social_(me, book);
  const empty = { likes: [], liked: false, comments: [] };
  const ann = book.getSheetByName('Announcements');
  const anns = ann ? tabRows_(ann, ANN_COLS.length).filter(r => r[0]).map(r => annView_(me, r)) : [];
  const updates = rows.filter(r => r[C.ID]).map(r => view_(me, r)).concat(anns)
    .map(u => Object.assign(u, soc[u.id] || empty))
    .sort((a, b) => (b.date + b.submitted).localeCompare(a.date + a.submitted));
  return { rows, updates };
}

function view_(me, r) {
  return {
    id: String(r[C.ID]), name: String(r[C.Name]), project: String(r[C.Project]), date: dateText_(r[C.Date]),
    type: String(r[C.Type]), headline: String(r[C.Headline]), text: String(r[C['What happened']]),
    reached: r[C['People reached']] === '' ? null : Number(r[C['People reached']]),
    hours: r[C['Volunteer hours']] === '' ? null : Number(r[C['Volunteer hours']]),
    links: String(r[C.Links] || '').split('\n').filter(Boolean),
    files: files_(r).map(f => ({ id: f.id, name: f.n, mime: f.m, size: f.s })),
    submitted: r[C.Submitted] instanceof Date ? r[C.Submitted].toISOString() : '',
    edited: r[C['Last edited']] instanceof Date ? r[C['Last edited']].toISOString() : '',
    mine: normEmail_(r[C.Email]) === normEmail_(me.email),
    canEdit: canEdit_(me, r),
  };
}

/** Checks and tidies the fields a member sent. Returns { fields } or { error }. */
function fields_(f) {
  f = f || {};
  const s = (v, n) => String(v == null ? '' : v).trim().slice(0, n);
  const num = v => {
    if (v === '' || v == null) return '';
    const n = Number(v);
    return isFinite(n) && n >= 0 && n < 1e7 ? Math.round(n * 100) / 100 : NaN;
  };
  const out = {
    name: s(f.name, 80), project: s(f.project, 100), date: s(f.date, 10), type: s(f.type, 40),
    headline: s(f.headline, 140), text: s(f.text, 5000), reached: num(f.reached), hours: num(f.hours),
  };
  const links = String(f.links || '').split(/\s+/).map(x => x.trim()).filter(Boolean);
  if (links.length > 20 || links.some(l => l.length > 500 || !/^https?:\/\/[^\s<>"]+$/i.test(l))) return { error: 'links' };
  out.links = links.join('\n');
  if (!out.project || !out.headline || !/^\d{4}-\d{2}-\d{2}$/.test(out.date) || TYPES.indexOf(out.type) < 0) return { error: 'fields' };
  if (Number.isNaN(out.reached) || Number.isNaN(out.hours)) return { error: 'numbers' };
  return { fields: out };
}

// ---------------------------------------------------------------- actions

function me_(me) {
  const { rows } = rows_();
  const projects = Array.from(new Set(rows.map(r => String(r[C.Project]).trim()).filter(Boolean))).sort();
  return { ok: true, email: me.email, name: me.name, role: me.role, projects, types: TYPES,
    maxFiles: MAX_FILES, maxFileBytes: MAX_FILE_BYTES };
}

/** Everything the page needs right after sign-in, in one call: who you are and all updates. */
function start_(me) {
  const { rows, updates } = allUpdates_(me, ss_());
  const projects = Array.from(new Set(rows.map(r => String(r[C.Project]).trim()).filter(Boolean))).sort();
  return { ok: true, email: me.email, name: me.name, role: me.role, projects, types: TYPES,
    maxFiles: MAX_FILES, maxFileBytes: MAX_FILE_BYTES, updates };
}

function list_(me) {
  return { ok: true, updates: allUpdates_(me, ss_()).updates };
}

/** Likes and comments of one update, sent back after each change so the page can redraw it. */
function socialOf_(me, book, id) {
  return social_(me, book)[String(id)] || { likes: [], liked: false, comments: [] };
}

/** Likes an update, or takes the like back if this member already liked it. One like per member. */
function like_(me, d) {
  const id = String(d.id || '');
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    const book = ss_();
    if (!isPost_(id, book)) return { ok: false, error: 'gone' };
    const sh = tab_(book, 'Likes', LIKE_COLS);
    const rows = tabRows_(sh, LIKE_COLS.length);
    const i = rows.findIndex(r => String(r[0]) === id && normEmail_(r[1]) === normEmail_(me.email));
    if (i >= 0) sh.deleteRow(i + 2);
    else sh.appendRow([id, me.email, me.name, new Date()]);
    return Object.assign({ ok: true, id }, socialOf_(me, book, id));
  } finally { lock.releaseLock(); }
}

function comment_(me, d) {
  const id = String(d.id || '');
  const text = String(d.text || '').trim().slice(0, MAX_COMMENT);
  if (!text) return { ok: false, error: 'empty_comment' };
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    const book = ss_();
    if (!isPost_(id, book)) return { ok: false, error: 'gone' };
    // A leading = + - or @ would make the Sheet treat the comment as a formula, so it gets a quote mark.
    const safe = /^[=+\-@]/.test(text) ? "'" + text : text;
    tab_(book, 'Comments', COMMENT_COLS).appendRow([Utilities.getUuid().slice(0, 8), id, me.email, me.name, safe, new Date()]);
    return Object.assign({ ok: true, id }, socialOf_(me, book, id));
  } finally { lock.releaseLock(); }
}

/** Deletes a comment. The person who wrote it, or a hub lead, can do this. */
function delComment_(me, d) {
  const cid = String(d.commentId || '');
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    const book = ss_();
    const sh = tab_(book, 'Comments', COMMENT_COLS);
    const rows = tabRows_(sh, COMMENT_COLS.length);
    const i = rows.findIndex(r => String(r[0]) === cid);
    if (i < 0) return { ok: false, error: 'gone' };
    if (me.role !== 'Lead' && normEmail_(rows[i][2]) !== normEmail_(me.email)) return { ok: false, error: 'not_yours' };
    const id = String(rows[i][1]);
    sh.deleteRow(i + 2);
    return Object.assign({ ok: true, id }, socialOf_(me, book, id));
  } finally { lock.releaseLock(); }
}

/** Removes the likes and comments of an update that was removed. */
function dropSocial_(book, id) {
  [['Likes', LIKE_COLS, 0], ['Comments', COMMENT_COLS, 1]].forEach(([name, cols, col]) => {
    const sh = book.getSheetByName(name);
    if (!sh) return;
    const rows = tabRows_(sh, cols.length);
    for (let i = rows.length - 1; i >= 0; i--) if (String(rows[i][col]) === String(id)) sh.deleteRow(i + 2);
  });
}

function add_(me, d) {
  const v = fields_(d.fields);
  if (v.error) return { ok: false, error: v.error };
  const f = v.fields;
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    const id = Utilities.getUuid().slice(0, 8);
    const row = new Array(UPDATE_COLS.length).fill('');
    row[C.ID] = id; row[C.Submitted] = new Date(); row[C.Email] = me.email; row[C.Name] = f.name || me.name;
    row[C.Project] = f.project; row[C.Date] = f.date; row[C.Month] = f.date.slice(0, 7); row[C.Type] = f.type;
    row[C.Headline] = f.headline; row[C['What happened']] = f.text; row[C['People reached']] = f.reached;
    row[C['Volunteer hours']] = f.hours; row[C.Links] = f.links; row[C.Files] = '[]';
    sheet_('Updates').appendRow(row);
    return { ok: true, id };
  } finally { lock.releaseLock(); }
}

function edit_(me, d) {
  const v = fields_(d.fields);
  if (v.error) return { ok: false, error: v.error };
  const f = v.fields;
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    const hit = find_(d.id);
    if (!hit) return { ok: false, error: 'gone' };
    if (!canEdit_(me, hit.row)) return { ok: false, error: 'not_yours' };
    const r = hit.row;
    r[C.Name] = f.name || r[C.Name]; r[C.Project] = f.project; r[C.Date] = f.date; r[C.Month] = f.date.slice(0, 7);
    r[C.Type] = f.type; r[C.Headline] = f.headline; r[C['What happened']] = f.text;
    r[C['People reached']] = f.reached; r[C['Volunteer hours']] = f.hours; r[C.Links] = f.links;
    r[C['Last edited']] = new Date();
    hit.sh.getRange(hit.rowNum, 1, 1, UPDATE_COLS.length).setValues([r]);
    return { ok: true, id: String(r[C.ID]) };
  } finally { lock.releaseLock(); }
}

/** Posts a hub announcement, or edits one when d.id is given. Only hub leads can post one. */
function announce_(me, d) {
  const text = String(d.text || '').trim().slice(0, MAX_ANN);
  const name = String(d.name || '').trim().slice(0, 80) || me.name;
  if (!text) return { ok: false, error: 'empty_announcement' };
  const safe = /^[=+\-@]/.test(text) ? "'" + text : text;
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    const book = ss_();
    if (d.id) {
      const hit = findAnn_(d.id, book);
      if (!hit) return { ok: false, error: 'gone' };
      if (!canEditAnn_(me, hit.row)) return { ok: false, error: 'not_yours' };
      hit.sh.getRange(hit.rowNum, 4, 1, 3).setValues([[name, safe, new Date()]]);
      return { ok: true, id: String(hit.row[0]) };
    }
    if (me.role !== 'Lead') return { ok: false, error: 'leads_only' };
    const id = Utilities.getUuid().slice(0, 8);
    tab_(book, 'Announcements', ANN_COLS).appendRow([id, new Date(), me.email, name, safe, '']);
    return { ok: true, id };
  } finally { lock.releaseLock(); }
}

// ---------------------------------------------------------------- resources

const noFormula_ = v => /^[=+\-@]/.test(v) ? "'" + v : v;

// Project names match whatever the case, spaces or punctuation, and "&" matches "and": "Jeevika Link" is "JeevikaLink".
const projKey_ = s => String(s || '').toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]/g, '');
/** The project, as written in the member sheet, that a non-lead leads and that matches group; '' if none. Hub leads get group back. */
function myProject_(me, group) {
  if (me.role === 'Lead') return group || 'General';
  const k = projKey_(group);
  return (k && (me.leads || []).find(p => projKey_(p) === k)) || '';
}
const canAddLinks_ = me => me.role === 'Lead' || (me.leads || []).length > 0;

/** Who you are and every link on the Resources tab. */
function resources_(me) {
  const sh = ss_().getSheetByName('Resources');
  const items = (sh ? tabRows_(sh, RES_COLS.length) : []).filter(r => String(r[0]).trim() && String(r[3]).trim()).map(r => ({
    id: String(r[0]), group: String(r[1] || '').trim() || 'General', title: String(r[2] || '').trim() || String(r[3]).trim(),
    url: String(r[3]).trim(), note: String(r[4] || ''), by: String(r[5] || ''), updated: iso_(r[6]),
  })).filter(x => /^https?:\/\//i.test(x.url));
  return { ok: true, email: me.email, name: me.name, role: me.role, canEdit: canAddLinks_(me),
    myGroups: me.role === 'Lead' ? null : (me.leads || []), items };
}

/** Adds a link, or changes one when d.id is given. Hub leads anywhere; a project lead only in their own projects. */
function resource_(me, d) {
  if (!canAddLinks_(me)) return { ok: false, error: 'leads_only_res' };
  let group = String(d.group || '').trim().slice(0, 80);
  const title = String(d.title || '').trim().slice(0, 150);
  const url = String(d.url || '').trim().slice(0, 1000);
  const note = String(d.note || '').trim().slice(0, 500);
  if (!group || !title || !url) return { ok: false, error: 'res_fields' };
  if (!/^https?:\/\/[^\s]+$/i.test(url)) return { ok: false, error: 'res_link' };
  group = myProject_(me, group).slice(0, 80);
  if (!group) return { ok: false, error: 'not_your_project' };
  const row = [noFormula_(group), noFormula_(title), url, noFormula_(note), me.name || me.email, new Date()];
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    const sh = tab_(ss_(), 'Resources', RES_COLS);
    if (d.id) {
      const rows = tabRows_(sh, 1), i = rows.findIndex(r => String(r[0]) === String(d.id));
      if (i < 0) return { ok: false, error: 'gone' };
      if (!myProject_(me, String(sh.getRange(i + 2, 2).getValue()))) return { ok: false, error: 'not_your_project' };
      sh.getRange(i + 2, 2, 1, row.length).setValues([row]);
      return { ok: true, id: String(d.id) };
    }
    const id = Utilities.getUuid().slice(0, 8);
    sh.appendRow([id].concat(row));
    return { ok: true, id };
  } finally { lock.releaseLock(); }
}

/** Deletes a link. Hub leads anywhere; a project lead only in their own projects. */
function delResource_(me, d) {
  if (!canAddLinks_(me)) return { ok: false, error: 'leads_only_res' };
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    const sh = ss_().getSheetByName('Resources');
    const rows = sh ? tabRows_(sh, 1) : [], i = rows.findIndex(r => String(r[0]) === String(d.id));
    if (i < 0) return { ok: false, error: 'gone' };
    if (!myProject_(me, String(sh.getRange(i + 2, 2).getValue()))) return { ok: false, error: 'not_your_project' };
    sh.deleteRow(i + 2);
    return { ok: true };
  } finally { lock.releaseLock(); }
}

/** Removes an update. Its files go to the hub account's Drive trash, where they can be restored for 30 days. */
function remove_(me, d) {
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    const ann = !find_(d.id) && findAnn_(d.id);
    if (ann) {
      if (!canEditAnn_(me, ann.row)) return { ok: false, error: 'not_yours' };
      ann.sh.deleteRow(ann.rowNum);
      dropSocial_(ann.sh.getParent(), String(ann.row[0]));
      return { ok: true };
    }
    const hit = find_(d.id);
    if (!hit) return { ok: false, error: 'gone' };
    if (!canEdit_(me, hit.row)) return { ok: false, error: 'not_yours' };
    const link = String(hit.row[C['Files folder']] || '');
    const m = link.match(/folders\/([\w-]+)/);
    if (m) { try { DriveApp.getFolderById(m[1]).setTrashed(true); } catch (err) { /* already gone */ } }
    hit.sh.deleteRow(hit.rowNum);
    dropSocial_(hit.sh.getParent(), String(hit.row[C.ID]));
    return { ok: true };
  } finally { lock.releaseLock(); }
}

/** Saves one photo or file for an update. The page sends files one at a time, right after the update itself. */
function upload_(me, d) {
  const name = String(d.name || 'file').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').slice(0, 120) || 'file';
  const mime = /^[\w.+-]+\/[\w.+-]+$/.test(String(d.mime || '')) ? String(d.mime) : 'application/octet-stream';
  let bytes;
  try { bytes = Utilities.base64Decode(String(d.data || '')); } catch (err) { return { ok: false, error: 'bad_file' }; }
  if (!bytes.length) return { ok: false, error: 'bad_file' };
  if (bytes.length > MAX_FILE_BYTES) return { ok: false, error: 'too_big' };

  const lock = LockService.getScriptLock(); lock.waitLock(30000);
  try {
    const hit = find_(d.id);
    if (!hit) return { ok: false, error: 'gone' };
    if (!canEdit_(me, hit.row)) return { ok: false, error: 'not_yours' };
    const r = hit.row;
    const list = files_(r);
    if (list.length >= MAX_FILES) return { ok: false, error: 'too_many' };

    let folder;
    const m = String(r[C['Files folder']] || '').match(/folders\/([\w-]+)/);
    if (m) { try { folder = DriveApp.getFolderById(m[1]); } catch (err) { folder = null; } }
    if (!folder) {
      const label = (dateText_(r[C.Date]) + ' ' + r[C.Project] + ' ' + r[C.Headline]).replace(/[\\/]/g, '-').slice(0, 100);
      folder = folder_().createFolder(label + ' (' + r[C.ID] + ')');
      hit.sh.getRange(hit.rowNum, C['Files folder'] + 1).setValue(folder.getUrl());
    }
    const file = folder.createFile(Utilities.newBlob(bytes, mime, name));
    list.push({ id: file.getId(), n: name, m: mime, s: bytes.length });
    hit.sh.getRange(hit.rowNum, C.Files + 1).setValue(JSON.stringify(list));
    return { ok: true, file: { id: file.getId(), name, mime, size: bytes.length } };
  } finally { lock.releaseLock(); }
}

function removeFile_(me, d) {
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    const hit = find_(d.id);
    if (!hit) return { ok: false, error: 'gone' };
    if (!canEdit_(me, hit.row)) return { ok: false, error: 'not_yours' };
    const list = files_(hit.row);
    const keep = list.filter(f => f.id !== d.fileId);
    if (keep.length === list.length) return { ok: false, error: 'gone' };
    try { DriveApp.getFileById(d.fileId).setTrashed(true); } catch (err) { /* already gone */ }
    hit.sh.getRange(hit.rowNum, C.Files + 1).setValue(JSON.stringify(keep));
    return { ok: true };
  } finally { lock.releaseLock(); }
}

/** Sends one file to a signed-in member, only if it belongs to an update. Drive itself stays private. */
function file_(me, d) {
  const fileId = String(d.fileId || '');
  const { rows } = rows_();
  const meta = rows.map(files_).reduce((a, b) => a.concat(b), []).filter(f => f.id === fileId)[0];
  if (!meta) return { ok: false, error: 'gone' };
  let blob;
  try { blob = DriveApp.getFileById(fileId).getBlob(); } catch (err) { return { ok: false, error: 'gone' }; }
  return { ok: true, name: meta.n, mime: meta.m, data: Utilities.base64Encode(blob.getBytes()) };
}

/**
 * Optional check after setup: choose "selfTest" and press Run. It adds a test update with a small file,
 * reads it back, edits it, then removes it again, and logs each step. It doesn't need a sign-in.
 */
function selfTest() {
  const me = { ok: true, email: Session.getEffectiveUser().getEmail(), name: 'Self test', role: 'Lead' };
  const log = (step, r) => { Logger.log(step + ': ' + JSON.stringify(r).slice(0, 300)); if (!r.ok) throw new Error(step + ' failed'); return r; };
  const today = Utilities.formatDate(new Date(), TIME_ZONE, 'yyyy-MM-dd');
  const fields = { headline: 'TEST update, removed automatically', project: 'Self test', date: today, type: 'Other',
    text: 'Checking the hub updates script.', reached: '3', hours: '1.5', links: 'https://example.com' };
  const added = log('add', add_(me, { fields }));
  const up = log('upload', upload_(me, { id: added.id, name: 'test.txt', mime: 'text/plain', data: Utilities.base64Encode('hello') }));
  const listed = log('list', list_(me));
  if (!listed.updates.some(u => u.id === added.id && u.files.length === 1)) throw new Error('list did not show the test update');
  log('file', file_(me, { fileId: up.file.id }));
  log('edit', edit_(me, { id: added.id, fields: Object.assign({}, fields, { reached: '4' }) }));
  const liked = log('like', like_(me, { id: added.id }));
  if (!liked.liked || liked.likes.length !== 1) throw new Error('like did not count');
  const unliked = log('unlike', like_(me, { id: added.id }));
  if (unliked.liked || unliked.likes.length !== 0) throw new Error('unlike did not count');
  const said = log('comment', comment_(me, { id: added.id, text: '=test comment' }));
  if (said.comments.length !== 1 || said.comments[0].text !== '=test comment') throw new Error('comment did not save as text');
  log('delComment', delComment_(me, { commentId: said.comments[0].id }));
  log('comment again', comment_(me, { id: added.id, text: 'left for the remove step' }));
  log('removeFile', removeFile_(me, { id: added.id, fileId: up.file.id }));
  log('remove', remove_(me, { id: added.id }));
  if (socialOf_(me, ss_(), added.id).comments.length) throw new Error('remove left a comment behind');
  const ann = log('announce', announce_(me, { text: 'TEST announcement, removed automatically', name: 'Self test' }));
  if (!list_(me).updates.some(u => u.id === ann.id && u.kind === 'announcement')) throw new Error('list did not show the test announcement');
  log('edit announcement', announce_(me, { id: ann.id, text: 'TEST announcement, edited' }));
  log('like announcement', like_(me, { id: ann.id }));
  log('remove announcement', remove_(me, { id: ann.id }));
  if (socialOf_(me, ss_(), ann.id).likes.length) throw new Error('removing the announcement left a like behind');
  const res = log('add resource', resource_(me, { group: 'Self test', title: '=TEST link', url: 'https://example.com', note: 'removed automatically' }));
  log('edit resource', resource_(me, { id: res.id, group: 'Self test', title: '=TEST link', url: 'https://example.org', note: 'edited' }));
  const rl = log('resources', resources_(me)).items.find(x => x.id === res.id);
  if (!rl || rl.url !== 'https://example.org' || rl.title !== '=TEST link') throw new Error('resources did not show the edited test link');
  if (resource_(Object.assign({}, me, { role: 'Member' }), { group: 'x', title: 'x', url: 'https://example.com' }).ok) throw new Error('a member could add a link');
  // A project lead: only their own project, whatever case or spacing they type.
  const pl = { ok: true, email: me.email, name: 'Self test project lead', role: 'Member', leads: ['Self test'] };
  const plr = log('project lead adds', resource_(pl, { group: 'self  TEST', title: 'TEST project lead link', url: 'https://example.com' }));
  const plItem = resources_(pl).items.find(x => x.id === plr.id);
  if (!plItem || plItem.group !== 'Self test') throw new Error('the project lead link did not land under Self test');
  if (!resources_(pl).canEdit) throw new Error('a project lead could not add links');
  if (resource_(pl, { group: 'Other self test', title: 'x', url: 'https://example.com' }).ok) throw new Error('a project lead could add to another project');
  const other = log('lead adds to another project', resource_(me, { group: 'Other self test', title: 'TEST other link', url: 'https://example.com' }));
  if (resource_(pl, { id: other.id, group: 'Self test', title: 'x', url: 'https://example.com' }).ok) throw new Error('a project lead could edit a link in another project');
  if (delResource_(pl, { id: other.id }).ok) throw new Error('a project lead could delete a link in another project');
  log('project lead edits own', resource_(pl, { id: plr.id, group: 'Self test', title: 'TEST project lead link, edited', url: 'https://example.org' }));
  log('project lead deletes own', delResource_(pl, { id: plr.id }));
  log('delete other link', delResource_(me, { id: other.id }));
  log('delete resource', delResource_(me, { id: res.id }));
  if (resources_(me).items.some(x => x.id === res.id)) throw new Error('delete left the test link behind');
  log('me', me_(me));
  Logger.log('All good. The test update and its folder are gone (the folder is in the hub Drive trash).');
}
