import { useEffect, type ReactNode } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { OfflineBanner } from './components/ui';
import { AdminLogin, AdminScreen } from './features/admin/AdminScreens';
import { ArrivedScreen } from './features/arrived/ArrivedScreen';
import { GraphEditor } from './features/author/GraphEditor';
import { ConsentScreen } from './features/consent/ConsentScreen';
import { HomeScreen } from './features/home/HomeScreen';
import { MapScreen } from './features/map/MapScreen';
import { NavigateScreen } from './features/navigate/NavigateScreen';
import { PersonScreen, PlaceScreen } from './features/place/PlaceScreen';
import { PositionScreen } from './features/position/PositionScreen';
import { SearchScreen } from './features/search/SearchScreen';
import { SettingsScreen } from './features/settings/SettingsScreen';
import { NavigationProvider, useNavigation } from './state/NavigationProvider';
import { SettingsProvider, useSettings, type Settings } from './state/settings';

/** Consent first (KVKK): every user screen waits until the Consent screen is answered. */
function ConsentGate({ children }: { children: ReactNode }) {
  const { settings } = useSettings();
  const loc = useLocation();
  const free = loc.pathname.startsWith('/consent') || loc.pathname.startsWith('/admin') || loc.pathname.startsWith('/author');
  if (settings.consent === 'unknown' && !free) return <Navigate to="/consent" replace state={{ from: loc.pathname + loc.search }} />;
  return <>{children}</>;
}

/** QR stickers can also be plain links: https://tedu-guide.vercel.app/?at=D-0-D032 (Project.md §8). */
function QrLinkHandler() {
  const [params, setParams] = useSearchParams();
  const nav = useNavigation();
  const navigate = useNavigate();
  const at = params.get('at');
  useEffect(() => {
    if (!at) return;
    void nav
      .scanQr(at)
      .catch(() => undefined)
      .finally(() => {
        params.delete('at');
        setParams(params, { replace: true });
        if (nav.destination) navigate('/navigate');
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [at]);
  return null;
}

export function AppRoutes() {
  return (
    <>
      <OfflineBanner />
      <QrLinkHandler />
      <ConsentGate>
        <Routes>
          <Route path="/" element={<HomeScreen />} />
          <Route path="/search" element={<SearchScreen />} />
          <Route path="/place/:id" element={<PlaceScreen />} />
          <Route path="/person/:id" element={<PersonScreen />} />
          <Route path="/map" element={<MapScreen />} />
          <Route path="/map/:block/:floor" element={<MapScreen />} />
          <Route path="/position" element={<PositionScreen />} />
          <Route path="/navigate" element={<NavigateScreen />} />
          <Route path="/arrived" element={<ArrivedScreen />} />
          <Route path="/consent" element={<ConsentScreen />} />
          <Route path="/settings" element={<SettingsScreen />} />
          <Route path="/admin/login" element={<AdminLogin />} />
          <Route path="/admin/*" element={<AdminScreen />} />
          <Route path="/author/graph" element={<GraphEditor />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </ConsentGate>
    </>
  );
}

/** Providers without the router (tests wrap this in a MemoryRouter). */
export function AppProviders({ children, settings }: { children: ReactNode; settings?: Partial<Settings> }) {
  return (
    <SettingsProvider initial={settings}>
      <NavigationProvider>{children}</NavigationProvider>
    </SettingsProvider>
  );
}

export function App() {
  return (
    <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <AppProviders>
        <AppRoutes />
      </AppProviders>
    </BrowserRouter>
  );
}
