'use client';
import { Bar, BarChart, CartesianGrid, Cell, Legend, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useI18n } from '@/lib/i18n';

const PALETTE = ['#142B4A', '#21866C', '#3B82A0', '#B7791F', '#7C8DA6', '#5FA48F', '#A0AEC0'];

export function HBars({ data, onClick }: { data: { name: string; count: number; id?: string | null }[]; onClick?: (d: { id?: string | null }) => void }) {
  const { dir } = useI18n();
  return (
    <ResponsiveContainer width="100%" height={Math.max(160, data.length * 30)}>
      <BarChart data={data} layout="vertical" margin={{ left: 10, right: 20 }}>
        <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#E2E8F0" />
        <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11 }} reversed={dir === 'rtl'} />
        <YAxis type="category" dataKey="name" width={150} tick={{ fontSize: 11 }} orientation={dir === 'rtl' ? 'right' : 'left'} />
        <Tooltip />
        <Bar dataKey="count" fill="#142B4A" radius={[0, 3, 3, 0]} cursor={onClick ? 'pointer' : undefined} onClick={(d) => onClick?.(d as never)} />
      </BarChart>
    </ResponsiveContainer>
  );
}
export function Donut({ data }: { data: { name: string; value: number }[] }) {
  return (
    <ResponsiveContainer width="100%" height={220}>
      <PieChart>
        <Pie data={data} dataKey="value" nameKey="name" innerRadius={55} outerRadius={85} paddingAngle={2}>
          {data.map((_, i) => <Cell key={i} fill={PALETTE[i % PALETTE.length]} />)}
        </Pie>
        <Tooltip /><Legend wrapperStyle={{ fontSize: 12 }} />
      </PieChart>
    </ResponsiveContainer>
  );
}
export function Lines({ data, keys, labels }: { data: Record<string, unknown>[]; keys: string[]; labels: Record<string, string> }) {
  const { dir } = useI18n();
  return (
    <ResponsiveContainer width="100%" height={220}>
      <LineChart data={data} margin={{ left: 0, right: 10 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
        <XAxis dataKey={Object.keys(data[0] ?? { x: 1 })[0]} tick={{ fontSize: 11 }} reversed={dir === 'rtl'} />
        <YAxis allowDecimals={false} tick={{ fontSize: 11 }} orientation={dir === 'rtl' ? 'right' : 'left'} />
        <Tooltip /><Legend wrapperStyle={{ fontSize: 12 }} />
        {keys.map((k, i) => <Line key={k} type="monotone" dataKey={k} name={labels[k]} stroke={PALETTE[i]} strokeWidth={2} dot={{ r: 3 }} />)}
      </LineChart>
    </ResponsiveContainer>
  );
}
export function VBars({ data, x, y, label }: { data: Record<string, unknown>[]; x: string; y: string; label: string }) {
  const { dir } = useI18n();
  return (
    <ResponsiveContainer width="100%" height={220}>
      <BarChart data={data}>
        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2E8F0" />
        <XAxis dataKey={x} tick={{ fontSize: 11 }} reversed={dir === 'rtl'} />
        <YAxis tick={{ fontSize: 11 }} orientation={dir === 'rtl' ? 'right' : 'left'} tickFormatter={(v) => (v >= 1e6 ? `${(v / 1e6).toFixed(1)}M` : v >= 1e3 ? `${Math.round(v / 1e3)}k` : v)} />
        <Tooltip /><Bar dataKey={y} name={label} fill="#21866C" radius={[3, 3, 0, 0]} />
      </BarChart>
    </ResponsiveContainer>
  );
}
