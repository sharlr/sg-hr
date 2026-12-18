'use client';
import { useEffect, useMemo, useState } from 'react';
import { CalendarPlus, ChevronLeft, ChevronRight, Copy, Plus, Send, X } from 'lucide-react';
import { useI18n } from '@/lib/i18n';
import { api } from '@/lib/api';
import { addDaysStr, todayStr, useFetch } from '@/lib/hooks';
import { useSession } from '@/lib/session';
import { Badge, Button, Card, Checkbox, DataTable, Drawer, Empty, ErrorState, Field, Input, Loading, PageHeader, Select, StatusBadge, Tabs, useToast } from '@/components/ui';
import { RefSelect, ResourceView } from '@/components/resource';
import { Guard } from '@/components/shell';

// weeks run Saturday → Friday (client rule, same as the weekly overtime)
const weekStartOf = (s: string) => addDaysStr(s, -((new Date(s + 'T00:00:00Z').getUTCDay() + 1) % 7));

export default function Schedule() {
  const { t, fmt, dir } = useI18n();
  const { can } = useSession();
  const toast = useToast();
  const [mode, setMode] = useState<'week' | 'day' | 'month'>('week');
  const [anchor, setAnchor] = useState(todayStr());
  const [siteId, setSiteId] = useState('');
  const range = useMemo(() => {
    if (mode === 'day') return { from: anchor, to: anchor };
    if (mode === 'week') { const m = weekStartOf(anchor); return { from: m, to: addDaysStr(m, 6) }; }
    const s = anchor.slice(0, 8) + '01'; const e = new Date(Date.UTC(+anchor.slice(0, 4), +anchor.slice(5, 7), 0)).toISOString().slice(0, 10);
    return { from: s, to: e };
  }, [mode, anchor]);
  const { data, loading, error, reload } = useFetch<any[]>('planning/assignments', { ...range, siteId });
  const [form, setForm] = useState<any>(null);
  const [sel, setSel] = useState<any>(null);
  const [hist, setHist] = useState<any[] | null>(null);
  const [tool, setTool] = useState<'copy' | 'cycle' | 'publish' | null>(null);
  const [tp, setTp] = useState<any>({});
  const [warn, setWarn] = useState<any[] | null>(null);
  const days = useMemo(() => { const out: string[] = []; for (let d = range.from; d <= range.to; d = addDaysStr(d, 1)) out.push(d); return out; }, [range]);
  const step = (n: number) => setAnchor(addDaysStr(anchor, mode === 'day' ? n : mode === 'week' ? 7 * n : 30 * n));
  const posts = useMemo(() => { const m = new Map<string, any>(); (data ?? []).forEach((a) => a.post && m.set(a.post.id, a.post)); return [...m.values()].sort((a, b) => a.code.localeCompare(b.code)); }, [data]);
  const P = dir === 'rtl' ? ChevronRight : ChevronLeft, N = dir === 'rtl' ? ChevronLeft : ChevronRight;

  const save = async (force = false) => {
    try {
      if (form.id) await api.patch(`planning/assignments/${form.id}`, { employeeId: form.employeeId, postId: form.postId, startTime: form.startTime, endTime: form.endTime, notes: form.notes, reason: form.reason, force });
      else { const r = await api.post('planning/assignments', { ...form, force }); if (r.warnings?.length) toast.push(r.warnings.map((w: any) => w.message).join('; '), 'warn'); }
      toast.push(t('c.saved')); setForm(null); setWarn(null); reload();
    } catch (e: any) {
      if (e.code === 'PLANNING_CONSTRAINT' && Array.isArray(e.details)) setWarn(e.details);
      toast.error(e);
    }
  };
  const preview = async () => { try { setTp({ ...tp, _preview: await api.post('planning/generate-cycle', { ...cycleBody(tp), dryRun: true }) }); } catch (e) { toast.error(e); } };
  const cancelPlanned = async () => { const reason = prompt(`${t('p.plan.cancelPlanned')} — ${fmt.date(range.from)} → ${fmt.date(range.to)}\n${t('c.reason')} :`); if (!reason) return; try { const r = await api.post('planning/cancel-planned', { from: range.from, to: range.to, siteId: siteId || undefined, reason }); toast.push(`${t('c.done')} — ${r.cancelled}`); reload(); } catch (e) { toast.error(e); } };
  const runTool = async () => {
    try {
      if (tool === 'copy') { const r = await api.post('planning/copy', { fromStart: range.from, fromEnd: range.to, toStart: tp.toStart, siteId: siteId || undefined }); toast.push(`${t('c.done')} — ${r.created} / ⚠ ${r.skipped.length}`, r.skipped.length ? 'warn' : 'ok'); }
      if (tool === 'publish') { const r = await api.post('planning/publish', { from: range.from, to: range.to, siteId: siteId || undefined }); toast.push(`${t('e.PUBLISHED')}: ${r.published}`); }
      if (tool === 'cycle') { const r = await api.post('planning/generate-cycle', cycleBody(tp)); toast.push(`${t('c.done')} — ${r.created} / ⚠ ${r.skipped.length}${r.uncovered?.length ? ` / ${t('p.plan.uncovered')} ${r.uncovered.length}` : ''}`, r.skipped.length || r.uncovered?.length ? 'warn' : 'ok'); }
      setTool(null); setTp({}); reload();
    } catch (e) { toast.error(e); }
  };
  const openNew = () => { setTool('cycle'); setTp({ mode: 'fixed', from: range.from, to: range.to, offset: 0, employeeIds: [], weekdays: [1, 2, 3, 4, 5, 6] }); };
  const chip = (a: any) => (
    <button key={a.id} onClick={() => setSel(a)} className="mb-1 block w-full rounded border-s-4 bg-white px-1.5 py-1 text-start text-[11px] shadow-card hover:ring-1 hover:ring-teal-600" style={{ borderInlineStartColor: a.template?.color ?? '#21866C' }}>
      <span className="font-medium text-navy">{a.employee.lastName} {a.employee.firstName[0]}.</span><br /><span className="text-slate-500">{a.startLocal}–{a.endLocal}</span>{a.status === 'PLANNED' && <span className="ms-1 text-amber-600">●</span>}
    </button>
  );
  return (
    <Guard perm="planning.view">
      <PageHeader title={t('nav.schedule')} crumbs={[{ label: t('nav.g.ops') }, { label: t('nav.schedule') }]} actions={can('planning.create') && <>
        <Button size="sm" icon={<Copy className="h-4 w-4" />} onClick={() => { setTool('copy'); setTp({ toStart: addDaysStr(range.from, days.length) }); }}>{t('p.plan.copy')}</Button>

        {can('planning.update') && <Button size="sm" variant="ghost" onClick={cancelPlanned}>✗ {t('p.plan.cancelPlanned')}</Button>}
        {can('planning.validate') && <Button size="sm" variant="teal" icon={<Send className="h-4 w-4" />} onClick={() => setTool('publish')}>{t('p.plan.publish')}</Button>}
        <Button size="sm" icon={<Plus className="h-4 w-4" />} onClick={() => setForm({ date: anchor })}>{t('p.plan.addShift')}</Button>
        <Button size="sm" variant="primary" icon={<CalendarPlus className="h-4 w-4" />} onClick={openNew}>{t('p.plan.new')}</Button>
      </>} />
      <Card className="mb-3"><div className="flex flex-wrap items-end gap-3">
        <Tabs tabs={[{ key: 'day', label: t('p.plan.day') }, { key: 'week', label: t('p.plan.week') }, { key: 'month', label: t('p.plan.month') }]} active={mode} onChange={(k) => setMode(k as never)} />
        <div className="flex items-center gap-1"><Button size="sm" variant="ghost" onClick={() => step(-1)} aria-label={t('c.previous')}><P className="h-4 w-4" /></Button><Input type="date" value={anchor} onChange={(e) => setAnchor(e.target.value)} className="w-40" /><Button size="sm" variant="ghost" onClick={() => step(1)} aria-label={t('c.next')}><N className="h-4 w-4" /></Button><Button size="sm" variant="ghost" onClick={() => setAnchor(todayStr())}>{t('c.today')}</Button></div>
        <div className="w-72"><RefSelect resource="sites" value={siteId} onChange={(v) => setSiteId(v ?? '')} placeholder={`${t('f.siteId')} : ${t('c.all')}`} /></div>
        <span className="text-xs text-slate-500">{fmt.date(range.from)} → {fmt.date(range.to)} · {data?.length ?? 0} vacations · <span className="text-amber-600">●</span> {t('e.PLANNED')}</span>
      </div></Card>
      {loading && !data ? <Loading /> : error ? <ErrorState error={error} onRetry={reload} /> : !data?.length ? <Card><Empty />{can('planning.create') && <div className="pb-4 text-center"><Button variant="primary" icon={<CalendarPlus className="h-4 w-4" />} onClick={openNew}>{t('p.plan.new')}</Button></div>}</Card> : mode === 'week' ? (
        <Card pad={false}><div className="overflow-x-auto"><table className="min-w-full table-fixed text-sm">
          <thead className="bg-pale/70 text-xs text-slate-600"><tr><th className="w-48 px-2 py-2 text-start">{t('f.postId')}</th>{days.map((d) => <th key={d} className={`px-1 py-2 text-start ${d === todayStr() ? 'text-teal-700' : ''}`}>{fmt.date(d)}</th>)}</tr></thead>
          <tbody className="divide-y divide-slate-100">{posts.slice(0, 80).map((p) => <tr key={p.id} className="align-top"><td className="px-2 py-1.5 text-xs"><p className="font-medium text-navy">{p.code}</p><p className="text-slate-500">{p.site?.name}</p></td>
            {days.map((d) => <td key={d} className="px-1 py-1">{data.filter((a) => a.post?.id === p.id && a.date === d).map(chip)}{can('planning.create') && <button className="w-full rounded border border-dashed border-slate-200 text-xs text-slate-400 hover:border-teal-600 hover:text-teal-700" onClick={() => setForm({ date: d, postId: p.id })} aria-label={t('p.plan.addShift')}>+</button>}</td>)}</tr>)}</tbody>
        </table></div>{posts.length > 80 && <p className="p-2 text-xs text-slate-500">80 / {posts.length} — {t('f.siteId')} ↑</p>}</Card>
      ) : mode === 'day' ? (
        <Card pad={false}><DataTable dense rows={data} onRow={setSel} cols={[{ key: 'p', label: t('f.postId'), render: (a: any) => a.post ? `${a.post.code} — ${a.post.site?.name}` : '—' }, { key: 'e', label: t('c.employee'), render: (a: any) => `${a.employee.matricule} ${a.employee.lastName} ${a.employee.firstName}` }, { key: 'h', label: t('c.time'), render: (a: any) => `${a.startLocal}–${a.endLocal}` }, { key: 'tp', label: 'Type', render: (a: any) => a.template?.code ?? '—' }, { key: 's', label: t('f.status'), render: (a: any) => <StatusBadge value={a.status} /> }]} /></Card>
      ) : (
        <Card><div className="grid grid-cols-7 gap-1 text-xs">{days.map((d) => { const n = data.filter((a) => a.date === d); return <button key={d} onClick={() => { setAnchor(d); setMode('day'); }} className="rounded border border-slate-200 bg-white p-2 text-start hover:border-teal-600"><p className="font-semibold text-navy">{fmt.date(d)}</p><p>{n.length} vacations</p><p className="text-slate-500">{new Set(n.map((a) => a.employee.id)).size} agents</p></button>; })}</div></Card>
      )}

      <Drawer open={!!sel} onClose={() => { setSel(null); setHist(null); }} title={sel ? `${sel.employee.lastName} ${sel.employee.firstName} — ${fmt.date(sel.date)}` : ''} footer={sel && <>
        <Button onClick={async () => setHist(await api.get(`planning/assignments/${sel.id}/history`))}>{t('c.history')}</Button>
        {can('planning.create') && <Button onClick={async () => { const to = prompt('Matricule ?'); if (!to) return; try { const e = (await api.get<any[]>('r/employees/options', { q: to }))[0]; if (!e) throw new Error('?'); await api.post('planning/swaps', { assignmentId: sel.id, toEmployeeId: e.id, reason: 'Échange' }); toast.push(t('c.done')); } catch (e) { toast.error(e); } }}>{t('p.plan.swap')}</Button>}
        {can('planning.update') && <Button variant="danger" onClick={async () => { const reason = prompt(t('c.reason')) ?? undefined; try { await api.post(`planning/assignments/${sel.id}/cancel`, { reason }); setSel(null); reload(); } catch (e) { toast.error(e); } }}>{t('c.cancel')} vacation</Button>}
        {can('planning.update') && <Button variant="primary" onClick={() => { setForm({ id: sel.id, employeeId: sel.employee.id, postId: sel.post?.id, startTime: sel.startLocal, endTime: sel.endLocal, date: sel.date, notes: sel.notes }); setSel(null); }}>{t('c.edit')}</Button>}
      </>}>
        {sel && <div className="space-y-2 text-sm"><p>{sel.post?.code} — {sel.post?.name} ({sel.post?.site?.name})</p><p>{sel.startLocal} → {sel.endLocal} · v{sel.version} · <StatusBadge value={sel.status} /></p>{sel.notes && <p className="text-slate-600">{sel.notes}</p>}
          {hist && <div className="mt-3 space-y-1 border-t pt-2">{hist.map((h) => <p key={h.id} className="text-xs text-slate-600">{fmt.dateTime(h.at)} · <Badge>{h.changeType}</Badge> · {h.by} <span className="font-mono">{JSON.stringify(h.newValues).slice(0, 100)}</span></p>)}</div>}</div>}
      </Drawer>

      <Drawer open={!!form} onClose={() => { setForm(null); setWarn(null); }} title={form?.id ? t('c.edit') : t('p.plan.addShift')} footer={<><Button onClick={() => setForm(null)}>{t('c.cancel')}</Button>{warn && <Button variant="danger" onClick={() => save(true)}>{t('p.plan.force')}</Button>}<Button variant="primary" onClick={() => save(false)}>{t('c.save')}</Button></>}>
        {form && <div className="space-y-3">
          <Field label={t('c.employee')} required><RefSelect resource="employees" value={form.employeeId} onChange={(v) => setForm({ ...form, employeeId: v })} /></Field>
          <Field label={t('f.postId')}><RefSelect resource="posts" value={form.postId} onChange={(v) => setForm({ ...form, postId: v })} /></Field>
          <Field label={t('f.date')} required><Input type="date" value={form.date} disabled={!!form.id} onChange={(e) => setForm({ ...form, date: e.target.value })} /></Field>
          {!form.id && <Field label="Modèle / Template"><RefSelect resource="shift-templates" value={form.templateId} onChange={(v) => setForm({ ...form, templateId: v })} /></Field>}
          <div className="grid grid-cols-2 gap-3"><Field label={t('f.startTime')}><Input type="time" value={form.startTime ?? ''} onChange={(e) => setForm({ ...form, startTime: e.target.value || undefined })} /></Field><Field label={t('f.endTime')}><Input type="time" value={form.endTime ?? ''} onChange={(e) => setForm({ ...form, endTime: e.target.value || undefined })} /></Field></div>
          <Field label={t('f.notes')}><Input value={form.notes ?? ''} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></Field>
          {form.id && <Field label={t('c.reason')}><Input value={form.reason ?? ''} onChange={(e) => setForm({ ...form, reason: e.target.value })} /></Field>}
          {warn && <div role="alert" className="rounded border border-amber-100 bg-amber-50 p-2 text-xs text-amber-700">{warn.map((w, i) => <p key={i}>⚠ {w.message}</p>)}</div>}
        </div>}
      </Drawer>

      <Drawer open={!!tool} onClose={() => setTool(null)} title={tool === 'copy' ? t('p.plan.copy') : tool === 'cycle' ? t('p.plan.new') : t('p.plan.publish')} footer={<><Button onClick={() => setTool(null)}>{t('c.cancel')}</Button>{tool === 'cycle' && <Button onClick={preview}>👁 {t('p.plan.preview')}</Button>}<Button variant="primary" disabled={tool === 'cycle' && !tp._preview} title={tool === 'cycle' && !tp._preview ? t('p.plan.previewFirst') : undefined} onClick={runTool}>{tool === 'cycle' ? t('p.plan.create') : t('c.run')}</Button></>}>
        <div className="space-y-3 text-sm">
          {tool === 'copy' && <><p>{t('c.from')} {fmt.date(range.from)} → {fmt.date(range.to)}{siteId && ` · ${t('f.siteId')}`}</p><Field label="Vers / Target start"><Input type="date" value={tp.toStart ?? ''} onChange={(e) => setTp({ ...tp, toStart: e.target.value })} /></Field><p className="text-xs text-slate-500">Les conflits (chevauchement, congés, limites légales) sont ignorés et listés.</p></>}
          {tool === 'publish' && <p>{t('p.plan.publish')} : {fmt.date(range.from)} → {fmt.date(range.to)}. Les salariés concernés sont notifiés.</p>}
          {tool === 'cycle' && <NewPlanning tp={tp} setTp={setTp} />}
        </div>
      </Drawer>
      <div className="mt-4"><SwapList /></div>
    </Guard>
  );
}

