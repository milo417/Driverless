import React, { lazy, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { Landing } from '../components/site/landing';
import { resolveSitePath } from '../shared/site-routes.mjs';
import { RouteBoundary, RouteNotFound, RouteStatus } from './route-status';
import '../app/globals.css';

const Workbench = lazy(() => import('../components/workbench').then(module => ({ default: module.Workbench })));
const KeyboardWorkbench = lazy(() => import('../components/keyboard-workbench').then(module => ({ default: module.KeyboardWorkbench })));
const Documentation = lazy(() => import('../components/site/documentation').then(module => ({ default: module.Documentation })));
const route = resolveSitePath(location.pathname);
const params = new URLSearchParams(location.search);
const content = route.kind === 'home' ? <Landing/>
  : route.kind === 'keyboard' ? <KeyboardWorkbench initialDemo={params.get('demo') === '1'}/>
  : route.kind === 'docs' ? <Documentation slug={route.slug}/>
  : route.kind === 'workbench' ? <Workbench initialTab={route.tab} initialDemo={params.get('demo') === '1'} initialQuery={(params.get('query') || '').slice(0, 200)}/>
  : <RouteNotFound/>;
createRoot(document.getElementById('root')!).render(<React.StrictMode><RouteBoundary><Suspense fallback={<RouteStatus/>}>{content}</Suspense></RouteBoundary></React.StrictMode>);
