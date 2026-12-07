/**
 * Somaiya Youth Parliament: mailer and Google Sheet sync.
 *
 * Deploy from the debsoc@somaiya.edu account as a web app:
 *   Execute as: Me (debsoc@somaiya.edu)
 *   Who has access: Anyone
 *
 * Script Properties (Project Settings, Script Properties):
 *   SHARED_SECRET  required. Must match MAILER_SECRET in the Next.js app.
 *   SHEET_ID       optional. The Google Sheet to sync into. If empty, the first
 *                  sync_sheet call creates a new Sheet and stores its ID here.
 *
 * Every request is a POST with a JSON body:
 *   { "secret": "...", "action": "ping" | "quota" | "send_email" | "sync_sheet", ...payload }
 *
 * Responses are JSON: { "ok": true, ... } or { "ok": false, "error": "..." }.
 */

function doPost(e) {
  try {
    var body = JSON.parse((e && e.postData && e.postData.contents) || "{}");
    var expected = PropertiesService.getScriptProperties().getProperty("SHARED_SECRET");
    if (!expected || !body.secret || !safeEquals_(String(body.secret), expected)) {
      return json_({ ok: false, error: "unauthorized" });
    }
    switch (body.action) {
      case "ping":
        return json_({ ok: true, pong: true, account: Session.getEffectiveUser().getEmail() });
      case "quota":
        return json_({ ok: true, remaining: MailApp.getRemainingDailyQuota() });
      case "send_email":
        return json_(sendEmail_(body));
      case "sync_sheet":
        return json_(syncSheet_(body));
      default:
        return json_({ ok: false, error: "unknown action" });
    }
  } catch (err) {
    return json_({ ok: false, error: String(err && err.message ? err.message : err) });
  }
}

/** A GET reveals nothing useful. */
function doGet() {
  return json_({ ok: true, service: "syp-mailer" });
}

/**
 * payload: { to, subject, html, name?, replyTo? }
 * Study guides are sent as links inside the HTML, never as attachments.
 */
function sendEmail_(p) {
  if (!p.to || !p.subject || !p.html) return { ok: false, error: "missing to, subject or html" };
  if (MailApp.getRemainingDailyQuota() < 1) return { ok: false, error: "daily quota exhausted" };
  var options = {
    to: String(p.to),
    subject: String(p.subject),
    htmlBody: String(p.html),
    body: stripHtml_(String(p.html)),
  };
  if (p.name) options.name = String(p.name);
  if (p.replyTo) options.replyTo = String(p.replyTo);
  MailApp.sendEmail(options);
  return { ok: true, remaining: MailApp.getRemainingDailyQuota() };
}

/**
 * payload: { tabs: [ { name, headers: [..], rows: [[..], ..] } ] }
 * Each tab is cleared and rewritten. Other tabs in the Sheet are left alone.
 */
function syncSheet_(p) {
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var props = PropertiesService.getScriptProperties();
    var id = props.getProperty("SHEET_ID");
    var ss;
    if (id) {
      ss = SpreadsheetApp.openById(id);
    } else {
      ss = SpreadsheetApp.create("Somaiya Youth Parliament: Registrations (auto sync)");
      props.setProperty("SHEET_ID", ss.getId());
    }
    var tabs = p.tabs || [];
    for (var i = 0; i < tabs.length; i++) {
      var t = tabs[i];
      var sheet = ss.getSheetByName(t.name) || ss.insertSheet(t.name);
      sheet.clearContents();
      var values = [t.headers].concat(t.rows || []);
      var width = t.headers.length;
      // Normalise row widths so setValues does not fail.
      for (var r = 0; r < values.length; r++) {
        var row = values[r] || [];
        while (row.length < width) row.push("");
        if (row.length > width) row = row.slice(0, width);
        values[r] = row;
      }
      if (values.length && width) sheet.getRange(1, 1, values.length, width).setValues(values);
      sheet.setFrozenRows(1);
    }
    // Stamp the sync time.
    var meta = ss.getSheetByName("Sync info") || ss.insertSheet("Sync info");
    meta.clearContents();
    meta.getRange(1, 1, 1, 2).setValues([["Last synced", new Date()]]);
    return { ok: true, url: ss.getUrl(), tabs: tabs.length };
  } finally {
    lock.releaseLock();
  }
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function stripHtml_(html) {
  return html
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n\n")
    .replace(/<a [^>]*href="([^"]*)"[^>]*>([^<]*)<\/a>/gi, "$2 ($1)")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .trim();
}

function safeEquals_(a, b) {
  if (a.length !== b.length) return false;
  var diff = 0;
  for (var i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** Run once from the editor to grant permissions (Gmail send, Sheets). */
function authorize() {
  Logger.log("Quota: " + MailApp.getRemainingDailyQuota());
  Logger.log("Account: " + Session.getEffectiveUser().getEmail());
}
