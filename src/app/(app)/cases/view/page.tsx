import { Suspense } from 'react';
import { CaseView } from './client';

export const metadata = { title: 'Case' };

export default function CasePage() {
  return (
    <Suspense>
      <CaseView />
    </Suspense>
  );
}
