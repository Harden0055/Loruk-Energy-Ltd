import React, { useState, useMemo } from 'react';
import { 
  Building2, 
  Truck, 
  DollarSign, 
  TrendingUp, 
  FileText,
  BarChart3,
  MapPin,
  ChevronLeft,
  Download,
  Flame,
  AlertTriangle
} from 'lucide-react';
import { useCustomerStations, useDeliveries } from '../lib/db';
import { CustomerStation, Delivery, FleetExpense } from '../types';
import { format, startOfMonth, endOfMonth } from 'date-fns';

export default function StationMetrics() {
  const { stations: customerStations, loading: stationsLoading } = useCustomerStations();
  const { deliveries, loading: deliveriesLoading } = useDeliveries();
  
  const [selectedCustomerStation, setSelectedCustomerStation] = useState<string>('all');
  const [showTruckConsumption, setShowTruckConsumption] = useState(false);

  // Calculate metrics per customer station
  const stationMetrics = useMemo(() => {
    return customerStations.map(station => {
      // Filter deliveries to this customer's stations
      const stationDeliveries = deliveries.filter(d => 
        d.customerId === station.customerId &&
        (d.stationName?.toLowerCase().trim() === station.name.toLowerCase().trim())
      );

      // Calculate totals
      const totalLitres = stationDeliveries.reduce((sum, d) => sum + (d.litres || 0), 0);
      const totalAmount = stationDeliveries.reduce((sum, d) => sum + (d.totalAmount || 0), 0);
      const deliveryCount = stationDeliveries.length;

      // Calculate profit based on margin
      const estimatedProfit = totalLitres * station.profitMargin;

      return {
        ...station,
        totalLitres,
        totalAmount,
        deliveryCount,
        estimatedProfit,
        lastDelivery: stationDeliveries.sort((a, b) => (b.date || 0) - (a.date || 0))[0]?.date
      };
    }).sort((a, b) => b.estimatedProfit - a.estimatedProfit);
  }, [customerStations, deliveries]);

  // Filtered metrics based on selection
  const filteredMetrics = useMemo(() => {
    if (selectedCustomerStation === 'all') return stationMetrics;
    return stationMetrics.filter(m => m.customerId === selectedCustomerStation);
  }, [stationMetrics, selectedCustomerStation]);

  // Total summary
  const totalSummary = useMemo(() => {
    return filteredMetrics.reduce((acc, m) => ({
      totalLitres: acc.totalLitres + m.totalLitres,
      totalAmount: acc.totalAmount + m.totalAmount,
      deliveryCount: acc.deliveryCount + m.deliveryCount,
      estimatedProfit: acc.estimatedProfit + m.estimatedProfit
    }), { totalLitres: 0, totalAmount: 0, deliveryCount: 0, estimatedProfit: 0 });
  }, [filteredMetrics]);

  // Aggregate truck fuel consumption by customer station (match by name)
  const { trucksConsumption } = useMemo(() => {
    let trucksConsumed = [];
    
    filteredMetrics.forEach(station => {
      // Find fleet expenses for this station's location/name
      // This would typically come from a fleet consumption API or collection
      const matchedExpenses = [];
      
      trucksConsumed.push({
        customerStationId: station.id,
        customerStationName: station.name,
        customerId: station.customerId,
        totalLitresConsumed: 0,
        totalCost: 0,
        expenses: matchedExpenses
      });
    });

    return { trucksConsumption: trucksConsumed };
  }, [filteredMetrics]);

  const netBalance = totalSummary.estimatedProfit - totalSummary.totalAmount * 0.1; // Placeholder calculation

  if (stationsLoading || deliveriesLoading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-500"></div>
      </div>
    );
  }

  return (
    <div className="p-6 space-y-6 min-h-screen bg-[#000000]">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-black text-white mb-2">Station Metrics Dashboard</h1>
          <p className="text-sm text-gray-400">Performance analytics and profit tracking per station</p>
        </div>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="glass-panel border border-white/10 rounded-xl p-5">
          <div className="flex items-center justify-between mb-3">
            <p className="text-sm text-gray-400 uppercase tracking-wider font-semibold">Total Deliveries</p>
            <FileText className="w-6 h-6 text-blue-400" />
          </div>
          <h3 className="text-3xl font-black text-white font-mono">{totalSummary.deliveryCount}</h3>
          <p className="text-xs text-gray-500 mt-1">Records processed</p>
        </div>

        <div className="glass-panel border border-white/10 rounded-xl p-5">
          <div className="flex items-center justify-between mb-3">
            <p className="text-sm text-gray-400 uppercase tracking-wider font-semibold">Total Litres</p>
            <Truck className="w-6 h-6 text-emerald-400" />
          </div>
          <h3 className="text-3xl font-black text-white font-mono">{totalSummary.totalLitres.toLocaleString()}L</h3>
          <p className="text-xs text-gray-500 mt-1">Fuel delivered</p>
        </div>

        <div className="glass-panel border border-white/10 rounded-xl p-5">
          <div className="flex items-center justify-between mb-3">
            <p className="text-sm text-gray-400 uppercase tracking-wider font-semibold">Revenue</p>
            <DollarSign className="w-6 h-6 text-indigo-400" />
          </div>
          <h3 className="text-3xl font-black text-white font-mono">Ksh {totalSummary.totalAmount.toLocaleString()}</h3>
          <p className="text-xs text-gray-500 mt-1">Total value</p>
        </div>

        <div className="glass-panel border border-emerald-500/20 rounded-xl p-5 bg-emerald-500/[0.03]">
          <div className="flex items-center justify-between mb-3">
            <p className="text-sm text-gray-400 uppercase tracking-wider font-semibold">Est. Profit</p>
            <TrendingUp className="w-6 h-6 text-emerald-400" />
          </div>
          <h3 className="text-3xl font-black text-emerald-400 font-mono">Ksh {Math.round(totalSummary.estimatedProfit).toLocaleString()}</h3>
          <p className="text-xs text-gray-500 mt-1">Based on margins</p>
        </div>
      </div>

      {/* Customer Station Filter */}
      <div className="glass-panel border border-white/10 rounded-xl p-4">
        <div className="flex items-center gap-2 mb-3">
          <BarChart3 className="w-5 h-5 text-blue-400" />
          <h3 className="text-sm font-bold text-gray-300 uppercase tracking-wider">Filter by Customer/Station</h3>
        </div>
        <select
          value={selectedCustomerStation}
          onChange={(e) => setSelectedCustomerStation(e.target.value)}
          className="w-full px-4 py-2 bg-white/5 border border-white/10 rounded-lg text-white focus:outline-none focus:border-blue-500 cursor-pointer"
        >
          <option value="all">All Customer Stations</option>
          {stationMetrics.map(m => (
            <option key={m.id} value={m.customerId}>
              {m.name} (Customer: {m.customerId})
            </option>
          ))}
        </select>
      </div>

      {/* Detailed Metrics Table */}
      <div className="glass-panel border border-white/10 rounded-xl overflow-hidden">
        <table className="w-full text-left">
          <thead className="bg-white/5 border-b border-white/10">
            <tr>
              <th className="px-6 py-4 font-semibold text-sm text-gray-300">Station Name</th>
              <th className="px-6 py-4 font-semibold text-sm text-gray-300">Customer ID</th>
              <th className="px-6 py-4 font-semibold text-sm text-gray-300 text-right">Deliveries</th>
              <th className="px-6 py-4 font-semibold text-sm text-gray-300 text-right">Litres</th>
              <th className="px-6 py-4 font-semibold text-sm text-gray-300 text-right">Revenue</th>
              <th className="px-6 py-4 font-semibold text-sm text-gray-300 text-right">Profit Margin</th>
              <th className="px-6 py-4 font-semibold text-sm text-gray-300 text-right">Est. Profit</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/5">
            {filteredMetrics.map(station => (
              <tr key={station.id} className="hover:bg-white/5 transition-colors">
                <td className="px-6 py-4">
                  <div className="flex items-center gap-2">
                    <Building2 className="w-4 h-4 text-blue-400" />
                    <span className="font-bold text-white">{station.name}</span>
                  </div>
                </td>
                <td className="px-6 py-4 font-mono text-sm text-gray-400">{station.customerId}</td>
                <td className="px-6 py-4 text-right font-mono font-semibold text-white">
                  {station.deliveryCount}
                </td>
                <td className="px-6 py-4 text-right font-mono font-semibold text-emerald-400">
                  {station.totalLitres.toLocaleString()}L
                </td>
                <td className="px-6 py-4 text-right font-mono font-semibold text-indigo-400">
                  Ksh {station.totalAmount.toLocaleString()}
                </td>
                <td className="px-6 py-4 text-right font-mono font-semibold text-gray-300">
                  Ksh {station.profitMargin.toFixed(2)}/L
                </td>
                <td className="px-6 py-4 text-right font-mono font-bold text-emerald-400">
                  Ksh {Math.round(station.estimatedProfit).toLocaleString()}
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        {filteredMetrics.length === 0 && (
          <div className="py-12 text-center">
            <Building2 className="w-16 h-16 text-gray-600 mx-auto mb-3" />
            <p className="text-gray-400">No customer stations with delivery metrics found</p>
          </div>
        )}
      </div>

      {/* Legend */}
      <div className="flex flex-wrap items-center gap-6 text-xs text-gray-500">
        <div className="flex items-center gap-2">
          <span className="w-3 h-3 rounded-full bg-blue-500"></span>
          <span>Databases queried: Customer Stations, Deliveries</span>
        </div>
      </div>
    </div>
  );
}
