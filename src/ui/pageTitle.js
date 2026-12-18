import { useEffect } from 'react';

const pages = [];

function show() {
  if (typeof document === 'undefined') return;
  const top = pages.at(-1);
  document.title = top ? `${top.title} · Poke Fire` : 'Poke Fire';
}

/** Names the browser's tab after the page on top, which is what a screen reader reads out. */
export function usePageTitle(title) {
  useEffect(() => {
    if (!title) return undefined;
    const page = { title };
    pages.push(page);
    show();
    return () => {
      pages.splice(pages.indexOf(page), 1);
      show();
    };
  }, [title]);
}
