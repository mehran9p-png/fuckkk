import { Suspense, lazy } from 'react';
import { createHashRouter } from 'react-router-dom';
import { HomePage } from './HomePage';
import { Layout } from './Layout';

const CryptoDashboardPage = lazy(() => import('@/modules/crypto/CryptoDashboardPage'));
const IranDashboardPage = lazy(() => import('@/modules/iran/IranDashboardPage'));
const WealthManagerPage = lazy(() => import('@/modules/wealth/WealthManagerPage'));
const AIAdvisorPage = lazy(() => import('@/modules/advisor/AIAdvisorPage'));
const TrackRecordPage = lazy(() => import('@/modules/track-record/TrackRecordPage'));
const AlertsWatchlistPage = lazy(() => import('@/modules/alerts/AlertsWatchlistPage'));

function LazyWrap({ children }: { children: React.ReactNode }) {
  return <Suspense fallback={<div className="card text-sm">در حال بارگذاری...</div>}>{children}</Suspense>;
}

export const appRouter = createHashRouter([
  {
    path: '/',
    element: <Layout />,
    children: [
      { index: true, element: <HomePage /> },
      { path: 'crypto', element: <LazyWrap><CryptoDashboardPage /></LazyWrap> },
      { path: 'iran', element: <LazyWrap><IranDashboardPage /></LazyWrap> },
      { path: 'wealth', element: <LazyWrap><WealthManagerPage /></LazyWrap> },
      { path: 'advisor', element: <LazyWrap><AIAdvisorPage /></LazyWrap> },
      { path: 'track-record', element: <LazyWrap><TrackRecordPage /></LazyWrap> },
      { path: 'alerts', element: <LazyWrap><AlertsWatchlistPage /></LazyWrap> },
    ],
  },
]);
