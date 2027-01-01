/**
 * Every localStorage key the chief app uses.
 *
 * The four schedule keys are the same names the case conference app uses, so a
 * backup file from that app can be loaded here unchanged (see backup.ts).
 */
export const STORAGE_KEYS = {
  // Nightly plan (moved from the case conference app's Schedule Builder)
  SCHEDULE_RESIDENTS:        'obgyn-schedule-residents-v1',
  SCHEDULE_ROTATION_CONFIGS: 'obgyn-schedule-rotation-configs-v1',
  SCHEDULE_WEEKS:            'obgyn-schedule-weeks-v1',
  SCHEDULE_UNAVAILABILITY:   'obgyn-schedule-unavailability-v1',

  // Chief app
  MASTER_SCHEDULE:           'chief-master-schedule-v1',
  SELECTED_SERVICE:          'chief-selected-service-v1',
  CONFERENCES:               'chief-conferences-v1',
  EMAIL_SETTINGS:            'chief-email-settings-v1',
  PREP_TEMPLATES:            'chief-prep-templates-v1',
  PREP_DONE:                 'chief-prep-done-v1',
  MY_NAME:                   'chief-my-name-v1',
  TODO_DONE:                 'chief-todo-done-v1',
  TODOS:                     'chief-todos-v1',
  SETUP_DISMISSED:           'chief-setup-dismissed-v1',
  CALL_SWAPS:                'chief-call-swaps-v1',
  CALL_CALENDAR:             'chief-call-calendar-v1',
  PEOPLE_NOTES:              'chief-people-notes-v1',
  SERVICE_DEFAULTS:          'chief-service-defaults-v1',
  ADDRESSES:                 'chief-addresses-v1',
  ROTATION_TEAMS:            'chief-rotation-teams-v1',
  /** Cell numbers for the team list, by name. */
  PHONES:                    'chief-cell-numbers-v1',
  /** Who covers someone away: her picks (team-list.ts). */
  COVERS:                    'chief-coverage-v1',
  WEEK_SENT:                 'chief-week-sent-v1',
  /** Patient initials + MRN per OR case line. This browser only: not in backups, cleared after the week. */
  OR_PHI:                    'local-or-phi-v1',
  OUTLOOK_MODE:              'chief-outlook-mode-v1',
  SEEDED_EXTRAS:             'chief-seeded-extras-v1',
  CONFERENCE_LISTS:          'chief-conference-lists-v1',
  /** Which pages and buttons she uses, counted in this browser only (usage.ts). */
  USAGE:                     'chief-usage-v1',
  CASE_CONFERENCE_URL:       'chief-case-conference-url-v1',
} as const;

export type StorageKey = typeof STORAGE_KEYS[keyof typeof STORAGE_KEYS];
