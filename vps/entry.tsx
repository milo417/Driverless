import React from 'react';
import { createRoot } from 'react-dom/client';
import { Workbench } from '../components/workbench';
import { KeyboardWorkbench } from '../components/keyboard-workbench';
import { Landing } from '../components/site/landing';
import { Documentation } from '../components/site/documentation';
import { docChapter } from '../lib/docs-chapters';
import '../app/globals.css';
let path = location.pathname.replace(/\/$/, '') || '/';
if (path === '/app' || path === '/devices') {
  path = path === '/app' ? '/mouse' : '/support';
  history.replaceState(history.state, '', path + location.search + location.hash);
}
const params = new URLSearchParams(location.search);
const slug = path.startsWith('/docs/') ? path.slice(6) : undefined;
const content = path === '/' ? <Landing/>
  : path === '/keyboard' ? <KeyboardWorkbench initialDemo={params.get('demo') === '1'}/>
  : path === '/docs' || slug && docChapter(slug) ? <Documentation slug={slug}/>
  : <Workbench initialTab={path === '/admin' ? 'admin' : path === '/support' ? 'catalog' : 'device'} initialDemo={params.get('demo') === '1'} initialQuery={(params.get('query') || '').slice(0, 200)}/>;
createRoot(document.getElementById('root')!).render(<React.StrictMode>{content}</React.StrictMode>);
