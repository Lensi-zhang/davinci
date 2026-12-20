type IconName =
  | 'quill'
  | 'plus'
  | 'settings'
  | 'sun'
  | 'moon'
  | 'search'
  | 'trash'
  | 'pencil'
  | 'copy'
  | 'check'
  | 'close'
  | 'stop'
  | 'arrow'
  | 'sparkle'
  | 'refresh'
  | 'expand'
  | 'shrink'
  | 'list'
  | 'outline'
  | 'download'
  | 'upload'
  | 'eye'
  | 'columns'
  | 'pen'
  | 'wand'
  | 'key'
  | 'file'
  | 'menu'
  | 'library'

const PATHS: Record<IconName, string[]> = {
  quill: ['M20.5 3.5c-6 1-10.5 4.2-12.6 9.3L6 18.6l5.9-1.9c5-2.1 8.5-6.7 9.6-13.2Z', 'M4 20.5 9.4 15'],
  plus: ['M12 5v14', 'M5 12h14'],
  settings: [
    'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z',
    'M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1 1.56V21a2 2 0 1 1-4 0v-.11a1.7 1.7 0 0 0-1.11-1.56 1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.7 1.7 0 0 0 .34-1.87 1.7 1.7 0 0 0-1.56-1H3a2 2 0 1 1 0-4h.11a1.7 1.7 0 0 0 1.56-1.11 1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.7 1.7 0 0 0 1.87.34H9a1.7 1.7 0 0 0 1-1.56V3a2 2 0 1 1 4 0v.11a1.7 1.7 0 0 0 1 1.56 1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.7 1.7 0 0 0-.34 1.87V9a1.7 1.7 0 0 0 1.56 1H21a2 2 0 1 1 0 4h-.11a1.7 1.7 0 0 0-1.49 1Z',
  ],
  sun: [
    'M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10Z',
    'M12 1v2',
    'M12 21v2',
    'M4.2 4.2l1.4 1.4',
    'M18.4 18.4l1.4 1.4',
    'M1 12h2',
    'M21 12h2',
    'M4.2 19.8l1.4-1.4',
    'M18.4 5.6l1.4-1.4',
  ],
  moon: ['M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z'],
  search: ['M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16Z', 'M21 21l-4.3-4.3'],
  trash: ['M3 6h18', 'M8 6V4h8v2', 'M6 6l1 14h10l1-14', 'M10 11v5', 'M14 11v5'],
  pencil: ['M12 20h9', 'M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z'],
  copy: ['M9 9h10v12H9z', 'M5 15H3V3h12v2'],
  check: ['M20 6 9 17l-5-5'],
  close: ['M18 6 6 18', 'M6 6l12 12'],
  stop: ['M7 7h10v10H7z'],
  arrow: ['M5 12h13', 'M13 6l6 6-6 6'],
  sparkle: ['M12 3l1.9 5.6L19.5 10l-5.6 1.9L12 17.5l-1.9-5.6L4.5 10l5.6-1.4Z', 'M18.5 16l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8Z'],
  refresh: ['M21 12a9 9 0 1 1-3-6.7', 'M21 3v6h-6'],
  expand: ['M9 3H5a2 2 0 0 0-2 2v4', 'M15 3h4a2 2 0 0 1 2 2v4', 'M9 21H5a2 2 0 0 1-2-2v-4', 'M15 21h4a2 2 0 0 0 2-2v-4'],
  shrink: ['M3 9h4a2 2 0 0 0 2-2V3', 'M21 9h-4a2 2 0 0 1-2-2V3', 'M3 15h4a2 2 0 0 1 2 2v4', 'M21 15h-4a2 2 0 0 0-2 2v4'],
  list: ['M8 6h13', 'M8 12h13', 'M8 18h13', 'M3 6h.01', 'M3 12h.01', 'M3 18h.01'],
  outline: ['M4 5v14', 'M8 6h12', 'M8 12h9', 'M8 18h6'],
  download: ['M12 3v12', 'M7 11l5 5 5-5', 'M4 21h16'],
  upload: ['M12 21V9', 'M7 13l5-5 5 5', 'M4 3h16'],
  eye: ['M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z', 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z'],
  columns: ['M4 4h16v16H4z', 'M12 4v16'],
  pen: ['M3 21l3-1 12-12-2-2L4 18Z', 'M15 6l2 2'],
  wand: ['M15 4V2', 'M15 10V8', 'M11.6 6.6 10.2 5.2', 'M19.8 5.2l-1.4 1.4', 'M3 21l10-10', 'M18 12h2', 'M12 3h2'],
  key: ['M15.5 3a5.5 5.5 0 0 0-4.9 8L3 18.6V21h2.4l1.2-1.2v-2h2v-2h2l1.5-1.5A5.5 5.5 0 1 0 15.5 3Z', 'M17 8h.01'],
  file: ['M14 3H6v18h12V7Z', 'M14 3v4h4'],
  menu: ['M4 7h16', 'M4 12h16', 'M4 17h16'],
  library: ['M4 4h4v16H4z', 'M10 4h4v16h-4z', 'M16.2 5.4l3.9 1-3.2 14-3.9-1z'],
}

export function Icon({
  name,
  size = 16,
  className,
}: {
  name: IconName
  size?: number
  className?: string
}) {
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {PATHS[name].map((d, i) => (
        <path key={i} d={d} />
      ))}
    </svg>
  )
}

export type { IconName }
