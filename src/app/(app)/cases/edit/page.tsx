import { Suspense } from 'react';
import { EditCaseView } from './client';

export const metadata = { title: 'Edit case' };

export default function EditCasePage() {
  return (
    <Suspense>
      <EditCaseView />
    </Suspense>
  );
}
