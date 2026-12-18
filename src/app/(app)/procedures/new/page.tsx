import { Suspense } from 'react';
import { NewProcedureView } from './client';

export const metadata = { title: 'Log procedure' };

export default function NewProcedurePage() {
  return (
    <Suspense>
      <NewProcedureView />
    </Suspense>
  );
}
