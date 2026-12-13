/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { Suspense, lazy } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AppLayout } from './components/layout/AppLayout';
import { ErrorBoundary } from './components/common/ErrorBoundary';
import { DashboardPage } from './app/page';

const ChatPage = lazy(() => import('./app/chat/page').then((m) => ({ default: m.ChatPage })));
const LaboratoryPage = lazy(() => import('./app/laboratory/page').then((m) => ({ default: m.LaboratoryPage })));
const ExperimentsPage = lazy(() => import('./app/experiments/page').then((m) => ({ default: m.ExperimentsPage })));
const StandardsPage = lazy(() => import('./app/standards/page').then((m) => ({ default: m.StandardsPage })));
const IranianStandardsPage = lazy(() => import('./app/standards/iran/page').then((m) => ({ default: m.IranianStandardsPage })));
const ProductsPage = lazy(() => import('./app/products/page').then((m) => ({ default: m.ProductsPage })));
const CalculationsPage = lazy(() => import('./app/calculations/page').then((m) => ({ default: m.CalculationsPage })));
const MscAdvancedCalculationsPage = lazy(() => import('./app/calculations/advanced/page').then((m) => ({ default: m.MscAdvancedCalculationsPage })));
const ThermalCalculationsPage = lazy(() => import('./app/calculations/thermal/page').then((m) => ({ default: m.ThermalCalculationsPage })));
const RheologyCalculationsPage = lazy(() => import('./app/calculations/rheology/page').then((m) => ({ default: m.RheologyCalculationsPage })));
const IsothermCalculationsPage = lazy(() => import('./app/calculations/isotherms/page').then((m) => ({ default: m.IsothermCalculationsPage })));
const FreezingCalculationsPage = lazy(() => import('./app/calculations/freezing/page').then((m) => ({ default: m.FreezingCalculationsPage })));
const FormulationOptimizationPage = lazy(() => import('./app/calculations/optimization/page').then((m) => ({ default: m.FormulationOptimizationPage })));
const PackagingCalculationsPage = lazy(() => import('./app/calculations/packaging/page').then((m) => ({ default: m.PackagingCalculationsPage })));
const ScientificDataCenterPage = lazy(() => import('./app/calculations/data-center/page').then((m) => ({ default: m.ScientificDataCenterPage })));
const EquipmentPage = lazy(() => import('./app/equipment/page').then((m) => ({ default: m.EquipmentPage })));
const ReagentsPage = lazy(() => import('./app/reagents/page').then((m) => ({ default: m.ReagentsPage })));
const LabTroubleshootingPage = lazy(() => import('./app/troubleshooting/page').then((m) => ({ default: m.LabTroubleshootingPage })));
const MicrobiologyPage = lazy(() => import('./app/microbiology/page').then((m) => ({ default: m.MicrobiologyPage })));
const FoodChemistryPage = lazy(() => import('./app/food-chemistry/page').then((m) => ({ default: m.FoodChemistryPage })));
const QualityControlPage = lazy(() => import('./app/quality-control/page').then((m) => ({ default: m.QualityControlPage })));
const FoodProductsPage = lazy(() => import('./app/food-products/page').then((m) => ({ default: m.FoodProductsPage })));
const SourcesPage = lazy(() => import('./app/sources/page').then((m) => ({ default: m.SourcesPage })));
const ResearchPage = lazy(() => import('./app/research/page'));
const StatisticsPage = lazy(() => import('./app/statistics/page'));
const PythonPage = lazy(() => import('./app/python/page').then((m) => ({ default: m.PythonPage })));
const SettingsPage = lazy(() => import('./app/settings/page').then((m) => ({ default: m.SettingsPage })));

const RouteLoadingFallback: React.FC = () => (
  <div className="min-h-[50vh] flex flex-col items-center justify-center gap-3 text-stone-600 dark:text-stone-300">
    <div className="w-8 h-8 rounded-full border-2 border-emerald-600 border-t-transparent animate-spin" />
    <span className="text-xs font-medium">در حال بارگذاری ماژول تخصصی...</span>
  </div>
);

export default function App() {
  return (
    <BrowserRouter>
      <AppLayout>
        <ErrorBoundary>
          <Suspense fallback={<RouteLoadingFallback />}>
            <Routes>
              <Route path="/" element={<DashboardPage />} />
              <Route path="/chat" element={<ChatPage />} />
              <Route path="/laboratory" element={<LaboratoryPage />} />
              <Route path="/experiments" element={<ExperimentsPage />} />
              <Route path="/standards" element={<StandardsPage />} />
              <Route path="/standards/iran" element={<IranianStandardsPage />} />
              <Route path="/products" element={<ProductsPage />} />
              <Route path="/calculations" element={<CalculationsPage />} />
              <Route path="/calculations/advanced" element={<MscAdvancedCalculationsPage />} />
              <Route path="/calculations/thermal" element={<ThermalCalculationsPage />} />
              <Route path="/calculations/rheology" element={<RheologyCalculationsPage />} />
              <Route path="/calculations/isotherms" element={<IsothermCalculationsPage />} />
              <Route path="/calculations/freezing" element={<FreezingCalculationsPage />} />
              <Route path="/calculations/optimization" element={<FormulationOptimizationPage />} />
              <Route path="/calculations/packaging" element={<PackagingCalculationsPage />} />
              <Route path="/calculations/data-center" element={<ScientificDataCenterPage />} />
              <Route path="/data-center" element={<ScientificDataCenterPage />} />
              <Route path="/equipment" element={<EquipmentPage />} />
              <Route path="/reagents" element={<ReagentsPage />} />
              <Route path="/troubleshooting" element={<LabTroubleshootingPage />} />
              <Route path="/microbiology" element={<MicrobiologyPage />} />
              <Route path="/food-chemistry" element={<FoodChemistryPage />} />
              <Route path="/quality-control" element={<QualityControlPage />} />
              <Route path="/food-products" element={<FoodProductsPage />} />
              <Route path="/sources" element={<SourcesPage />} />
              <Route path="/research" element={<ResearchPage />} />
              <Route path="/statistics" element={<StatisticsPage />} />
              <Route path="/python" element={<PythonPage />} />
              <Route path="/settings" element={<SettingsPage />} />
              {/* Catch-all route redirecting back to dashboard */}
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </Suspense>
        </ErrorBoundary>
      </AppLayout>
    </BrowserRouter>
  );
}

