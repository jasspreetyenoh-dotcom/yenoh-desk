import { noticeLook } from "@/lib/notices";

// Simple line icons on a 24x24 grid, in the same style as the corner Y.
const ICONS = {
  task: <><path d="M9 11l2 2 4-4" /><rect x="4" y="4" width="16" height="16" rx="3" /></>,
  edit: <><path d="M4 20l1-4.5L16 4.5l3.5 3.5L8.5 19z" /><path d="M13.5 7l3.5 3.5" /></>,
  eye: <><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" /><circle cx="12" cy="12" r="2.8" /></>,
  check: <path d="M5 12.5l4.5 4.5L19 7.5" />,
  back: <><path d="M9 6L4 11l5 5" /><path d="M4 11h10a6 6 0 0 1 6 6v1" /></>,
  chat: <><path d="M4 5h16v11H11l-4.5 4v-4H4z" /><path d="M8 9.2h8M8 12.3h5" /></>,
  clock: <><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></>,
  mail: <><rect x="3" y="5" width="18" height="14" rx="2.5" /><path d="M4 7.5l8 6 8-6" /></>,
  lead: <><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="5" /><circle cx="12" cy="12" r="1" /></>,
  flag: <><path d="M5 21V4" /><path d="M5 4.5h12l-2.5 4 2.5 4H5" /></>,
  client: <><rect x="3.5" y="8" width="17" height="11.5" rx="2" /><path d="M8.5 8V6a1.5 1.5 0 0 1 1.5-1.5h4A1.5 1.5 0 0 1 15.5 6v2M3.5 13h17" /></>,
  screen: <><rect x="3" y="4.5" width="18" height="13" rx="2" /><path d="M9 21h6M3 8.5h18" /></>,
  camera: <><path d="M4 8h3.5L9 5.5h6L16.5 8H20a1 1 0 0 1 1 1v9.5a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z" /><circle cx="12" cy="13.5" r="3.5" /></>,
  doc: <><path d="M6 3h8l4 4v14H6z" /><path d="M14 3v4h4M9 12h6M9 16h6" /></>,
  rupee: <><path d="M6.5 4h11M6.5 8.5h11" /><path d="M6.5 13l8 7.5" /><path d="M6.5 13h2.5c6 0 6-9 0-9" /></>,
  person: <><circle cx="12" cy="8" r="4" /><path d="M4.5 21a7.5 7.5 0 0 1 15 0" /></>,
  bell: <><path d="M6 8a6 6 0 0 1 12 0c0 7 3 8 3 8H3s3-1 3-8" /><path d="M10 20a2 2 0 0 0 4 0" /></>,
};

export default function NoticeIcon({ kind }) {
  const { icon, tone } = noticeLook(kind);
  return (
    <span className={"nt-icon" + (tone ? ` nt-${tone}` : "")} aria-hidden="true">
      <svg viewBox="0 0 24 24">{ICONS[icon]}</svg>
    </span>
  );
}
