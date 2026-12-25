import React from 'react';
import { useNav } from '../nav';
import Intro from './Intro';

/** The intro once more, from Settings. */
export default function IntroOverlay({ onClose }) {
  const { setTab } = useNav();
  return (
    <Intro
      onDone={() => {
        onClose();
        setTab('scan');
      }}
    />
  );
}
