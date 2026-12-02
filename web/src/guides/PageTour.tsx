import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { CirclePlay } from 'lucide-react';
import { GuidedTour } from './GuidedTour';
import { pageSteps, type GuidePage } from './pageSteps';

type TourRequest = { page: GuidePage; opener: HTMLButtonElement };
const TourContext = createContext<{ active: boolean; open: (tour: TourRequest) => void } | null>(null);

export function PageTourProvider({ children }: { children: ReactNode }) {
  const [tour, setTour] = useState<TourRequest | null>(null);
  useEffect(() => {
    const close = () => setTour(null);
    window.addEventListener('hashchange', close);
    window.addEventListener('popstate', close);
    return () => {
      window.removeEventListener('hashchange', close);
      window.removeEventListener('popstate', close);
    };
  }, []);

  return <TourContext.Provider value={{ active: !!tour, open: setTour }}>
    {children}
    {tour && <GuidedTour steps={pageSteps[tour.page]} opener={tour.opener} onClose={() => setTour(null)} />}
  </TourContext.Provider>;
}

export function useTourActive() {
  return useContext(TourContext)?.active ?? false;
}

export function PageTourButton({ page }: { page: GuidePage }) {
  const tour = useContext(TourContext);
  if (!tour) return null;
  return <button type="button" className={page === 'catalog' ? 'hero-tour-button' : 'page-tour-button'}
    aria-haspopup="dialog" onClick={event => tour.open({ page, opener: event.currentTarget })}>
    <CirclePlay size={16} aria-hidden />Обучение
  </button>;
}
