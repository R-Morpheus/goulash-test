import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/inter/wght.css';
import './app/styles.css';
import { PageTourProvider } from './guides/PageTour';
import { App } from './app/App';

createRoot(document.getElementById('root')!).render(<StrictMode><PageTourProvider><App /></PageTourProvider></StrictMode>);
