import React, { useState, useEffect } from 'react';
import ReactDOM from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { trpc, createTrpcClient, getApiPort } from './api/trpc';
import { useConfigStore } from './stores/config.store';
import { App } from './App';
import './styles/globals.css';

function TrpcProvider({ children, port }: { children: React.ReactNode; port: number }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 5000,
            refetchOnWindowFocus: false,
          },
        },
      })
  );

  const [trpcClient] = useState(() => createTrpcClient(port));

  return (
    <trpc.Provider client={trpcClient} queryClient={queryClient}>
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    </trpc.Provider>
  );
}

function Root() {
  const hydrate = useConfigStore((state) => state.hydrate);
  const [port, setPort] = useState<number | null>(null);

  useEffect(() => {
    let isCancelled = false;

    const bootstrap = async () => {
      try {
        const [resolvedPort, settings] = await Promise.all([
          getApiPort(),
          window.electronAPI.app.getSettings(),
        ]);

        if (isCancelled) return;

        hydrate(settings);
        setPort(resolvedPort);
      } catch {
        if (!isCancelled) {
          setPort(await getApiPort());
        }
      }
    };

    void bootstrap();

    return () => {
      isCancelled = true;
    };
  }, [hydrate]);

  if (port === null) {
    return (
      <div className="flex h-screen items-center justify-center bg-background">
        <p className="text-muted-foreground">Connecting...</p>
      </div>
    );
  }

  return (
    <TrpcProvider port={port}>
      <App />
    </TrpcProvider>
  );
}

const root = ReactDOM.createRoot(document.getElementById('root')!);

root.render(
  <React.StrictMode>
    <Root />
  </React.StrictMode>
);
