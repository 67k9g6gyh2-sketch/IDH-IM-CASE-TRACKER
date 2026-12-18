import { Suspense } from 'react';
import { CompetenciesView } from './client';

export const metadata = { title: 'Competency gaps' };

export default function CompetenciesPage() {
  return (
    <Suspense>
      <CompetenciesView />
    </Suspense>
  );
}
