/**
 * Connects the master schedule to the nightly plan's roster.
 */
import { sameName, type TeamOnDate } from './master-schedule';
import { NIGHTLY_PRESETS, presetForRotation, type ScheduleResident } from './schedule-builder';
import { DEFAULT_MASTER_ROTATIONS } from './master-schedule';

/** A service the chief plans, shown as a tab. `name` is the key nightly plans are saved under. */
export interface ChiefService {
  name: string;
  /** Rotation names in the master schedule that staff this service. */
  masterRotations: string[];
}

/** The three nightly presets, plus any other rotation that already has saved plans (e.g. from a backup). */
export function chiefServices(savedRotationNames: string[]): ChiefService[] {
  const presets = NIGHTLY_PRESETS.map((p) => ({ name: p.label, masterRotations: DEFAULT_MASTER_ROTATIONS[p.id] ?? [] }));
  const extra = savedRotationNames
    .filter((n) => n && !presets.some((p) => p.name === n))
    .map((n) => ({ name: n, masterRotations: DEFAULT_MASTER_ROTATIONS[presetForRotation(n).id] ?? [] }));
  return [...presets, ...extra];
}

/** Team members not yet in the roster, to be added with their class. */
export function missingFromRoster(team: TeamOnDate['team'], roster: ScheduleResident[]): TeamOnDate['team'] {
  return team.filter((t) => !roster.some((r) => sameName(r.name, t.name)));
}

/**
 * Who the planner offers for this day: the team from the master schedule,
 * students and PAs (the master schedule does not list them), and anyone the
 * saved plan already names. Without a master schedule, everyone.
 */
export function plannerPeople(
  roster: ScheduleResident[],
  team: TeamOnDate['team'] | null,
  savedPlanJson: string,
): ScheduleResident[] {
  if (!team) return roster;
  return roster.filter((r) =>
    r.role === 'student' || r.role === 'pa'
    || team.some((t) => sameName(t.name, r.name))
    || savedPlanJson.includes(r.id));
}
