/**
 * The link to her own Google Apps Script, which reads the program's calendars
 * as her and answers with names and dates. Why a script: the calendars belong
 * to someone else, so Google gives her no private calendar address for them,
 * and signing the app in to Google directly would mean signing in again every
 * seven days (Google's limit for an unpublished app, 2026-12).
 */

const LINK = /^https:\/\/script\.google\.com\/(?:macros\/|a\/(?:macros\/)?[\w.-]+\/(?:macros\/)?)s\/[\w-]{20,}\/exec$/;

/** The link as pasted, tidied, or null when it is not a deployed script's address. */
export function cleanLink(raw: string): string | null {
  const s = raw.trim().replace(/[?#].*$/, '').replace(/\/+$/, '');
  return LINK.test(s) ? s : null;
}

/** She pastes this into script.google.com. It only reads, and only calendars named "UT ObGyn". */
export const CALENDAR_SCRIPT = `// Chief app: reads the "UT ObGyn" call and coverage calendars. It never changes anything.
function doGet() {
  var zone = Session.getScriptTimeZone();
  var day = function (d) { return Utilities.formatDate(d, zone, 'yyyy-MM-dd'); };
  var DAY = 24 * 60 * 60 * 1000;
  var from = new Date(Date.now() - 200 * DAY);
  var to = new Date(Date.now() + 400 * DAY);
  var calendars = CalendarApp.getAllCalendars()
    .filter(function (c) { return /^UT ObGyn/i.test(c.getName()); })
    .map(function (c) {
      return {
        name: c.getName(),
        events: c.getEvents(from, to).map(function (e) {
          var allDay = e.isAllDayEvent();
          var start = day(allDay ? e.getAllDayStartDate() : e.getStartTime());
          // An event with hours counts on the day it starts.
          var end = allDay ? day(e.getAllDayEndDate()) : day(new Date(e.getStartTime().getTime() + DAY));
          return { title: e.getTitle(), start: start, end: end };
        })
      };
    });
  return ContentService.createTextOutput(JSON.stringify({ calendars: calendars }))
    .setMimeType(ContentService.MimeType.JSON);
}
`;
