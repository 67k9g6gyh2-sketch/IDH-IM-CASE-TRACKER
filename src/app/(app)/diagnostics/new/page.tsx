import { Suspense } from 'react';
import { NewReadingView } from './client';

export const metadata = { title: 'Log test interpretation' };

export default function NewReadingPage() {
  return (
    <Suspense>
      <NewReadingView />
    </Suspense>
  );
}
