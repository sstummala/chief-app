'use client';

import { useEffect, useMemo, useState } from 'react';
import { OutlookButton } from '@/components/chief/OutlookButton';
import { copyText } from '@/lib/copy';
import { Copy, Mail } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import { PageHeader } from '@/components/chief/PageHeader';
import { loadAllConfigs, localToday } from '@/lib/utils/schedule-builder';
import { loadMasterSchedule, sameName, type MasterSchedule } from '@/lib/utils/master-schedule';
import { loadMyName } from '@/lib/utils/conference-prep';
import { loadConferences, type ConferenceEvent } from '@/lib/utils/conferences';
import { chiefServices } from '@/lib/utils/team-sync';
import {
  blocksFor, loadEmailSettings, mondayOfIso, myServices, saveEmailSettings, startOfRotationEmail, weeklyEmail,
  type ChiefEmailSettings,
} from '@/lib/utils/chief-emails';
import { loadTeamData, mailNames, NO_TEAM_DATA, teamRows, type TeamData } from '@/lib/utils/team-list';
import { TeamListCard } from '@/components/chief/TeamListCard';
import { StudentFile } from '@/components/chief/StudentFile';
import { refreshCalendar } from '@/lib/utils/call-calendar';

type Tab = 'weekly' | 'rotation';

