import { useCallback, useState } from 'react';
import { CityViewport } from './scene/CityViewport';

export default function App() {
  const [loadProgress, setLoadProgress] = useState(0);
  const [isLoaded, setIsLoaded] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const handleModelLoaded = useCallback(() => {
    setLoadProgress(100);
    setIsLoaded(true);
  }, []);

  const handleLoadProgress = useCallback((percent: number) => {
    setLoadProgress(percent);
  }, []);

  const handleLoadError = useCallback((message: string) => {
    setLoadError(message);
  }, []);

  return (
    <main className="relative h-screen w-screen overflow-hidden bg-[#12161d] select-none">
      <CityViewport
        onModelLoaded={handleModelLoaded}
        onLoadProgress={handleLoadProgress}
        onLoadError={handleLoadError}
      />

      {!isLoaded && !loadError && (
        <div className="absolute inset-0 z-20 flex items-center justify-center bg-[#12161d]">
          <div className="w-56">
            <div className="h-1 w-full overflow-hidden rounded-full bg-white/15">
              <div
                className="h-full rounded-full bg-amber-400 transition-[width] duration-200 ease-out"
                style={{ width: `${Math.max(8, loadProgress)}%` }}
              />
            </div>
          </div>
        </div>
      )}

      {loadError && (
        <div className="absolute inset-0 z-20 flex items-center justify-center bg-[#12161d] text-sm text-slate-200">
          {loadError}
        </div>
      )}
    </main>
  );
}
