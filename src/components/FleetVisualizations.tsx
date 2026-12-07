import React from 'react';
import { ResponsiveContainer, BarChart, Bar, PieChart, Pie, XAxis, YAxis, Tooltip, Legend, CartesianGrid, Cell } from 'recharts';

interface TruckConsumptionData {
  name: string;
  litres: number;
  amount: number;
}

interface ProductMixData {
  name: string;
  value: number;
}

export function FleetTruckChart({ data }: { data: TruckConsumptionData[] }) {
  if (data.length === 0) {
    return <div className="text-center text-xs text-gray-400 py-12">No consumption data</div>;
  }

  const containerStyle = { height: '100%' };

  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart margin={{ top: 8, right: 8, left: -10, bottom: 0 }} data={data}>
        <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="rgba(255,255,255,0.06)" />
        <XAxis type="number" dataKey="litres" fontSize={11} stroke="#94A3B8" tickFormatter={(v: number) => `${v.toLocaleString()}L`} />
        <YAxis type="category" dataKey="name" width={85} fontSize={10} stroke="#E2E8F0" tickLine={false} axisLine={false} />
        <Tooltip contentStyle={{ backgroundColor: '#09090b', border: '1px solid rgba(67, 56, 202,0.3)', borderRadius: '8px', fontSize: '11px' }} formatter={(value: number, name: string) => (name === 'amount' ? [`Ksh ${Number(value).toLocaleString()}`, 'Amount'] : [`${Number(value).toLocaleString()} L`, 'Litres'])} />
        <Legend wrapperStyle={{ fontSize: '10px', paddingTop: '10px' }} />
        <Bar dataKey="litres" name="Litres" fill="#10B981" radius={[4, 4, 0, 0]} maxBarSize={28} />
        <Bar dataKey="amount" name="Amount (Ksh)" fill="#8B5CF6" radius={[4, 4, 0, 0]} maxBarSize={28} />
      </BarChart>
    </ResponsiveContainer>
  );
}

export function ProductMixChart({ data }: { data: ProductMixData[] }) {
  const COLORS = ['#10B981', '#8B5CF6', '#38BDF8', '#F59E0B', '#EC4899'];

  if (data.length === 0) {
    return <div className="text-center text-xs text-gray-400 py-12">No product data</div>;
  }

  const containerStyle = { height: '100%' };

  return (
    <>
      <ResponsiveContainer width="100%" height="100%">
        <PieChart>
          <Pie
            data={data}
            cx="50%"
            cy="45%"
            innerRadius={40}
            outerRadius={70}
            paddingAngle={4}
            dataKey="value"
            label={({ name, percent }) => `${name}: ${(percent * 100).toFixed(0)}%`}
            labelLine={false}
          >
            {data.map((entry, index) => (
              <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
            ))}
          </Pie>
          <Tooltip contentStyle={{ backgroundColor: '#09090b', border: '1px solid rgba(67, 56, 202,0.3)', borderRadius: '8px', fontSize: '11px' }} formatter={(value: number) => `Ksh ${Number(value).toLocaleString()}`} />
          <Legend wrapperStyle={{ fontSize: '10px', paddingTop: '10px' }} />
        </PieChart>
      </ResponsiveContainer>
      {/* Summary legend */}
      <div className="mt-3 grid grid-cols-2 gap-2">
        {data.map((p, i) => (
          <div key={i} className="flex items-center justify-between text-[10px] font-semibold bg-black/40 rounded px-2 py-1">
            <div className="flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full" style={{ backgroundColor: COLORS[i % COLORS.length] }} />
              {p.name}
            </div>
            <span className="text-[#E2E8F0] font-mono">{compactMoney(p.value)}</span>
          </div>
        ))}
      </div>
    </>
  );
}

function compactMoney(n: number): string {
  if (Math.abs(n) >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (Math.abs(n) >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return n.toFixed(0);
}
