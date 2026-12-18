import { Suspense } from 'react';
import { ConferenceView } from './client';

export const metadata = { title: 'Conference' };

export default function ConferencePage() {
  return (
    <Suspense>
      <ConferenceView />
    </Suspense>
  );
}