function SwapList() {
  const { t } = useI18n();
  const { can } = useSession();
  const toast = useToast();
  return <ResourceView name="shift-swaps" title={t('p.plan.swap')} hideFilters extraActions={(r, reload) => r.status === 'REQUESTED' && can('planning.validate') ? <>
    <Button size="sm" variant="ghost" onClick={() => api.post(`planning/swaps/${r.id}/decide`, { approve: true }).then(reload).catch(toast.error)}>✓</Button>
    <Button size="sm" variant="ghost" onClick={() => api.post(`planning/swaps/${r.id}/decide`, { approve: false }).then(reload).catch(toast.error)}>✗</Button></> : null} />;
}

const WD = ['p.plan.wd1', 'p.plan.wd2', 'p.plan.wd3', 'p.plan.wd4', 'p.plan.wd5', 'p.plan.wd6', 'p.plan.wd7'];
function NewPlanning({ tp, setTp: rawSet }: { tp: any; setTp: (v: any) => void }) {
  const { t, fmt } = useI18n();
  const setTp = (v: any) => rawSet({ ...v, _preview: undefined });
  const [names, setNames] = useState<{ id: string; label: string }[]>([]);
  const ids: string[] = tp.employeeIds ?? [];
  const all = [...ids, ...(tp.reliefEmployeeId ? [tp.reliefEmployeeId] : [])];
  useEffect(() => { if (all.length) api.get<any[]>('r/employees/options', { ids: all.join(',') }).then(setNames).catch(() => undefined); else setNames([]); }, [all.join(',')]);
  const fixed = tp.mode === 'fixed';
  return <>
    <p className="rounded-md bg-pale/70 p-2 text-xs text-navy">ℹ {t('p.plan.newHelp')}</p>
    <Tabs tabs={[{ key: 'fixed', label: t('p.plan.modeFixed') }, { key: 'cycle', label: t('p.plan.modeCycle') }]} active={tp.mode} onChange={(k) => setTp({ ...tp, mode: k })} />
    {fixed ? <>
      <Field label={t('p.plan.shiftType')} required><RefSelect resource="shift-templates" value={tp.templateId} onChange={(v) => setTp({ ...tp, templateId: v })} /></Field>
      <Field label={t('p.plan.workDays')}><div className="flex flex-wrap gap-2">{WD.map((k, i) => <Checkbox key={k} label={t(k)} checked={tp.weekdays.includes(i + 1)} onChange={(c: boolean) => setTp({ ...tp, weekdays: c ? [...tp.weekdays, i + 1] : tp.weekdays.filter((x: number) => x !== i + 1) })} />)}</div></Field>
    </> : <>
      <Field label={t('f.cycleId')} required><RefSelect resource="rotation-cycles" value={tp.cycleId} onChange={(v) => setTp({ ...tp, cycleId: v })} /></Field>
      <Field label="Décalage / Offset"><Input type="number" value={tp.offset} onChange={(e) => setTp({ ...tp, offset: Number(e.target.value) })} /></Field>
    </>}
    {!fixed && <Field label={t('p.plan.relief')} hint={t('p.plan.reliefHint')}><RefSelect resource="employees" value={tp.reliefEmployeeId ?? null} onChange={(v) => setTp({ ...tp, reliefEmployeeId: v })} /></Field>}
    <Field label={t('f.postId')}><RefSelect resource="posts" value={tp.postId} onChange={(v) => setTp({ ...tp, postId: v })} /></Field>
    <Field label={t('p.plan.addAgents')} required><RefSelect resource="employees" value={null} onChange={(v) => v && setTp({ ...tp, employeeIds: [...new Set([...ids, v])] })} /></Field>
    <div className="flex flex-wrap gap-1">{names.filter((n) => ids.includes(n.id)).map((n) => <span key={n.id} className="inline-flex items-center gap-1 rounded-full bg-teal-50 px-2 py-0.5 text-xs text-teal-800">{n.label}<button aria-label={t('c.delete')} onClick={() => setTp({ ...tp, employeeIds: ids.filter((x) => x !== n.id) })}><X className="h-3 w-3" /></button></span>)}</div>
    <div className="grid grid-cols-2 gap-3"><Field label={t('c.from')}><Input type="date" value={tp.from} onChange={(e) => setTp({ ...tp, from: e.target.value })} /></Field><Field label={t('c.to')}><Input type="date" value={tp.to} onChange={(e) => setTp({ ...tp, to: e.target.value })} /></Field></div>
    <p className="text-xs text-slate-500">{t('p.plan.newAfter')}</p>
    {tp._preview && <Preview data={tp._preview} names={names} />}
  </>;
}

