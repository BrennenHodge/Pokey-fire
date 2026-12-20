import React, { lazy, Suspense, useEffect } from 'react';
import { Platform, View } from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { setBillingUser, startBilling } from './src/billing';
import { NavProvider } from './src/nav';
import Recovery from './src/Recovery';
import { AppShell, Overlays } from './src/Shell';
import { initStore, useAccount } from './src/store';
import { useTheme } from './src/theme';
import { ConfirmHost, ErrorBoundary, Layer, loadIcons, Spinner, ThemeProvider, ToastHost, ToastProvider } from './src/ui';

const PublicPortfolioScreen = lazy(() => import('./src/screens/PublicPortfolioScreen'));

// Started here rather than when the first icon mounts, so icons are there for the first paint.
loadIcons().catch(() => {});

// A shared portfolio link looks like /p/<id> (see server/src/portfolios.js).
const sharedId = Platform.OS === 'web' ? window.location.pathname.match(/^\/p\/([a-z0-9]{10})\/?$/)?.[1] : null;

function SharedPage() {
  const insets = useSafeAreaInsets();
  const { c } = useTheme();
  return (
    <>
      <Layer style={{ backgroundColor: c.bg, paddingTop: insets.top, paddingLeft: insets.left, paddingRight: insets.right }}>
        <ErrorBoundary>
          <Suspense fallback={<Spinner style={{ flex: 1 }} />}>
            <PublicPortfolioScreen id={sharedId} onStart={() => window.location.assign('/')} />
          </Suspense>
        </ErrorBoundary>
      </Layer>
      <Overlays />
      <ToastHost />
    </>
  );
}

function Main() {
  const { c, dark } = useTheme();
  // Looking at someone else's portfolio doesn't need a database on the visitor's device.
  useEffect(() => {
    if (!sharedId) initStore().then(startBilling);
  }, []);
  // Pro goes with the account, so it's there wherever its owner signs in.
  const billingId = useAccount()?.billing ?? null;
  useEffect(() => setBillingUser(billingId), [billingId]);
  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <StatusBar style={dark ? 'light' : 'dark'} />
      <ConfirmHost>{sharedId ? <SharedPage /> : <AppShell />}</ConfirmHost>
    </View>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <ErrorBoundary fallback={(retry) => <Recovery onRetry={retry} />}>
        <ThemeProvider>
          <NavProvider>
            <ToastProvider>
              <Main />
            </ToastProvider>
          </NavProvider>
        </ThemeProvider>
      </ErrorBoundary>
    </SafeAreaProvider>
  );
}
