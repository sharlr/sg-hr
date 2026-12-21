'use client';
import { useState } from 'react';
import { useI18n } from '@/lib/i18n';
import { useSession } from '@/lib/session';
import { Field, Input, Select, Textarea } from './ui';
import { ChoiceInput, RefSelect } from './resource';

export type Emp = Record<string, any>;
export const SENSITIVE = ['birthDate', 'birthPlace', 'nationality', 'maritalStatus', 'childrenCount', 'address', 'emergencyContact', 'idDocType', 'idDocNumber', 'idDocExpiry', 'bankName', 'bankAccount', 'paymentMethod', 'cnssNumber', 'bloodGroup', 'motherName', 'cnssCardNumber', 'residencePermitNumber', 'residencePermitExpiry', 'workPermitNumber', 'workPermitExpiry'];

export function EmployeeForm({ value, onChange, errors, mode }: { value: Emp; onChange: (v: Emp) => void; errors: Record<string, string>; mode: 'create' | 'edit' }) {
  const { t } = useI18n();
  const { can } = useSession();
  const set = (k: string, v: unknown) => onChange({ ...value, [k]: v });
  const txt = (k: string, type = 'text', req = false) => <Field label={t(`f.${k}`)} required={req} error={errors[k]}><Input type={type} value={value[k] ?? ''} onChange={(e) => set(k, type === 'number' ? (e.target.value === '' ? undefined : Number(e.target.value)) : e.target.value || null)} /></Field>;
  const sens = can('employees.sensitive');
  const choice = (k: string, list: string, multi = false) => <Field label={t(`f.${k}`)}><ChoiceInput list={list} multi={multi} value={value[k]} onChange={(v) => set(k, v)} /></Field>;
  return (
    <div className="space-y-5">
      <fieldset><legend className="mb-2 text-sm font-semibold text-navy">{t('tab.identity')}</legend>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          {txt('lastName', 'text', true)}{txt('firstName', 'text', true)}
          <Field label={t('f.gender')}><Select value={value.gender ?? ''} placeholder={t('c.select')} options={['M', 'F'].map((x) => ({ value: x, label: t(`e.${x}`) }))} onChange={(e) => set('gender', e.target.value || null)} /></Field>
          {sens && <>{txt('birthDate', 'date')}{txt('birthPlace')}{choice('nationality', 'NATIONALITY')}{txt('motherName')}
            <Field label={t('f.maritalStatus')}><Select value={value.maritalStatus ?? ''} placeholder={t('c.select')} options={['SINGLE', 'MARRIED', 'DIVORCED', 'WIDOWED'].map((x) => ({ value: x, label: t(`e.${x}`) }))} onChange={(e) => set('maritalStatus', e.target.value || null)} /></Field>
            {txt('childrenCount', 'number')}{txt('idDocType')}{txt('idDocNumber')}{txt('idDocExpiry', 'date')}{txt('cnssNumber')}{txt('cnssCardNumber')}<Field label={t('f.bloodGroup')}><Select value={value.bloodGroup ?? ''} placeholder={t('c.select')} options={['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'].map((x) => ({ value: x, label: x }))} onChange={(e) => set('bloodGroup', e.target.value || null)} /></Field></>}
        </div>
        {sens && <><p className="mb-2 mt-4 text-xs font-semibold uppercase text-slate-500">{t('p.emp.foreigners')}</p>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-4">{txt('residencePermitNumber')}{txt('residencePermitExpiry', 'date')}{txt('workPermitNumber')}{txt('workPermitExpiry', 'date')}</div></>}
        <div>
        </div>
      </fieldset>
      <fieldset><legend className="mb-2 text-sm font-semibold text-navy">{t('tab.contacts')}</legend>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">{txt('phone')}{txt('phone2')}{txt('email', 'email')}{sens && <>{txt('emergencyContact')}{txt('emergencyPhone')}<Field label={t('f.address')} className="md:col-span-3"><Textarea value={value.address ?? ''} onChange={(e) => set('address', e.target.value)} /></Field></>}</div>
      </fieldset>
      <fieldset><legend className="mb-2 text-sm font-semibold text-navy">{t('p.emp.quals')}</legend>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">{choice('educationLevel', 'EDUCATION')}<div className="md:col-span-2">{choice('languages', 'LANGUAGE', true)}</div>{choice('drivingLicense', 'LICENCE', true)}{txt('drivingLicenseExpiry', 'date')}<span />{txt('weaponPermitNumber')}{txt('weaponPermitExpiry', 'date')}</div>
      </fieldset>
      <fieldset><legend className="mb-2 text-sm font-semibold text-navy">{t('tab.assignment')}</legend>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          <Field label={t('f.companyId')} required error={errors.companyId}><RefSelect resource="companies" value={value.companyId} onChange={(v) => set('companyId', v)} /></Field>
          <Field label={t('f.establishmentId')} required error={errors.establishmentId}><RefSelect resource="establishments" value={value.establishmentId} onChange={(v) => set('establishmentId', v)} /></Field>
          <Field label={t('f.departmentId')}><RefSelect resource="departments" value={value.departmentId} onChange={(v) => set('departmentId', v)} /></Field>
          <Field label={t('f.positionId')}><RefSelect resource="positions" value={value.positionId} onChange={(v) => set('positionId', v)} /></Field>
          <Field label={t('f.categoryId')}><RefSelect resource="categories" value={value.categoryId} onChange={(v) => set('categoryId', v)} /></Field>
          <Field label={t('f.managerId')}><RefSelect resource="employees" value={value.managerId} onChange={(v) => set('managerId', v)} /></Field>
          {mode === 'create' ? txt('hireDate', 'date', true) : <Field label={t('f.hireDate')} hint={t('p.emp.hireFixed')}><Input type="date" value={value.hireDate ?? ''} disabled /></Field>}
          <Field label={t('f.seniorityDate')} hint={t('p.emp.seniorityHint')}><Input type="date" value={value.seniorityDate ?? ''} onChange={(e) => set('seniorityDate', e.target.value || null)} /></Field>
          {can('salary.view') && mode === 'create' && txt('baseSalary', 'number')}
          {can('payrollconfig.view') && <Field label={t('f.payrollTemplateId')}><RefSelect resource="payroll-templates" value={value.payrollTemplateId} onChange={(v) => set('payrollTemplateId', v)} /></Field>}
        </div>
      </fieldset>
      {sens && <fieldset><legend className="mb-2 text-sm font-semibold text-navy">{t('tab.bank')}</legend>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          <Field label={t('f.paymentMethod')}><Select value={value.paymentMethod ?? ''} placeholder={t('c.select')} options={['TRANSFER', 'CASH', 'CHECK', 'MOBILE'].map((x) => ({ value: x, label: t(`p.emp.pay.${x}`) }))} onChange={(e) => set('paymentMethod', e.target.value || null)} /></Field>
          {txt('bankName')}{txt('bankAccount')}
        </div>
      </fieldset>}
      <fieldset><legend className="mb-2 text-sm font-semibold text-navy">{t('p.leave.balances')}</legend>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3"><Field label={t('f.leaveDaysPerMonth')} hint={t('p.emp.leaveHint')}><Input type="number" step="0.25" min={0} value={value.leaveDaysPerMonth ?? ''} onChange={(e) => set('leaveDaysPerMonth', e.target.value === '' ? null : Number(e.target.value))} /></Field></div>
      </fieldset>
    </div>
  );
}
