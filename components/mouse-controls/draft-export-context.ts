'use client';

import { createContext } from 'react';

/** Downloads from a local simulation must keep their provenance. */
export const DraftExportContext = createContext<{ demo: true; deviceWrite: false } | null>(null);
