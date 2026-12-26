const PATHS = {
  search: 'M17.5 11a6.5 6.5 0 1 1-13 0 6.5 6.5 0 0 1 13 0M16 16l4.5 4.5',
  heart: 'M12 20S3.5 15 3.5 9A4.6 4.6 0 0 1 12 6.7 4.6 4.6 0 0 1 20.5 9C20.5 15 12 20 12 20Z',
  truck: 'M2.5 6h11v11h-11zM13.5 10h4l4 3.5V17h-8M9 18a2 2 0 1 1-4 0 2 2 0 0 1 4 0M19.5 18a2 2 0 1 1-4 0 2 2 0 0 1 4 0',
  user: 'M16 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0M4 20.5c1-4 4-6 8-6s7 2 8 6',
  bag: 'M5 8h14l1 13H4zM8.5 10V7a3.5 3.5 0 0 1 7 0v3',
  phone: 'M6 3h3l2 5-2.5 1.5a11 11 0 0 0 6 6L16 13l5 2v3c0 2-1 3-3 3C10 21 3 14 3 6c0-2 1-3 3-3Z',
  whatsapp: 'M3 21l1.5-5A8.8 8.8 0 1 1 8 19.5ZM8.5 8c-.5 4 3.5 8 7.5 7.5l.5-2-2.5-1-1 1c-1.3-.6-2-1.3-2.5-2.5l1-1-1-2.5Z',
  back: 'M19 12H5M11 6l-6 6 6 6',
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name }: { name: IconName }) {
  return (
    <svg className="icon" viewBox="0 0 24 24" aria-hidden="true">
      <path d={PATHS[name]} />
    </svg>
  );
}
