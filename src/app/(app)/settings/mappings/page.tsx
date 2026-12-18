import { Suspense } from 'react';
import { MappingsView } from './client';

export const metadata = { title: 'Diagnosis mappings' };

export default function MappingsPage() {
  return (
    <Suspense>
      <MappingsView />
    </Suspense>
  );
}
