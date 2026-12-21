'use client';
import { useState } from 'react';
import { useI18n } from '@/lib/i18n';
import { api } from '@/lib/api';
import { addDaysStr, todayStr, useFetch } from '@/lib/hooks';
import { useSession } from '@/lib/session';
import { Badge, Button, Card, DataTable, Drawer, Empty, ErrorState, Field, Input, Kpi, Loading, PageHeader, Select, StatusBadge, Tabs, Textarea, useToast } from '@/components/ui';
import { RefSelect, ResourceView } from '@/components/resource';
import { Guard } from '@/components/shell';

const TYPES = ['ARRIVAL', 'LATE_ARRIVAL', 'DEPARTURE', 'ABSENCE_OBSERVED', 'EVACUATION'];

function Board() {
  const { t } = useI18n();
  const { can } = useSession();
  const toast = useToast();
  const [date, setDate] = useState(todayStr());
  const [siteId, setSiteId] = useState('');
  const [filter, setFilter] = useState('');
  const [at, setAt] = useState(''); // on duty at HH:MM
  const [shift, setShift] = useState(''); // shift start HH:MM
  const { data, loading, error, reload } = useFetch<any>('attendance/day', { date, siteId });
  const [ev, setEv] = useState<any>(null);
  const [rep, setRep] = useState<any>(null);
  const [repTimes, setRepTimes] = useState<any>(null);
  const now = () => new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Djibouti', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date());
  const base = (r: any) => ({ employeeId: r.employee.id, assignmentId: r.id, date: r.date, _who: `${r.employee.lastName} ${r.startLocal}–${r.endLocal}`, _start: r.startLocal, _end: r.endLocal, _replaced: r.replacements.length > 0 });
  const submitEv = async () => {
    const { _who, _start, _end, _replaced, replacementEmployeeId, ...body } = ev;
    try {
      await api.post('attendance/events', { ...body, correct: true, ...(body.type === 'EVACUATION' ? { time: body.endTime } : {}) });
      // evacuated agent replaced for the rest of the shift (no absence recorded for the evacuated agent)
      if (body.type === 'EVACUATION' && replacementEmployeeId) await api.post('attendance/replacements', { assignmentId: body.assignmentId, replacementEmployeeId, start: body.endTime, end: _end, afterEvacuation: true, notes: t('e.EVACUATION') });
      toast.push(t('c.saved')); setEv(null); reload();
    } catch (e) { toast.error(e); }
  };
  const validate = async (ids: string[]) => { if (!ids.length) return; try { const r = await api.post('attendance/validate', { assignmentIds: ids }); toast.push(`${t('p.att.validated')} : ${r.validated}`); reload(); } catch (e) { toast.error(e); } };
  // corrections: present after all, or everything entered on the shift withdrawn
  const present = async (r: any) => { if (r.replacements.length && !confirm(t('p.att.presentConfirm'))) return; const { _who, _start, _end, _replaced, ...b } = base(r); try { await api.post('attendance/events', { ...b, type: 'ARRIVAL', time: r.startLocal, correct: true }); toast.push(t('c.saved')); reload(); } catch (e) { toast.error(e); } };
  const reset = async (r: any) => { if (!confirm(t('p.att.resetConfirm'))) return; try { await api.post(`attendance/shifts/${r.id}/reset`); toast.push(t('c.done')); reload(); } catch (e) { toast.error(e); } };
  const dropRep = async (id: string) => { if (!confirm(t('p.att.dropRepConfirm'))) return; try { await api.post(`attendance/replacements/${id}/cancel`); toast.push(t('c.done')); reload(); } catch (e) { toast.error(e); } };
  const nowHm = now();
  const started = (r: any) => date < todayStr() || (date === todayStr() && r.startLocal <= nowHm);
  const toControl = (r: any) => !r.events.length && !r.comparison.absent && !r.replacements.length && started(r);
  // on duty at HH:MM (shifts may end the next day)
  const onDuty = (r: any, hm: string) => r.startLocal <= r.endLocal ? r.startLocal <= hm && hm < r.endLocal : hm >= r.startLocal || hm < r.endLocal;
  const submitRep = async () => { try { const { _who, ...body } = rep; await api.post('attendance/replacements', body); toast.push(t('c.saved')); setRep(null); reload(); } catch (e) { toast.error(e); } };
  const shifts = [...new Set<string>((data?.rows ?? []).map((r: any) => r.startLocal))].sort();
  const rows = (data?.rows ?? []).filter((r: any) => (!at || onDuty(r, at)) && (!shift || r.startLocal === shift)).filter((r: any) => !filter || (filter === 'NC' ? toControl(r) : filter === 'LATE' ? r.comparison.lateMinutes > 0 : filter === 'ABS' ? r.comparison.absent : filter === 'REP' ? r.replacements.length : true));
  return (
    <div className="space-y-4">
      <p className="rounded-md border border-navy-100 bg-white px-3 py-2 text-xs text-navy">ℹ {data?.kpi?.presume ? t('p.att.presumeInfo') : t('p.att.factsOnly')}</p>
      <Card><div className="flex flex-wrap items-end gap-3">
        <Field label={t('f.date')}><Input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
        <div className="w-80"><Field label={t('f.siteId')}><RefSelect resource="sites" value={siteId} onChange={(v) => setSiteId(v ?? '')} placeholder={t('c.all')} /></Field></div>
        <Field label={t('c.filters')}><Select value={filter} onChange={(e) => setFilter(e.target.value)} placeholder={t('c.all')} options={[{ value: 'NC', label: t('p.att.notControlled') }, { value: 'LATE', label: t('p.att.late') }, { value: 'ABS', label: t('k.absences') }, { value: 'REP', label: t('e.REPLACEMENT') }]} /></Field>
        <Field label={t('p.att.onDutyAt')}><Input type="time" value={at} onChange={(e) => setAt(e.target.value)} className="w-32" /></Field>
        <Button onClick={reload}>{t('c.refresh')}</Button>
      </div>
      {shifts.length > 1 && <div className="mt-3 flex flex-wrap items-center gap-1.5 text-xs"><span className="text-slate-500">{t('p.att.byShift')} :</span>
        <button onClick={() => setShift('')} className={`rounded-full border px-2.5 py-1 ${!shift ? 'border-teal-600 bg-teal-50 text-teal-800' : 'border-slate-200'}`}>{t('c.all')}</button>
        {shifts.map((s) => <button key={s} onClick={() => setShift(s === shift ? '' : s)} className={`rounded-full border px-2.5 py-1 ${s === shift ? 'border-teal-600 bg-teal-50 text-teal-800' : 'border-slate-200'}`}>{t('p.att.shiftAt')} {s} ({data.rows.filter((r: any) => r.startLocal === s).length})</button>)}
      </div>}</Card>
      {loading && !data ? <Loading /> : error ? <ErrorState error={error} onRetry={reload} /> : data && <>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-8">
          <Kpi label={t('e.PLANNED')} value={data.kpi.planned} /><Kpi label={t('k.controlled')} value={data.kpi.controlled} /><Kpi label={t('p.att.present')} value={data.kpi.present} />
          <Kpi label={t('p.att.late')} value={data.kpi.late} tone={data.kpi.late ? 'warn' : undefined} /><Kpi label={t('k.absences')} value={data.kpi.absent} tone={data.kpi.absent ? 'warn' : undefined} />
          <Kpi label={t('e.EVACUATION')} value={data.kpi.evacuated} /><Kpi label={t('e.REPLACEMENT')} value={data.kpi.replaced} /><Kpi label={t('p.att.toValidate')} value={(data.rows as any[]).filter(toControl).length} tone={(data.rows as any[]).some(toControl) ? 'crit' : undefined} />
        </div>
        <Card pad={false} title={`${t('nav.attendance')} — ${rows.length}`} actions={can('attendance.create') && rows.some(toControl) && <Button size="sm" variant="teal" onClick={() => validate(rows.filter(toControl).map((r: any) => r.id))}>✓ {t('p.att.validateAll')} ({rows.filter(toControl).length})</Button>}>{!rows.length ? <Empty /> : <DataTable dense rows={rows} cols={[
          { key: 'p', label: t('f.postId'), render: (r: any) => <span className="text-xs"><b>{r.post?.code}</b><br />{r.post?.site?.name}</span> },
          { key: 'e', label: t('c.employee'), render: (r: any) => <span>{r.employee.matricule} {r.employee.lastName} {r.employee.firstName}</span> },
          { key: 'pl', label: t('p.att.planned'), render: (r: any) => `${r.startLocal}–${r.endLocal}` },
          { key: 'ac', label: t('p.att.actual'), render: (r: any) => r.comparison.absent ? <Badge tone="crit">{t('e.ABSENCE_OBSERVED')}</Badge> : toControl(r) ? <Badge tone="warn">{t('p.att.toValidate')}</Badge> : r.comparison.presumedArrival && (r.comparison.presumedDeparture || !r.comparison.departure) ? <Badge tone="ok">{t('p.att.presumed')}</Badge> : r.comparison.arrival ? `${r.comparison.arrival}–${r.comparison.departure ?? '…'}` : <span className="text-slate-400">{t('p.att.upcoming')}</span> },
          { key: 'dv', label: '±', render: (r: any) => <span className="text-xs">{r.comparison.lateMinutes > 0 && <Badge tone="warn">+{r.comparison.lateMinutes} min</Badge>} {r.comparison.earlyMinutes > 0 && <Badge tone="warn">-{r.comparison.earlyMinutes} min</Badge>} {r.comparison.evacuated && <Badge tone="crit">{t('e.EVACUATION')}{r.comparison.evacuationEnd ? ` ${r.comparison.evacuationEnd}` : ' ?'}</Badge>}</span> },
          { key: 'rp', label: t('p.att.replacement'), render: (r: any) => r.replacements.map((x: any) => <span key={x.id} className="block text-xs">{x.replacementEmployee.lastName} {x.startLocal ?? '?'}–{x.endLocal ?? '?'} {x.status === 'RECORDED' && can('attendance.create') && <><button aria-label={`${t('c.edit')} — ${t('p.att.replacement')}`} title={t('c.edit')} className="px-1 text-teal-700" onClick={() => setRepTimes({ id: x.id, replacementEmployeeId: x.replacementEmployeeId, start: x.startLocal ?? r.startLocal, end: x.endLocal ?? r.endLocal })}>✎</button><button aria-label={`${t('c.delete')} — ${t('p.att.replacement')}`} title={t('c.delete')} className="px-1 text-crit-600" onClick={() => dropRep(x.id)}>✗</button></>}</span>) },
          { key: 'n', label: '#', render: (r: any) => <span className="text-xs text-slate-500">{r.events.length}</span> },
          { key: 'a', label: t('c.actions'), render: (r: any) => can('attendance.create') && <div className="flex flex-wrap gap-1">
            {data.kpi.presume ? <>
              {/* presumed presence: only exceptions are recorded, with the real time (pre-filled with the planned time, not the click time) */}
              {toControl(r) && <Button size="sm" variant="teal" onClick={() => validate([r.id])}>✓ {t('p.att.btnPresent')}</Button>}
              {r.comparison.absent && <Button size="sm" variant="ghost" onClick={() => present(r)}>✓ {t('p.att.btnPresent')}</Button>}
              <Button size="sm" variant="ghost" onClick={() => setEv({ ...base(r), type: 'LATE_ARRIVAL', time: r.comparison.arrival ?? r.startLocal })}>{t('p.att.btnLate')}</Button>
              {!r.comparison.absent && <Button size="sm" variant="ghost" onClick={() => setEv({ ...base(r), type: 'ABSENCE_OBSERVED' })}>{t('p.att.btnAbsent')}</Button>}
              {!r.comparison.absent && <Button size="sm" variant="ghost" onClick={() => setEv({ ...base(r), type: 'EVACUATION', endTime: r.comparison.evacuationEnd ?? (date === todayStr() && onDuty(r, nowHm) ? nowHm : r.endLocal) })}>{t('e.EVACUATION')}</Button>}
              {!r.comparison.absent && <Button size="sm" variant="ghost" onClick={() => setEv({ ...base(r), type: 'DEPARTURE', time: r.comparison.departure ?? r.endLocal })}>{t('p.att.btnDeparture')}</Button>}
            </> : <>
              {!r.comparison.arrival && !r.comparison.absent && <Button size="sm" variant="teal" onClick={() => setEv({ ...base(r), type: 'ARRIVAL', time: r.startLocal })}>{t('e.ARRIVAL')}</Button>}
              {r.comparison.arrival && !r.comparison.departure && <Button size="sm" onClick={() => setEv({ ...base(r), type: 'DEPARTURE', time: r.endLocal })}>{t('e.DEPARTURE')}</Button>}
              <Button size="sm" variant="ghost" onClick={() => setEv({ ...base(r), type: 'LATE_ARRIVAL', time: r.startLocal })}>…</Button>
            </>}
            {!r.replacements.length && (r.comparison.absent || r.comparison.evacuated || !r.comparison.arrival) && <Button size="sm" variant="ghost" onClick={() => setRep({ assignmentId: r.id, _who: r.employee.lastName, start: r.comparison.evacuationEnd ?? r.startLocal, end: r.endLocal, afterEvacuation: r.comparison.evacuated })}>{t('p.att.replace')}</Button>}
            {(r.events.length > 0 || r.replacements.length > 0) && <Button size="sm" variant="ghost" title={t('p.att.resetHint')} onClick={() => reset(r)}>↺ {t('p.att.reset')}</Button>}
          </div> },
        ]} />}</Card>
        {data.unplanned.length > 0 && <Card title={t('p.att.unplanned')} pad={false}><DataTable dense rows={data.unplanned} cols={[{ key: 'e', label: t('c.employee'), render: (r: any) => `${r.employee.matricule} ${r.employee.lastName}` }, { key: 'type', label: t('f.type'), render: (r: any) => t(`e.${r.type}`) }, { key: 'timeLocal', label: t('c.time') }, { key: 'status', label: t('f.status'), render: (r: any) => <StatusBadge value={r.status} /> }]} /></Card>}
      </>}
      <Drawer open={!!ev} onClose={() => setEv(null)} title={`${t('p.att.record')} — ${ev?._who ?? ''}`} footer={<><Button onClick={() => setEv(null)}>{t('c.cancel')}</Button><Button variant="primary" disabled={ev?.type === 'EVACUATION' && !ev.endTime} onClick={submitEv}>{t('c.save')}</Button></>}>
        {ev && <div className="space-y-3">
          <p className="text-xs text-slate-500">{t('p.att.planned')} : {ev._start}–{ev._end}</p>
          <Field label={t('f.type')} required><Select value={ev.type} onChange={(e) => setEv({ ...ev, type: e.target.value })} options={TYPES.map((x) => ({ value: x, label: t(`e.${x}`) }))} /></Field>
          {ev.type !== 'ABSENCE_OBSERVED' && ev.type !== 'EVACUATION' && <Field label={ev.type === 'DEPARTURE' ? t('p.att.realDeparture') : ev.type === 'LATE_ARRIVAL' || ev.type === 'ARRIVAL' ? t('p.att.realArrival') : t('c.time')}><Input type="time" value={ev.time ?? ''} onChange={(e) => setEv({ ...ev, time: e.target.value })} /></Field>}
          {ev.type === 'EVACUATION' && <Field label={t('p.att.realDeparture')} required><Input type="time" value={ev.endTime ?? ''} onChange={(e) => setEv({ ...ev, endTime: e.target.value || undefined })} /></Field>}
          {ev.type === 'EVACUATION' && !ev._replaced && <Field label={t('p.att.evacReplacement')} hint={t('p.att.evacReplacementHint')}><RefSelect resource="employees" value={ev.replacementEmployeeId ?? null} onChange={(v) => setEv({ ...ev, replacementEmployeeId: v })} /></Field>}
          {ev.type === 'DEPARTURE' && <p className="text-xs text-slate-500">{t('p.att.departureHint')}</p>}
          <Field label={t('f.notes')}><Textarea value={ev.notes ?? ''} onChange={(e) => setEv({ ...ev, notes: e.target.value })} /></Field>
          {ev.type === 'ABSENCE_OBSERVED' && <p className="text-xs text-slate-500">{t('p.att.origShiftKept')}</p>}
        </div>}
      </Drawer>
      <Drawer open={!!rep} onClose={() => setRep(null)} title={`${t('p.att.replace')} — ${rep?._who ?? ''}`} footer={<><Button onClick={() => setRep(null)}>{t('c.cancel')}</Button><Button variant="primary" disabled={!rep?.replacementEmployeeId} onClick={submitRep}>{t('c.save')}</Button></>}>
        {rep && <div className="space-y-3">
          <p className="rounded bg-pale p-2 text-xs text-slate-600">{t('p.att.origShiftKept')}</p>
          <Field label={t('p.att.replacement')} required><RefSelect resource="employees" value={rep.replacementEmployeeId} onChange={(v) => setRep({ ...rep, replacementEmployeeId: v })} /></Field>
          <div className="grid grid-cols-2 gap-3"><Field label={t('f.startTime')}><Input type="time" value={rep.start ?? ''} onChange={(e) => setRep({ ...rep, start: e.target.value || undefined })} /></Field><Field label={t('f.endTime')}><Input type="time" value={rep.end ?? ''} onChange={(e) => setRep({ ...rep, end: e.target.value || undefined })} /></Field></div>
          <Field label={t('f.notes')}><Textarea value={rep.notes ?? ''} onChange={(e) => setRep({ ...rep, notes: e.target.value })} /></Field>
        </div>}
      </Drawer>
      <Drawer open={!!repTimes} onClose={() => setRepTimes(null)} title={t('p.att.replacement')} footer={<Button variant="primary" onClick={async () => { try { await api.post(`attendance/replacements/${repTimes.id}/times`, { replacementEmployeeId: repTimes.replacementEmployeeId, start: repTimes.start || undefined, end: repTimes.end || undefined }); toast.push(t('c.saved')); setRepTimes(null); reload(); } catch (e) { toast.error(e); } }}>{t('c.save')}</Button>}>
        {repTimes && <div className="mb-3"><Field label={t('p.att.replacement')} required><RefSelect resource="employees" value={repTimes.replacementEmployeeId} onChange={(v) => setRepTimes({ ...repTimes, replacementEmployeeId: v ?? undefined })} /></Field></div>}
        {repTimes && <div className="grid grid-cols-2 gap-3"><Field label={t('f.startTime')}><Input type="time" value={repTimes.start} onChange={(e) => setRepTimes({ ...repTimes, start: e.target.value })} /></Field><Field label={t('f.endTime')}><Input type="time" value={repTimes.end} onChange={(e) => setRepTimes({ ...repTimes, end: e.target.value })} /></Field></div>}
      </Drawer>
    </div>
  );
}