const cycleBody = (tp: any) => { const { mode, _preview, ...b } = tp; if (mode === 'fixed') { delete b.cycleId; delete b.reliefEmployeeId; } else { delete b.templateId; delete b.weekdays; } return b; };

/** Grid of the shifts the generator would create (nothing is written), conflicts in red. */
function Preview({ data, names }: { data: any; names: { id: string; label: string }[] }) {
  const { t, fmt } = useI18n();
  const dates = [...new Set<string>(data.proposals.map((x: any) => x.date))].sort();
  const emps = [...new Set<string>(data.proposals.map((x: any) => x.employeeId))];
  const label = (id: string) => names.find((n) => n.id === id)?.label ?? id.slice(0, 8);
  const bad = data.proposals.filter((x: any) => x.violations.length).length;
  return <div className="rounded-md border border-slate-200">
    <p className="border-b bg-pale/70 px-2 py-1.5 text-xs font-semibold text-navy">{t('p.plan.preview')} — {data.proposals.length} vacations{bad ? <span className="text-crit-600"> · {bad} {t('p.plan.conflicts')}</span> : ''}{data.uncovered.length ? <span className="text-amber-700"> · {data.uncovered.length} {t('p.plan.uncovered')}</span> : ''}</p>
    <div className="max-h-80 overflow-auto"><table className="text-[11px]"><thead><tr><th className="sticky left-0 bg-white px-2 py-1 text-start">{t('c.employee')}</th>{dates.map((d) => <th key={d} className="px-1 py-1 font-normal text-slate-500">{fmt.date(d).slice(0, 5)}</th>)}</tr></thead>
      <tbody>{emps.map((e) => <tr key={e} className="border-t"><td className="sticky left-0 whitespace-nowrap bg-white px-2 py-1">{label(e)}{data.proposals.some((x: any) => x.employeeId === e && x.relief) && <span className="ms-1 text-amber-700">({t('p.plan.reliefShort')})</span>}</td>
        {dates.map((d) => { const x = data.proposals.find((y: any) => y.employeeId === e && y.date === d); return <td key={d} title={x ? `${x.start}–${x.end}${x.violations.length ? ' ⚠ ' + x.violations.join(', ') : ''}` : ''} className={`px-1 py-1 text-center ${x?.violations.length ? 'bg-red-50 font-semibold text-crit-600' : x ? 'text-navy' : 'text-slate-300'}`}>{x ? x.code : '·'}</td>; })}</tr>)}</tbody></table></div>
  </div>;
}
