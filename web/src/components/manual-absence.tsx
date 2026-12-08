'use client';
import { useState } from 'react';
import { useI18n } from '@/lib/i18n';
import { api } from '@/lib/api';
import { todayStr } from '@/lib/hooks';
import { Button, Checkbox, Drawer, Field, Input, Textarea, useToast } from './ui';
import { RefSelect } from './resource';

export function ManualAbsence({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: () => void }) {
  const { t } = useI18n();
  const toast = useToast();
  const [f, setF] = useState<any>({ date: todayStr(), justified: false, paid: false });
  return (
    <Drawer open={open} onClose={onClose} title={t('p.q.manual')} footer={<><Button onClick={onClose}>{t('c.cancel')}</Button><Button variant="primary" onClick={async () => { try { await api.post('absences/manual', f); toast.push(t('c.saved')); onDone(); onClose(); } catch (e) { toast.error(e); } }}>{t('c.save')}</Button></>}>
      <div className="space-y-3">
        <p className="rounded bg-pale p-2 text-xs text-slate-600">Aucun planning ni contrôle préalable requis. Les doublons sont refusés.</p>
        <Field label={t('c.employee')} required><RefSelect resource="employees" value={f.employeeId} onChange={(v) => setF({ ...f, employeeId: v })} /></Field>
        <Field label={t('f.type')} required><RefSelect resource="absence-types" value={f.absenceTypeId} onChange={(v) => setF({ ...f, absenceTypeId: v })} /></Field>
        <div className="grid grid-cols-2 gap-3"><Field label={t('c.from')} required><Input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></Field><Field label={t('c.to')}><Input type="date" value={f.endDate ?? ''} onChange={(e) => setF({ ...f, endDate: e.target.value || undefined })} /></Field></div>
        <Field label={t('f.hours')}><Input type="number" step="0.25" value={f.hours ?? ''} onChange={(e) => setF({ ...f, hours: e.target.value ? Number(e.target.value) : undefined })} /></Field>
        <div className="flex gap-4"><Checkbox label={t('f.justified')} checked={f.justified} onChange={(v) => setF({ ...f, justified: v })} /><Checkbox label={t('f.paid')} checked={f.paid} onChange={(v) => setF({ ...f, paid: v })} /></div>
        <Field label={t('f.notes')}><Textarea value={f.notes ?? ''} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field>
      </div>
    </Drawer>
  );
}
