import { Suspense } from 'react';
import { ConferencesView } from './client';

export const metadata = { title: 'Conferences' };

export default function ConferencesPage() {
  return (
    <Suspense>
      <ConferencesView />
    </Suspense>
  );
}