function shiftDays(dateIso: string, n: number): string {
  const d = new Date(dateIso + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

const longDay = (iso: string) =>
  new Date(iso + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

/** The email as text, with Copy and Mail, and an edit box that does not change what is saved. */
function EmailPreview({ subject, body, to }: { subject: string; body: string; to: string[] }) {
  const [text, setText] = useState(body);
  useEffect(() => setText(body), [body]);
  async function copy() {
    await copyText(text);
  }
  return (
    <section className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold">Subject: {subject}</h2>
        <div className="flex gap-2">
          <Button size="sm" onClick={copy}><Copy className="h-4 w-4" />Copy</Button>
          <OutlookButton draft={{ subject, body: text }} names={to} />
        </div>
      </div>
      <Textarea value={text} onChange={(e) => setText(e.target.value)} rows={Math.min(40, text.split('\n').length + 2)} className="font-mono text-xs leading-relaxed" />
      <p className="text-xs text-muted-foreground">Edits here are for this email only. To change it every time, edit the other boxes.</p>
    </section>
  );
}

export default function EmailsPage() {
  const [mounted, setMounted] = useState(false);
  const [tab, setTab] = useState<Tab>('weekly');
  const [master, setMaster] = useState<MasterSchedule | null>(null);
  const [conferences, setConferences] = useState<ConferenceEvent[]>([]);
  const [settings, setSettings] = useState<ChiefEmailSettings | null>(null);
  const [savedNames, setSavedNames] = useState<string[]>([]);
  const [data, setData] = useState<TeamData>(NO_TEAM_DATA);
  const [weekDay, setWeekDay] = useState('');
  const [serviceName, setServiceName] = useState('');
  const [blockStart, setBlockStart] = useState('');

  useEffect(() => {
    setMaster(loadMasterSchedule());
    setConferences(loadConferences());
    setSettings(loadEmailSettings());
    setSavedNames(Object.keys(loadAllConfigs()));
    setWeekDay(shiftDays(mondayOfIso(localToday()), 7)); // the weekly email goes out for next week
    setData(loadTeamData());
    setMounted(true);
    // Who is away, as the Coverage calendar says now.
    refreshCalendar().then((s) => { if (s.linked || s.copyFrom) setMaster(loadMasterSchedule()); });
    // Coming back after a change on another page or tab.
    const refresh = () => {
      if (document.visibilityState !== 'visible') return;
      setMaster(loadMasterSchedule());
      setData(loadTeamData());
    };
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('focus', refresh);
    return () => {
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('focus', refresh);
    };
  }, []);

  const services = useMemo(() => chiefServices(savedNames).filter((s) => s.masterRotations.length), [savedNames]);
  const service = services.find((s) => s.name === serviceName) ?? services[0];
  const blocks = useMemo(() => (master && service ? blocksFor(master, service) : []), [master, service]);
  const block = blocks.find((b) => b.start === blockStart)
    ?? blocks.find((b) => b.end >= localToday())
    ?? blocks[0];

  function update(patch: Partial<ChiefEmailSettings>) {
    if (!settings) return;
    const next = { ...settings, ...patch };
    setSettings(next);
    saveEmailSettings(next);
  }

  if (!mounted || !settings) return null;

  const myName = loadMyName();
  const notMe = (names: string[]) => names.filter((n) => !sameName(n, myName));
  // The same email as This week: her service that week, or all of them on a week she is on none.
  const mine = myServices(master, services, myName, mondayOfIso(weekDay));
  const weekly = weeklyEmail(weekDay, master, mine.length ? mine : services, conferences, settings, data);
  const welcome = block && service ? startOfRotationEmail(block, service, master, conferences, settings, myName, data) : null;
  const monday = mondayOfIso(weekDay);
  // The lists in the email on the right, to fill in.
  const lists = (tab === 'weekly' ? mine.map((s) => ({ service: s, from: monday, to: shiftDays(monday, 6) }))
    : block && service ? [{ service, from: block.start, to: block.end }] : [])
    .map((l) => ({ ...l, rows: teamRows(l.service, l.from, l.to, master, data) }));
  const known = !!master?.people.some((p) => sameName(p.name, myName));

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <PageHeader
        title="Weekly & rotation emails"
        icon={Mail}
        description="Built from the master schedule and the conference calendar. Copy, check, send from Outlook."
      >
        <div className="flex gap-1 border-b border-border">
          {([['weekly', 'Weekly email'], ['rotation', 'Start of rotation']] as const).map(([t, label]) => (
            <button
              key={t}
              type="button"
              onClick={() => setTab(t)}
              className={cn('-mb-px border-b-2 px-3 py-1.5 text-sm', tab === t ? 'border-primary font-medium' : 'border-transparent text-muted-foreground hover:text-foreground')}
            >
              {label}
            </button>
          ))}
        </div>
      </PageHeader>

      {!master && (
        <p className="text-sm text-muted-foreground">
          Load the master schedule on the Nightly plan page (⋯ menu) to fill in teams, vacations and weekend call.
        </p>
      )}
      {conferences.length === 0 && (
        <p className="text-sm text-muted-foreground">
          Paste the coordinator&apos;s Pre-Op and M&amp;M email on the Conferences page to list each week&apos;s conferences.
        </p>
      )}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <div className="space-y-4">
          {tab === 'weekly' ? (
            <>
              <label className="block space-y-1 text-sm">
                <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Week</span>
                <div className="flex items-center gap-2">
                  <Button variant="outline" size="sm" onClick={() => setWeekDay(shiftDays(weekDay, -7))}>‹</Button>
                  <input type="date" value={weekDay} onChange={(e) => e.target.value && setWeekDay(e.target.value)} className="h-8 rounded-md border border-input bg-background px-2 text-sm" />
                  <Button variant="outline" size="sm" onClick={() => setWeekDay(shiftDays(weekDay, 7))}>›</Button>
                  <span className="text-xs text-muted-foreground">week of {longDay(mondayOfIso(weekDay))}</span>
                </div>
              </label>
              <label className="block space-y-1 text-sm">
                <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Reminders (one per line)</span>
                <Textarea
                  value={settings.weeklyReminders}
                  onChange={(e) => update({ weeklyReminders: e.target.value })}
                  placeholder={'e.g. Med student evals due Friday\nDuty hours logged by Sunday'}
                  rows={4}
                />
              </label>
            </>
          ) : (
            <>
              <div className="space-y-1 text-sm">
                <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Service</span>
                <div className="flex flex-wrap gap-1">
                  {services.map((s) => (
                    <Button key={s.name} size="sm" variant={s.name === service?.name ? 'default' : 'outline'} onClick={() => { setServiceName(s.name); setBlockStart(''); }}>
                      {s.name}
                    </Button>
                  ))}
                </div>
              </div>
              {blocks.length > 0 && (
                <label className="block space-y-1 text-sm">
                  <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Block (starts when the team changes)</span>
                  <select value={block?.start ?? ''} onChange={(e) => setBlockStart(e.target.value)} className="h-8 w-full rounded-md border border-input bg-background px-2 text-sm">
                    {blocks.map((b) => (
                      <option key={b.start} value={b.start}>
                        {longDay(b.start)}–{longDay(b.end)}: {b.team.map((t) => t.name).join(', ')}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {service && (
                <>
                  <label className="block space-y-1 text-sm">
                    <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Logistics for {service.name} (one per line)</span>
                    <Textarea
                      value={settings.logistics[service.name] ?? ''}
                      onChange={(e) => update({ logistics: { ...settings.logistics, [service.name]: e.target.value } })}
                      placeholder={'e.g. Rounds 0630 in HCH pre-op\nR3 holds the pager; R4 is backup\nClinic Tue/Thu at HCI'}
                      rows={4}
                    />
                  </label>
                  <label className="block space-y-1 text-sm">
                    <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Expectations for {service.name} (one per line)</span>
                    <Textarea
                      value={settings.expectations[service.name] ?? ''}
                      onChange={(e) => update({ expectations: { ...settings.expectations, [service.name]: e.target.value } })}
                      placeholder="What you want the team to know on day one"
                      rows={10}
                    />
                  </label>
                  <label className="block space-y-1 text-sm">
                    <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Teaching topics for {service.name}, one a week in turn (Topic | reading)</span>
                    <Textarea
                      value={settings.teaching[service.name] ?? ''}
                      onChange={(e) => update({ teaching: { ...settings.teaching, [service.name]: e.target.value } })}
                      placeholder={'e.g. Ectopic pregnancy | ACOG PB 193'}
                      rows={6}
                    />
                  </label>
                </>
              )}
            </>
          )}
          {master && lists.length <= 1 && lists.map((l) => (
            <TeamListCard key={l.service.name} service={l.service} rows={l.rows} master={master} data={data} onData={(p) => setData((cur) => ({ ...cur, ...p }))} />
          ))}
          <StudentFile services={services} master={master} onSaved={() => setData(loadTeamData())} />
          <label className="block space-y-1 text-sm">
            <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Sign-off</span>
            <Textarea value={settings.signOff} onChange={(e) => update({ signOff: e.target.value })} rows={2} />
          </label>
        </div>

        <div>
          {tab === 'weekly' && <EmailPreview subject={weekly.subject} body={weekly.body} to={notMe(known ? lists.flatMap((l) => mailNames(l.rows)) : [])} />}
          {tab === 'rotation' && (welcome
            ? <EmailPreview subject={welcome.subject} body={welcome.body} to={notMe(lists.flatMap((l) => mailNames(l.rows)))} />
            : <p className="text-sm text-muted-foreground">Load the master schedule to see each block&apos;s team.</p>)}
        </div>
      </div>
    </div>
  );
}
