// Minimal stroke icons (24px grid). Decorative: always paired with a text label.
type P = { className?: string };
const base = 'h-5 w-5 shrink-0';
const S = ({ d, className }: { d: string; className?: string }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" className={className ?? base} aria-hidden="true">
    <path d={d} />
  </svg>
);
export const IconHome = (p: P) => <S {...p} d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z" />;
export const IconCases = (p: P) => <S {...p} d="M8 4h8M9 2h6v4H9zM6 4H5a1 1 0 0 0-1 1v15a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1V5a1 1 0 0 0-1-1h-1M8 12h8M8 16h5" />;
export const IconProcedure = (p: P) => <S {...p} d="M4 20l7-7M14 4l6 6-8 8-6-6zM15 9l-2-2" />;
export const IconTest = (p: P) => <S {...p} d="M9 3h6M10 3v6L5 18a2 2 0 0 0 2 3h10a2 2 0 0 0 2-3l-5-9V3M8 14h8" />;
export const IconConference = (p: P) => <S {...p} d="M4 5h16v10H4zM8 21l4-6 4 6M12 9h.01" />;
export const IconCalendar = (p: P) => <S {...p} d="M4 6h16v15H4zM4 10h16M8 3v5M16 3v5" />;
export const IconTarget = (p: P) => <S {...p} d="M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM12 12h.01" />;
export const IconCheck = (p: P) => <S {...p} d="M9 12l2 2 4-4M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z" />;
export const IconPeople = (p: P) => <S {...p} d="M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21a7 7 0 0 1 14 0M17 11a3 3 0 1 0 0-6M22 21a5 5 0 0 0-5-5" />;
export const IconReport = (p: P) => <S {...p} d="M6 3h9l4 4v14H6zM14 3v5h5M9 13h6M9 17h6" />;
export const IconSettings = (p: P) => <S {...p} d="M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19 12a7 7 0 0 0-.1-1.2l2-1.6-2-3.4-2.4 1a7 7 0 0 0-2-1.2L14 3h-4l-.5 2.6a7 7 0 0 0-2 1.2l-2.4-1-2 3.4 2 1.6A7 7 0 0 0 5 12c0 .4 0 .8.1 1.2l-2 1.6 2 3.4 2.4-1a7 7 0 0 0 2 1.2L10 21h4l.5-2.6a7 7 0 0 0 2-1.2l2.4 1 2-3.4-2-1.6c.1-.4.1-.8.1-1.2z" />;
export const IconUser = (p: P) => <S {...p} d="M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0" />;
export const IconPlus = (p: P) => <S {...p} d="M12 5v14M5 12h14" />;
export const IconSearch = (p: P) => <S {...p} d="M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM21 21l-4.3-4.3" />;
export const IconX = (p: P) => <S {...p} d="M6 6l12 12M18 6L6 18" />;
export const IconChevron = (p: P) => <S {...p} d="M9 6l6 6-6 6" />;

export const ICONS = {
  home: IconHome, cases: IconCases, procedure: IconProcedure, test: IconTest, conference: IconConference,
  calendar: IconCalendar, target: IconTarget, check: IconCheck, people: IconPeople, report: IconReport,
  settings: IconSettings, user: IconUser,
} as const;
export type IconName = keyof typeof ICONS;
