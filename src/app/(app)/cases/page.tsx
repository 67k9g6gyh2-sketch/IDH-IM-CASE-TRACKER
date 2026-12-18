import { Suspense } from 'react';
import { CasesView } from './client';

export const metadata = { title: 'Clinical cases' };

export default function CasesPage() {
  return (
    <Suspense>
      <CasesView />
    </Suspense>
  );
}
