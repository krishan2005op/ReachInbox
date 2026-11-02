import type { SVGProps } from 'react';

export type IconName = 'search' | 'filter' | 'refresh' | 'clock' | 'send' | 'upload' | 'inbox' | 'sent' | 'chevron' | 'plus' | 'star' | 'back' | 'close' | 'calendar' | 'paperclip' | 'user' | 'slack' | 'logout' | 'check' | 'mail' | 'alert' | 'more';

const paths: Record<IconName, React.ReactNode> = {
  search: <><circle cx="11" cy="11" r="6.5"/><path d="m16 16 4 4"/></>,
  filter: <><path d="M4 6h16M7 12h10m-7 6h4"/><circle cx="9" cy="6" r="1.5" fill="currentColor" stroke="none"/><circle cx="15" cy="12" r="1.5" fill="currentColor" stroke="none"/></>,
  refresh: <><path d="M20 7v5h-5"/><path d="M19 12a7 7 0 1 1-2-5l3 5"/></>,
  clock: <><circle cx="12" cy="12" r="8.5"/><path d="M12 7v5l3 2"/></>,
  send: <><path d="m21 3-7.5 18-3.8-7.7L2 9.5 21 3Z"/><path d="M9.7 13.3 21 3"/></>,
  upload: <><path d="M12 16V4m-4 4 4-4 4 4"/><path d="M4 15v4a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4"/></>,
  inbox: <><path d="M4 5h16l1 11H15l-2 3h-2l-2-3H3L4 5Z"/><path d="M4 12h5l2 3h2l2-3h5"/></>,
  sent: <><path d="m4 4 17 8-17 8 3-8-3-8Z"/><path d="M7 12h8"/></>,
  chevron: <path d="m7 10 5 5 5-5"/>,
  plus: <><path d="M12 5v14M5 12h14"/></>,
  star: <path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2-5.6-3-5.6 3 1.1-6.2L3 9.6l6.2-.9L12 3Z"/>,
  back: <><path d="m15 18-6-6 6-6"/><path d="M9 12h12"/></>,
  close: <><path d="m6 6 12 12M18 6 6 18"/></>,
  calendar: <><rect x="3.5" y="5" width="17" height="16" rx="2"/><path d="M7.5 3v4M16.5 3v4M4 9.5h16"/></>,
  paperclip: <path d="m8 12.5 6.9-6.9a3 3 0 0 1 4.2 4.2l-9.2 9.2a5 5 0 0 1-7.1-7.1l9.2-9.2"/>,
  user: <><circle cx="12" cy="8" r="3.2"/><path d="M5.5 20a6.5 6.5 0 0 1 13 0"/></>,
  slack: <><path d="M9 3a2 2 0 1 0-2 2h2V3Zm0 0v5m0 0H4a2 2 0 1 0 2 2V8Zm0 0h5V4a2 2 0 1 0-2 2h2m0 2v5m0 0h5a2 2 0 1 0-2-2v2Zm0 0v5a2 2 0 1 0 2-2h-2Zm0 0H9v5a2 2 0 1 0 2-2H9Zm0 0H4a2 2 0 1 0 2 2V13Z"/></>,
  logout: <><path d="M10 4H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h5"/><path d="m16 16 4-4-4-4m4 4H9"/></>,
  check: <path d="m5 12 4 4L19 6"/>,
  mail: <><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m4 7 8 6 8-6"/></>,
  alert: <><path d="M12 3 2.5 20h19L12 3Z"/><path d="M12 9v4m0 3h.01"/></>,
  more: <><circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/></>,
};

export function Icon({ name, size = 18, ...props }: SVGProps<SVGSVGElement> & { name: IconName; size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>{paths[name]}</svg>;
}