function Anomalies() {
  const { t } = useI18n();
  const { can } = useSession();
  const toast = useToast();
  const [k, setK] = useState(0);
  const [busy, setBusy] = useState(false);
  return (
    <div className="space-y-3">
      <div className="flex justify-end"><Button variant="primary" loading={busy} onClick={async () => { setBusy(true); try { const r = await api.post('attendance/anomalies/detect', { from: addDaysStr(todayStr(), -14), to: todayStr() }); toast.push(`${t('c.done')} — ${r.detected} / auto: ${r.autoResolved}`); setK((x) => x + 1); } catch (e) { toast.error(e); } finally { setBusy(false); } }}>{t('p.att.detectRange')}</Button></div>
      <ResourceView key={k} name="control-anomalies" title={t('k.anomalies')} extraActions={(r, reload) => r.status === 'OPEN' && (can('attendance.create') || can('qualification.validate')) ? <Button size="sm" variant="ghost" onClick={async () => { const resolution = prompt(t('f.resolution')); if (!resolution) return; try { await api.post(`attendance/anomalies/${r.id}/resolve`, { status: 'RESOLVED', resolution }); reload(); } catch (e) { toast.error(e); } }}>✓</Button> : null} />
    </div>
  );
}

function Device() {
  const { t } = useI18n();
  const toast = useToast();
  const [txt, setTxt] = useState(JSON.stringify({ records: [{ badge: 'S3000040', at: new Date().toISOString(), direction: 'IN' }] }, null, 2));
  const [res, setRes] = useState<any>(null);
  return <Card title={t('p.att.device')}>
    <p className="mb-2 text-xs text-slate-500">Adaptateur « SIMULATED » : la compatibilité d&apos;un matériel réel (fabricant, modèle, SDK) doit être confirmée avant mise en production.</p>
    <Textarea rows={8} className="font-mono text-xs" value={txt} onChange={(e) => setTxt(e.target.value)} />
    <div className="mt-2 flex items-center gap-3"><Button variant="primary" onClick={async () => { try { setRes(await api.post('attendance/device/SIMULATED', JSON.parse(txt))); } catch (e) { toast.error(e); } }}>{t('c.run')}</Button>{res && <span className="text-sm">{t('c.done')}: {res.created} · rejet: {res.rejected.length} {res.rejected.map((r: any) => `${r.badge}:${r.reason}`).join(', ')}</span>}</div>
  </Card>;
}

export default function Page() {
  const { t } = useI18n();
  const [tab, setTab] = useState('b');
  return (
    <Guard perm="attendance.view">
      <PageHeader title={t('nav.attendance')} crumbs={[{ label: t('nav.g.control') }, { label: t('nav.attendance') }]} />
      <Tabs tabs={[{ key: 'b', label: t('nav.attendance') }, { key: 'a', label: t('k.anomalies') }, { key: 'd', label: t('p.att.device') }]} active={tab} onChange={setTab} />
      {tab === 'b' && <Board />}{tab === 'a' && <Anomalies />}{tab === 'd' && <Device />}
    </Guard>
  );
}
