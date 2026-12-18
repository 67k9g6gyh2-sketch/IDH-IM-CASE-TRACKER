import { Suspense } from 'react';
import { CalendarView } from './client';

export const metadata = { title: 'Academic calendar' };

export default function CalendarPage() {
  return (
    <Suspense>
      <CalendarView />
    </Suspense>
  );
}
