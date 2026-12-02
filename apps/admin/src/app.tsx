import { RealtimeProvider, useLiveRefresh } from './lib/realtime';
import { LoadingRegion, MetricSkeleton, FormSkeleton } from './components/skeleton';
import { useCallback, useEffect, useState } from 'react';
import { AdminShell, useAdminPath } from './components/shell';
import { Button, Card, Icon, Metric, PageHeader } from './components/ui';
import { AdminAuthProvider, canAccess, useAdminAuth } from './lib/admin-auth';
import { L, nav, formatDate } from './lib/domain';
import { LocaleProvider, useLocale } from './lib/locale';
import { AuthPage, publicPaths } from './pages/auth';
import { StaffPage } from './pages/staff';
import { BusinessPage } from './pages/business';
type DashboardData = {
  date: string;
  sellableRooms: number;
  totalBookings: number;
  arrivals: number;
  departures: number;
  dirtyRooms: number;
};
function Dashboard() {
  const { t } = useLocale();
  const { api } = useAdminAuth();
  const [data, setData] = useState<DashboardData | null>(null);
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);
  const reload = useCallback(() => setAttempt(x => x + 1), []);
  useLiveRefresh('/admin/dashboard', reload);
  useEffect(() => {
    let active = true;
    setFailed(false);
    api<DashboardData>('/admin/dashboard')
      .then(result => {
        if (active) setData(result);
      })
      .catch(() => {
        if (active) setFailed(true);
      }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [api, attempt]);
  return <div className="page-stack">
    <PageHeader
      title={t(L('Overview', 'Tổng quan'))}
      description={data ? formatDate(data.date, 'en') : undefined}
      action={<Button variant="secondary" onClick={() => setAttempt(x => x + 1)}>
        {t(L('Refresh', 'Tải lại'))}
      </Button>}
    />
    {loading && !data ? <LoadingRegion><MetricSkeleton labels={[t(L('Sellable rooms', 'Phòng có thể bán')), t(L('Total reservations', 'Tổng lượt đặt phòng')), t(L('Arrivals today', 'Khách đến hôm nay')), t(L('Departures today', 'Khách đi hôm nay')), t(L('Dirty rooms', 'Phòng cần dọn'))]} /></LoadingRegion> : failed && !data ? <Card>
      {t(L('Unable to load overview. Please retry.', 'Không thể tải tổng quan. Vui lòng thử lại.'))}
    </Card> : <div className="metric-grid three">
      <Metric
        label={t(L('Sellable rooms', 'Phòng có thể bán'))}
        value={data?.sellableRooms ?? '—'}
        icon="bed"
      />
      <Metric
        label={t(L('Total reservations', 'Tổng lượt đặt phòng'))}
        value={data?.totalBookings ?? '—'}
        icon="clipboard"
      />
      <Metric
        label={t(L('Arrivals today', 'Khách đến hôm nay'))}
        value={data?.arrivals ?? '—'}
        icon="key"
      />
      <Metric
        label={t(L('Departures today', 'Khách đi hôm nay'))}
        value={data?.departures ?? '—'}
        icon="door"
      />
      <Metric
        label={t(L('Dirty rooms', 'Phòng cần dọn'))}
        value={data?.dirtyRooms ?? '—'}
        icon="sparkles"
      />
    </div>}
  </div>;
}
function RouteError({ status, onBack }: { status: 403 | 404; onBack: () => void }) {
  const { t } = useLocale();
  const denied = status === 403;
  return (
    <section className="route-error-state" aria-labelledby="route-error-title">
      <div className="route-error-panel">
        <span className="route-error-brand">Dylan Grand Hotel</span>
        <div className="route-error-icon"><Icon name={denied ? 'shield' : 'search'} size={30} /></div>
        <div className="route-error-code" aria-hidden="true">{status}</div>
        <h1 id="route-error-title">{t(denied ? L('Access denied', 'Không có quyền truy cập') : L('Page not found', 'Không tìm thấy trang'))}</h1>
        <p>{t(denied ? L('Your role does not have permission to view this page.', 'Vai trò của bạn không có quyền xem trang này.') : L('The requested page does not exist.', 'Trang bạn yêu cầu không tồn tại.'))}</p>
        <Button icon="left" onClick={onBack}>{t(L('Back to overview', 'Về tổng quan'))}</Button>
      </div>
    </section>
  );
}

function Router() {
  const { path, go } = useAdminPath();
  const { t } = useLocale();
  const { user, loading, sessionError, refresh, clear } = useAdminAuth();
  const isPublic = publicPaths.includes(path);
  useEffect(() => {
    if (loading || sessionError)
      return;
    if (!user && !isPublic)
      go('/login', true);
    else if (user && path === '/login')
      go('/dashboard', true);
  }, [path, user, loading, sessionError, isPublic, go]);
  if (isPublic && path !== '/login')
    return <AuthPage key={path} path={path} go={go} />;
  if (loading && !sessionError) return <main className="auth-session-state"><div style={{ width: "min(360px, 100%)" }}><LoadingRegion><FormSkeleton /></LoadingRegion></div></main>;
  if (sessionError)
    return <main className="auth-session-state">
      <Icon name="shield" size={32} />
      <p>
        {t(sessionError ? L('Unable to verify your session.', 'Không thể xác minh phiên đăng nhập.') : L('Checking your session…', 'Đang kiểm tra phiên đăng nhập…'))}
      </p>
      {sessionError && <>
        <Button onClick={() => void refresh()}>
          {t(L('Retry', 'Thử lại'))}
        </Button>
        <Button variant="secondary" onClick={() => { clear(); go('/login'); }}>
          {t(L('Sign in again', 'Đăng nhập lại'))}
        </Button>
      </>}
    </main>;
  if (!user)
    return <AuthPage key="login" path="/login" go={go} />;
  const legacyDialog = path === '/profile' ? 'profile' : path === '/profile/security' ? 'password' : undefined;
  const actual = path === '/' || path === '/login' || legacyDialog ? '/dashboard' : path;
  const entry = nav.find(x => x.path === actual);
  const routeError = !entry ? 404 : !canAccess(user.role, actual) ? 403 : undefined;
  let content;
  if (routeError)
    content = <RouteError status={routeError} onBack={() => go('/dashboard', true)} />;
  else if (actual === '/dashboard')
    content = <Dashboard />;
  else if (actual === '/staff')
    content = <StaffPage />;
  else
    content = <BusinessPage key={actual} path={actual} />;
  return <AdminShell path={actual} go={go} legacyDialog={legacyDialog} routeError={routeError}>
    {content}
  </AdminShell>;
}
export default function App() {
  return <LocaleProvider>
    <AdminAuthProvider>
      <RealtimeProvider><Router /></RealtimeProvider>
    </AdminAuthProvider>
  </LocaleProvider>;
}
